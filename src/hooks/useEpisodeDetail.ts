import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { tvShowQuery } from './tvShowQuery';
import { tmdbService } from '../services/tmdbService';
import { StorageProvider } from '../services/StorageProvider';
import { DetailCache } from '../services/DetailCache';
import { useAppStore } from '../store/appStore';
import { applyForm, countBy } from '../services/logEntries';
import { nextEpisode, watchedPerSeason } from '../services/progress';
import { seasonLogDate } from '../services/seasonLogs';
import { shareText, titleShareText } from '../utils/share';
import { yearOf } from '../utils/format';
import { Episode, WatchedEpisode, LogFormData, LogSheetMode } from '../types';
import { SnackbarConfig } from '../components/Snackbar';

export const useEpisodeDetail = (tvId: number) => {
  const queryClient = useQueryClient();
  const isMounted = useRef(true);
  const isSubmitting = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  /** The episode last opened in the season list. Its data comes with the season. */
  const [episode, setEpisode] = useState<Episode | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  
  /** Log sheet state: closed (null), or open for an episode in a given mode. */
  const [sheet, setSheet] = useState<{ mode: LogSheetMode; episode: Episode; entry: WatchedEpisode | null } | null>(null);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);

  // ── Store selectors ──
  const watchlist = useAppStore(s => s.watchlist);
  const favoriteEpisodeIds = useAppStore(s => s.favoriteEpisodeIds);
  const storeEpisodes = useAppStore(s => s.watchedEpisodes);
  const storeLogEpisode = useAppStore(s => s.logEpisode);
  const storeUpdateEpisodeLog = useAppStore(s => s.updateEpisodeLog);
  const storeRemoveEpisodeLog = useAppStore(s => s.removeEpisodeLog);
  const storeRestoreEpisodeLog = useAppStore(s => s.restoreEpisodeLog);
  const storeLogEpisodes = useAppStore(s => s.logEpisodes);
  const storeRemoveEpisodeLogs = useAppStore(s => s.removeEpisodeLogs);
  const storeToggleFavoriteEpisode = useAppStore(s => s.toggleFavoriteEpisode);
  const storeAddToWatchlist = useAppStore(s => s.addToWatchlist);
  const storeRemoveFromWatchlist = useAppStore(s => s.removeFromWatchlist);
  const storeAddToCurrentlyWatching = useAppStore(s => s.addToCurrentlyWatching);
  const storeRemoveFromCurrentlyWatching = useAppStore(s => s.removeFromCurrentlyWatching);

  // React Query Logic
  const { data: show, isLoading: loading, error: showError } = useQuery({
    ...tvShowQuery(tvId),
    enabled: !!tvId,
  });

  const { data: showImdb } = useQuery({
    queryKey: ['imdb', show?.external_ids?.imdb_id],
    queryFn: async () => {
      const imdbId = show!.external_ids!.imdb_id!;
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getIMDbRating(imdbId);
      }
      if (!data) data = await DetailCache.getCachedIMDbRating(imdbId);
      else DetailCache.cacheIMDbRating(imdbId, data);
      return data;
    },
    enabled: !!show?.external_ids?.imdb_id,
  });

  const { data: trailerKey } = useQuery({
    queryKey: ['trailer', 'tv', tvId],
    queryFn: async () => {
      if (useAppStore.getState().isOffline) return null;
      return await tmdbService.getTVTrailer(tvId);
    },
    enabled: !!tvId,
  });

  const loadError = !!showError;
  const showImdbRating = showImdb?.imdbRating ?? null;

  // ── Derived state from store ──
  const isInWatchlist = useMemo(
    () => watchlist.some(item => item.itemId === tvId && (item.itemType || 'tv') === 'tv'),
    [watchlist, tvId]
  );

  /** Every log of this show, newest first. */
  const showLogs = useMemo(() => storeEpisodes.filter(e => e.seriesId === tvId), [storeEpisodes, tvId]);
  /** episodeId -> number of times watched (1 + explicit rewatches). */
  const episodeWatchCounts = useMemo(() => countBy(showLogs, e => e.episodeId), [showLogs]);
  /** Seasons to list: everything except specials (season 0). */
  const displaySeasons = useMemo(() => show?.seasons.filter(s => s.season_number > 0) ?? [], [show]);
  const watchedBySeason = useMemo(() => watchedPerSeason(showLogs), [showLogs]);
  /** Where to pick the show up, or null when there is nothing (aired) left to watch. */
  const upNext = useMemo(() => {
    if (!show) return null;
    const last = show.last_episode_to_air;
    return nextEpisode(show.seasons, showLogs, last && { season: last.season_number, episode: last.episode_number });
  }, [show, showLogs]);
  const logsForEpisode = useCallback(
    (episodeId: number) => showLogs.filter(e => e.episodeId === episodeId),
    [showLogs],
  );

  const loadData = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: ['tv', tvId] });
  }, [queryClient, tvId]);

  /**
   * Open the log sheet for an episode. With no mode it picks the natural one:
   * a first log, or editing the latest entry. Rewatches only happen when the
   * caller explicitly asks for mode 'rewatch'.
   */
  const openLogSheet = useCallback((ep: Episode, mode?: LogSheetMode, entry?: WatchedEpisode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const latest = logsForEpisode(ep.id)[0] ?? null;
    const resolved: LogSheetMode = mode ?? (latest ? 'edit' : 'new');
    setSheet({ mode: resolved, episode: ep, entry: resolved === 'edit' ? (entry ?? latest) : null });
  }, [logsForEpisode]);

  const closeLogSheet = useCallback(() => setSheet(null), []);

  /** After a new log: the show is either finished, or (still) being watched. */
  const updateProgress = async (ep: Episode, isRewatch: boolean) => {
    if (!show) return;
    const lastSeason = displaySeasons[displaySeasons.length - 1];
    const isFinale = !!lastSeason
      && ep.season_number === lastSeason.season_number
      && ep.episode_number === lastSeason.episode_count;
    const complete = await StorageProvider.isShowFullyWatched(
      tvId,
      Object.fromEntries(displaySeasons.map(s => [s.season_number, s.episode_count])),
    );
    // Episodes can be logged in any order, so the missing one may not be the finale.
    // A rewatch of a finished show counts as watching it again until its finale.
    if (complete && (!isRewatch || isFinale)) {
      await storeRemoveFromCurrentlyWatching(tvId);
      if (isInWatchlist) await storeRemoveFromWatchlist(tvId, 'tv');
      return;
    }
    await storeAddToCurrentlyWatching({
      seriesId: tvId,
      name: show.name || '',
      posterPath: show.poster_path || null,
      lastUpdated: new Date().toISOString(),
    });
  };

  const handleSubmitLog = async (form: LogFormData): Promise<boolean> => {
    if (!sheet || !show || isSubmitting.current) return false;
    isSubmitting.current = true;
    const ep = sheet.episode;
    const label = `S${ep.season_number}E${ep.episode_number}`;
    try {
      let message: string;
      if (sheet.mode === 'edit' && sheet.entry) {
        const ok = await storeUpdateEpisodeLog(applyForm(sheet.entry, form));
        if (!ok) return false;
        message = `Updated ${label}`;
      } else {
        const draft = applyForm({
          logId: '',
          episodeId: ep.id,
          seriesId: tvId,
          seriesName: show.name,
          episodeName: ep.name,
          stillPath: ep.still_path,
          seasonNumber: ep.season_number,
          episodeNumber: ep.episode_number,
          runtime: ep.runtime,
          genres: show.genres?.map(g => g.name),
        } as WatchedEpisode, {
          ...form,
          rewatch: sheet.mode === 'rewatch' ? true : form.rewatch,
        });
        const outcome = await storeLogEpisode(draft);
        if (!outcome) return false;
        const times = (episodeWatchCounts.get(ep.id) ?? 0) + 1;
        message = outcome.kind === 'rewatch'
          ? `Logged rewatch of ${label} · ${times}× watched`
          : outcome.kind === 'updated' ? `Updated ${label}` : `Logged ${label}`;

        // Correcting an old log says nothing about what is being watched now.
        if (outcome.kind !== 'updated') await updateProgress(ep, outcome.kind === 'rewatch');
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (isMounted.current) {
        setSheet(null);
        setSnackbar({ message });
      }
      return true;
    } finally {
      isSubmitting.current = false;
    }
  };

  /**
   * Log a batch of unwatched episodes, dated now or on the day each one aired.
   * Undo also puts the watchlist and Currently Watching back as they were.
   */
  const markWatched = async (episodes: Episode[], when: 'now' | 'aired') => {
    if (!show || episodes.length === 0 || isSubmitting.current) return;
    isSubmitting.current = true;
    try {
      const { watchlist: oldWatchlist, currentlyWatching } = useAppStore.getState();
      const queued = oldWatchlist.find(w => w.itemId === tvId && w.itemType === 'tv');
      const wasWatching = currentlyWatching.find(c => c.seriesId === tvId);
      const now = new Date();
      const added = await storeLogEpisodes(episodes.map((ep, i) => ({
        episodeId: ep.id,
        seriesId: tvId,
        seriesName: show.name,
        episodeName: ep.name,
        stillPath: ep.still_path,
        seasonNumber: ep.season_number,
        episodeNumber: ep.episode_number,
        runtime: ep.runtime,
        genres: show.genres?.map(g => g.name),
        rating: null,
        watchedDate: seasonLogDate(ep.air_date, when, now, episodes.length - 1 - i),
      })));
      if (!added?.length) return;
      await updateProgress(episodes[episodes.length - 1], false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (!isMounted.current) return;
      setSnackbar({
        message: `Marked ${added.length} episode${added.length === 1 ? '' : 's'} as watched`,
        duration: 8000,
        action: {
          label: 'Undo',
          onPress: async () => {
            if (!await storeRemoveEpisodeLogs(added.map(e => e.logId))) return;
            if (wasWatching) await storeAddToCurrentlyWatching(wasWatching);
            else await storeRemoveFromCurrentlyWatching(tvId);
            if (queued) await storeAddToWatchlist(queued);
          },
        },
      });
    } finally {
      isSubmitting.current = false;
    }
  };

  const share = async () => {
    if (!show) return;
    const result = await shareText(titleShareText('tv', tvId, show.name, yearOf(show.first_air_date)), show.name);
    if (!isMounted.current) return;
    if (result === 'copied') setSnackbar({ message: 'Link copied' });
    else if (result === 'failed') setSnackbar({ message: "Couldn't share this", type: 'error' });
  };

  /** Delete one diary entry for an episode, with Undo. */
  const removeLog = useCallback(async (logId: string) => {
    const removed = await storeRemoveEpisodeLog(logId);
    if (!removed || !isMounted.current) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setSheet(null);
    setSnackbar({
      message: `${removed.rewatch ? 'Rewatch' : 'Log'} of S${removed.seasonNumber}E${removed.episodeNumber} removed`,
      type: 'info',
      duration: 5000,
      action: { label: 'Undo', onPress: () => { storeRestoreEpisodeLog(removed); } },
    });
  }, [storeRemoveEpisodeLog, storeRestoreEpisodeLog]);

  const toggleWatchlist = async () => {
    if (!show) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (isInWatchlist) {
      await storeRemoveFromWatchlist(tvId, 'tv');
    } else {
      await storeAddToWatchlist({
        itemId: tvId,
        name: show.name,
        posterPath: show.poster_path,
        addedDate: new Date().toISOString(),
        itemType: 'tv',
      });
    }
  };

  const toggleFavorite = useCallback((ep: Episode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    return storeToggleFavoriteEpisode(ep.id, !favoriteEpisodeIds.has(ep.id));
  }, [favoriteEpisodeIds, storeToggleFavoriteEpisode]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    tmdbService.clearCache(); // otherwise the same in-memory copy comes back
    try {
      await Promise.all([
        // Also covers the open season: its key starts with the same prefix.
        queryClient.refetchQueries({ queryKey: ['tv', tvId], type: 'active' }),
        queryClient.refetchQueries({ queryKey: ['trailer', 'tv', tvId] }),
        show?.external_ids?.imdb_id
          ? queryClient.refetchQueries({ queryKey: ['imdb', show.external_ids.imdb_id] })
          : Promise.resolve(),
      ]);
    } finally {
      if (isMounted.current) setRefreshing(false);
    }
  }, [queryClient, tvId, show?.external_ids?.imdb_id]);

  return {
    episode,
    show,
    favoriteEpisodeIds,
    isInWatchlist,
    loading,
    refreshing,
    loadError,
    showImdbRating,
    displaySeasons,
    watchedBySeason,
    upNext,
    hasStarted: showLogs.length > 0,
    episodeWatchCounts,
    logsForEpisode,
    sheet,
    openLogSheet,
    closeLogSheet,
    handleSubmitLog,
    removeLog,
    snackbar,
    setSnackbar,
    trailerKey,
    loadData,
    selectEpisode: setEpisode,
    toggleWatchlist,
    toggleFavorite,
    markWatched,
    share,
    handleRefresh,
  };
};
