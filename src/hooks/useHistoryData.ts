import { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { LayoutAnimation } from 'react-native';
import { useAppStore } from '../store/appStore';
import { Preferences, WatchedEpisode, WatchedMovie } from '../types';
import { SnackbarConfig } from '../components/Snackbar';
import { toTime } from '../services/logEntries';

export type TVDrillLevel = 'shows' | 'episodes';
export type HistorySortBy = Preferences['logSort'];
export type HistoryMediaType = 'all' | 'movie' | 'show';

/** A ready-made view of the log, opened from another screen. */
export interface HistoryPreset {
  media?: HistoryMediaType;
  favorites?: boolean;
  rewatches?: boolean;
}

export interface ShowGroup {
  seriesId: number;
  seriesName: string;
  posterPath?: string | null;
  /** Every log for the show (a rewatched episode appears once per log). */
  episodes: WatchedEpisode[];
  /** Distinct episodes watched at least once. */
  uniqueEpisodeCount: number;
  /** Logs explicitly marked as rewatches. */
  rewatchCount: number;
  seasons: number[];
  latestDate: string;
}

export type UnifiedItem =
  | { type: 'movie'; data: import('../types').WatchedMovie; sortDate: string }
  | { type: 'show'; data: ShowGroup; sortDate: string };

export const useHistoryData = () => {
  // ── Store selectors (single source of truth) ──
  const movies = useAppStore(s => s.watchedMovies);
  const episodes = useAppStore(s => s.watchedEpisodes);
  const favoriteMovieIds = useAppStore(s => s.favoriteMovieIds);
  const favoriteEpisodeIds = useAppStore(s => s.favoriteEpisodeIds);
  const storeRemoveMovieLog = useAppStore(s => s.removeMovieLog);
  const storeRemoveEpisodeLog = useAppStore(s => s.removeEpisodeLog);
  const storeRestoreMovieLog = useAppStore(s => s.restoreMovieLog);
  const storeRestoreEpisodeLog = useAppStore(s => s.restoreEpisodeLog);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);
  const hydrate = useAppStore(s => s.hydrate);
  const loading = !useAppStore(s => s.hydrated);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Favorites filter state
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  // TV drill-down state
  const [selectedShowId, setSelectedShowId] = useState<number | null>(null);
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set());

  // Pagination state
  const PAGE_SIZE = 20;
  const [page, setPage] = useState(1);

  // Sorting & Filtering
  const sortBy = useAppStore(s => s.preferences.logSort);
  const setPreferences = useAppStore(s => s.setPreferences);
  const setSortBy = useCallback((logSort: HistorySortBy) => { setPreferences({ logSort }); }, [setPreferences]);
  const [filterMediaType, setFilterMediaType] = useState<HistoryMediaType>('all');
  const [filterGenre, setFilterGenre] = useState<string | null>(null);
  /** Show only logs the user explicitly marked as rewatches. */
  const [rewatchesOnly, setRewatchesOnly] = useState(false);

  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await hydrate();
    } finally {
      if (isMounted.current) {
        setPage(1);
        setRefreshing(false);
      }
    }
  }, [hydrate]);

  /** Run a delete while showing a per-row spinner, keyed by logId. */
  const withDeleting = async <T,>(logId: string, fn: () => Promise<T>): Promise<T> => {
    setDeletingIds(prev => new Set(prev).add(logId));
    try {
      return await fn();
    } finally {
      if (isMounted.current) {
        setDeletingIds(prev => {
          const next = new Set(prev);
          next.delete(logId);
          return next;
        });
      }
    }
  };

  /** Remove one movie log (other rewatch logs of the same movie stay). Undoable. */
  const handleRemoveMovie = useCallback(async (logId: string) => {
    const removed: WatchedMovie | null = await withDeleting(logId, () => storeRemoveMovieLog(logId));
    if (!removed || !isMounted.current) return;
    setSnackbar({
      message: `Removed ${removed.rewatch ? 'rewatch of ' : ''}${removed.title}`,
      type: 'info',
      duration: 5000,
      action: { label: 'Undo', onPress: () => { storeRestoreMovieLog(removed); } },
    });
  }, [storeRemoveMovieLog, storeRestoreMovieLog]);

  /** Remove one episode log. Undoable. */
  const handleRemoveEpisode = useCallback(async (logId: string) => {
    const removed: WatchedEpisode | null = await withDeleting(logId, () => storeRemoveEpisodeLog(logId));
    if (!removed || !isMounted.current) return;
    setSnackbar({
      message: `Removed ${removed.rewatch ? 'rewatch of ' : ''}S${removed.seasonNumber}E${removed.episodeNumber}`,
      type: 'info',
      duration: 5000,
      action: { label: 'Undo', onPress: () => { storeRestoreEpisodeLog(removed); } },
    });
  }, [storeRemoveEpisodeLog, storeRestoreEpisodeLog]);

  const query = searchQuery.trim().toLowerCase();

  // Reset page when filters/search change
  useEffect(() => {
    setPage(1);
  }, [searchQuery, showFavoritesOnly, filterMediaType, filterGenre, sortBy, rewatchesOnly]);

  // Group episodes by show
  const showGroups: ShowGroup[] = useMemo(() => {
    const grouped: Record<number, ShowGroup> = {};
    let episodesToGroup = showFavoritesOnly
      ? episodes.filter(ep => favoriteEpisodeIds.has(ep.episodeId))
      : episodes;

    // Apply Genre Filter to episodes
    if (filterGenre) {
      episodesToGroup = episodesToGroup.filter(ep => ep.genres?.includes(filterGenre));
    }
    if (rewatchesOnly) {
      episodesToGroup = episodesToGroup.filter(ep => ep.rewatch);
    }

    const seasonSets: Record<number, Set<number>> = {};
    const latestTimes: Record<number, number> = {};
    for (const ep of episodesToGroup) {
      if (!grouped[ep.seriesId]) {
        seasonSets[ep.seriesId] = new Set();
        latestTimes[ep.seriesId] = toTime(ep.watchedDate);
        grouped[ep.seriesId] = {
          seriesId: ep.seriesId,
          seriesName: ep.seriesName || 'Unknown show',
          posterPath: ep.stillPath,
          episodes: [],
          uniqueEpisodeCount: 0,
          rewatchCount: 0,
          seasons: [],
          latestDate: ep.watchedDate,
        };
      }
      const group = grouped[ep.seriesId];
      group.episodes.push(ep);
      if (ep.rewatch) group.rewatchCount++;
      seasonSets[ep.seriesId].add(ep.seasonNumber);
      const t = toTime(ep.watchedDate);
      if (t > latestTimes[ep.seriesId]) {
        latestTimes[ep.seriesId] = t;
        group.latestDate = ep.watchedDate;
      }
    }
    return Object.values(grouped).map(g => ({
      ...g,
      uniqueEpisodeCount: new Set(g.episodes.map(e => e.episodeId)).size,
      seasons: [...seasonSets[g.seriesId]].sort((a, b) => a - b),
    }));
  }, [episodes, showFavoritesOnly, favoriteEpisodeIds, filterGenre, rewatchesOnly]);

  // Available Genres
  const allAvailableGenres = useMemo(() => {
    const genreSet = new Set<string>();
    movies.forEach(m => m.genres?.forEach(g => genreSet.add(g)));
    episodes.forEach(e => e.genres?.forEach(g => genreSet.add(g)));
    return Array.from(genreSet).sort();
  }, [movies, episodes]);

  // Unified list: movies + show groups, sorted and filtered
  const unifiedItems: UnifiedItem[] = useMemo(() => {
    const items: UnifiedItem[] = [];

    // Filter and add movies
    if (filterMediaType === 'all' || filterMediaType === 'movie') {
      for (const m of movies) {
        if (query && !m.title.toLowerCase().includes(query)) continue;
        if (showFavoritesOnly && !favoriteMovieIds.has(m.movieId)) continue;
        if (filterGenre && !m.genres?.includes(filterGenre)) continue;
        if (rewatchesOnly && !m.rewatch) continue;
        items.push({ type: 'movie', data: m, sortDate: m.watchedDate });
      }
    }

    // Add show groups
    if (filterMediaType === 'all' || filterMediaType === 'show') {
      for (const g of showGroups) {
        if (query && !g.seriesName.toLowerCase().includes(query)) continue;
        // Genre filter is already applied to showGroups because it affects which episodes are inside
        items.push({ type: 'show', data: g, sortDate: g.latestDate });
      }
    }

    // Apply Sorting (dates parsed once, not on every comparison)
    if (sortBy === 'date') {
      const times = new Map(items.map(it => [it, toTime(it.sortDate)]));
      return items.sort((a, b) => times.get(b)! - times.get(a)!);
    }
    return items.sort((a, b) => {
      if (sortBy === 'rating') {
        const getRating = (item: UnifiedItem) => {
          if (item.type === 'movie') return item.data.rating !== null ? item.data.rating : -1;
          const ratedEps = item.data.episodes.filter(ep => ep.rating !== null);
          return ratedEps.length > 0 ? ratedEps.reduce((s, e) => s + (e.rating || 0), 0) / ratedEps.length : -1;
        };
        return getRating(b) - getRating(a);
      }
      if (sortBy === 'title') {
        const getTitle = (item: UnifiedItem) => item.type === 'movie' ? item.data.title : item.data.seriesName;
        return getTitle(a).localeCompare(getTitle(b));
      }
      return 0;
    });
  }, [movies, showGroups, query, showFavoritesOnly, favoriteMovieIds, filterMediaType, filterGenre, sortBy, rewatchesOnly]);

  /** Total explicit rewatch logs (drives the Rewatches chip). */
  const totalRewatches = useMemo(
    () => movies.filter(m => m.rewatch).length + episodes.filter(e => e.rewatch).length,
    [movies, episodes],
  );

  // Paginate items
  const paginatedItems = useMemo(() => {
    return unifiedItems.slice(0, page * PAGE_SIZE);
  }, [unifiedItems, page]);

  const loadMore = useCallback(() => {
    if (page * PAGE_SIZE < unifiedItems.length) {
      setPage(p => p + 1);
    }
  }, [page, unifiedItems.length]);

  // Selected show / season data for drill-down
  const selectedShow = useMemo(() => {
    if (selectedShowId === null) return null;
    return showGroups.find(s => s.seriesId === selectedShowId) ?? null;
  }, [showGroups, selectedShowId]);

  // All episodes for the selected show, most recently watched first
  const selectedShowEpisodes = useMemo(() => {
    if (!selectedShow) return [];
    // Episodes come from the store already newest-first; keep that order.
    return selectedShow.episodes;
  }, [selectedShow]);

  const drillIntoShow = useCallback((seriesId: number) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSelectedShowId(seriesId);
  }, []);

  const drillBack = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSelectedShowId(null);
  }, []);

  // Falls back to the list by itself once a show has no logs left to show.
  const tvLevel: TVDrillLevel = selectedShow ? 'episodes' : 'shows';
  useEffect(() => {
    if (selectedShowId !== null && !selectedShow) setSelectedShowId(null);
  }, [selectedShowId, selectedShow]);

  const applyPreset = useCallback((preset: HistoryPreset) => {
    setSelectedShowId(null);
    setSearchQuery('');
    setFilterGenre(null);
    setFilterMediaType(preset.media ?? 'all');
    setShowFavoritesOnly(!!preset.favorites);
    setRewatchesOnly(!!preset.rewatches);
  }, []);

  return {
    applyPreset,
    episodes,
    loading,
    refreshing,
    searchQuery,
    setSearchQuery,
    showFavoritesOnly,
    setShowFavoritesOnly,
    favoriteMovieIds,
    favoriteEpisodeIds,
    tvLevel,
    unifiedItems: paginatedItems,
    hasMore: page * PAGE_SIZE < unifiedItems.length,
    loadMore,
    totalCount: unifiedItems.length,
    selectedShow,
    selectedShowEpisodes,
    handleRefresh,
    handleRemoveMovie,
    handleRemoveEpisode,
    drillIntoShow,
    drillBack,
    deletingIds,
    snackbar,
    setSnackbar,
    sortBy,
    setSortBy,
    filterMediaType,
    setFilterMediaType,
    filterGenre,
    setFilterGenre,
    rewatchesOnly,
    setRewatchesOnly,
    totalRewatches,
    allAvailableGenres,
  };
};
