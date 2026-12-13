import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { tmdbService } from '../services/tmdbService';
import { StorageProvider } from '../services/StorageProvider';
import { DetailCache } from '../services/DetailCache';
import { useAppStore } from '../store/appStore';
import { applyForm, countBy } from '../services/logEntries';
import { Episode, WatchedEpisode, LogFormData, LogSheetMode } from '../types';
import { SnackbarConfig } from '../components/Snackbar';

export const useEpisodeDetail = (tvId: number, initialSeason?: number, initialEpisode?: number) => {
  const queryClient = useQueryClient();
  const isMounted = useRef(true);
  const isSubmitting = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const [selectedSeason, setSelectedSeason] = useState(initialSeason);
  const [selectedEpisode, setSelectedEpisode] = useState(initialEpisode);
  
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
  const storeToggleFavoriteEpisode = useAppStore(s => s.toggleFavoriteEpisode);
  const storeAddToWatchlist = useAppStore(s => s.addToWatchlist);
  const storeRemoveFromWatchlist = useAppStore(s => s.removeFromWatchlist);
  const storeAddToCurrentlyWatching = useAppStore(s => s.addToCurrentlyWatching);
  const storeRemoveFromCurrentlyWatching = useAppStore(s => s.removeFromCurrentlyWatching);

  // React Query Logic
  const { data: show, isLoading: showLoading, error: showError } = useQuery({
    queryKey: ['tv', tvId],
    queryFn: async () => {
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getTVShowDetails(tvId);
      }
      if (!data) data = await DetailCache.getCachedTVShowDetail(tvId);
      else DetailCache.cacheTVShowDetail(tvId, data);
      
      if (!data) throw new Error('Show not found');
      return data;
    },
    enabled: !!tvId,
  });

  const { data: episodeData, isLoading: episodeLoading } = useQuery({
    queryKey: ['tv', tvId, 'season', selectedSeason, 'episode', selectedEpisode],
    queryFn: async () => {
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getEpisodeDetails(tvId, selectedSeason!, selectedEpisode!);
      }
      if (!data) data = await DetailCache.getCachedEpisodeDetail(tvId, selectedSeason!, selectedEpisode!);
      else DetailCache.cacheEpisodeDetail(tvId, selectedSeason!, selectedEpisode!, data);
      return data;
    },
    enabled: selectedSeason !== undefined && selectedEpisode !== undefined,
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

  const { data: epImdb } = useQuery({
    queryKey: ['tv_ep_imdb', tvId, selectedSeason, selectedEpisode],
    queryFn: async () => {
      const imdbId = await tmdbService.getEpisodeImdbId(tvId, selectedSeason!, selectedEpisode!);
      if (!imdbId) return null;
      
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getIMDbRating(imdbId);
      }
      if (!data) data = await DetailCache.getCachedIMDbRating(imdbId);
      else DetailCache.cacheIMDbRating(imdbId, data);
      return data;
    },
    enabled: selectedSeason !== undefined && selectedEpisode !== undefined,
  });

  const { data: trailerKey } = useQuery({
    queryKey: ['trailer', 'tv', tvId],
    queryFn: async () => {
      if (useAppStore.getState().isOffline) return null;
      return await tmdbService.getTVTrailer(tvId);
    },
    enabled: !!tvId && !useAppStore.getState().isOffline,
  });

  const loading = showLoading || episodeLoading;
  const loadError = !!showError;
  const episode = episodeData ?? null;
  const imdbRating = epImdb?.imdbRating ?? null;
  const imdbVotes = epImdb?.imdbVotes ?? null;
  const showImdbRating = showImdb?.imdbRating ?? null;
  const showImdbVotes = showImdb?.imdbVotes ?? null;

  // ── Derived state from store ──
  const isInWatchlist = useMemo(
    () => watchlist.some(item => item.itemId === tvId && (item.itemType || 'tv') === 'tv'),
    [watchlist, tvId]
  );

  const isFavorite = useMemo(
    () => episode ? favoriteEpisodeIds.has(episode.id) : false,
    [favoriteEpisodeIds, episode]
  );

  /** Every log of this show, newest first. */
  const showLogs = useMemo(() => storeEpisodes.filter(e => e.seriesId === tvId), [storeEpisodes, tvId]);
  const watchedEpisodeIds = useMemo(() => new Set(showLogs.map(e => e.episodeId)), [showLogs]);
  /** episodeId -> number of times watched (1 + explicit rewatches). */
  const episodeWatchCounts = useMemo(() => countBy(showLogs, e => e.episodeId), [showLogs]);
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

        // Keep "Currently Watching" fresh
        await storeAddToCurrentlyWatching({
          seriesId: tvId,
          name: show.name || '',
          posterPath: show.poster_path || null,
          lastUpdated: new Date().toISOString(),
        });

        // Finale of the last season → drop from Currently Watching / Watchlist when complete
        const realSeasons = show.seasons.filter(s => s.season_number > 0);
        const lastSeason = realSeasons[realSeasons.length - 1];
        if (lastSeason && ep.season_number === lastSeason.season_number && ep.episode_number === lastSeason.episode_count) {
          const seasonMap: Record<number, number> = {};
          for (const s of realSeasons) seasonMap[s.season_number] = s.episode_count;
          if (await StorageProvider.isShowFullyWatched(tvId, seasonMap)) {
            await storeRemoveFromCurrentlyWatching(tvId);
            if (isInWatchlist) await storeRemoveFromWatchlist(tvId, 'tv');
          }
        }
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

  const selectEpisode = async (ep: Episode) => {
    setSelectedSeason(ep.season_number);
    setSelectedEpisode(ep.episode_number);
  };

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

  const toggleFavorite = async () => {
    if (episode) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const newState = !isFavorite;
      await storeToggleFavoriteEpisode(episode.id, newState);
    }
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([
      queryClient.refetchQueries({ queryKey: ['tv', tvId] }),
      selectedSeason !== undefined && selectedEpisode !== undefined
        ? queryClient.refetchQueries({ queryKey: ['tv', tvId, 'season', selectedSeason, 'episode', selectedEpisode] })
        : Promise.resolve(),
      selectedSeason !== undefined && selectedEpisode !== undefined
        ? queryClient.refetchQueries({ queryKey: ['tv_ep_imdb', tvId, selectedSeason, selectedEpisode] })
        : Promise.resolve(),
      queryClient.refetchQueries({ queryKey: ['trailer', 'tv', tvId] }),
      show?.external_ids?.imdb_id
        ? queryClient.refetchQueries({ queryKey: ['imdb', show.external_ids.imdb_id] })
        : Promise.resolve(),
    ]);
    setRefreshing(false);
  }, [queryClient, tvId, selectedSeason, selectedEpisode, show?.external_ids?.imdb_id]);

  return {
    episode,
    show,
    isFavorite,
    isInWatchlist,
    loading,
    refreshing,
    loadError,
    imdbRating,
    imdbVotes,
    showImdbRating,
    showImdbVotes,
    watchedEpisodeIds,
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
    selectEpisode,
    toggleWatchlist,
    toggleFavorite,
    handleRefresh,
  };
};
