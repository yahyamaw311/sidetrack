import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { tmdbService } from '../services/tmdbService';
import { shareText, titleShareText } from '../utils/share';
import { yearOf } from '../utils/format';
import { DetailCache } from '../services/DetailCache';
import { useAppStore } from '../store/appStore';
import { WatchedMovie, LogFormData, LogSheetMode } from '../types';
import { applyForm } from '../services/logEntries';
import { SnackbarConfig } from '../components/Snackbar';

export const useMovieDetail = (movieId: number) => {
  const queryClient = useQueryClient();
  
  const isMounted = useRef(true);
  const isSubmitting = useRef(false);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);

  const [refreshing, setRefreshing] = useState(false);
  const [trailerPlaying, setTrailerPlaying] = useState(false);
  /** Log sheet state: closed (null), or open in a mode (optionally on an entry). */
  const [sheet, setSheet] = useState<{ mode: LogSheetMode; entry: WatchedMovie | null } | null>(null);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);

  // ── Store selectors ──
  const watchlist = useAppStore(s => s.watchlist);
  const favoriteMovieIds = useAppStore(s => s.favoriteMovieIds);
  const watchedMovies = useAppStore(s => s.watchedMovies);
  const storeLogMovie = useAppStore(s => s.logMovie);
  const storeUpdateMovieLog = useAppStore(s => s.updateMovieLog);
  const storeRemoveMovieLog = useAppStore(s => s.removeMovieLog);
  const storeRestoreMovieLog = useAppStore(s => s.restoreMovieLog);
  const storeToggleFavorite = useAppStore(s => s.toggleFavoriteMovie);
  const storeAddToWatchlist = useAppStore(s => s.addToWatchlist);
  const storeRemoveFromWatchlist = useAppStore(s => s.removeFromWatchlist);

  // ── Derived state from store ──
  const isFavorite = useMemo(() => favoriteMovieIds.has(movieId), [favoriteMovieIds, movieId]);
  const isInWatchlist = useMemo(
    () => watchlist.some(item => item.itemId === movieId && item.itemType === 'movie'),
    [watchlist, movieId]
  );
  /** Every log of this movie, newest first (store order is already newest first). */
  const movieLogs = useMemo(() => watchedMovies.filter(m => m.movieId === movieId), [watchedMovies, movieId]);
  const latestEntry = movieLogs[0] ?? null;
  const watchCount = movieLogs.length;
  const rewatchCount = useMemo(() => movieLogs.filter(m => m.rewatch).length, [movieLogs]);
  const isWatched = watchCount > 0;

  // React Query Fetching
  const { data: movie, isLoading: loading, error } = useQuery({
    queryKey: ['movie', movieId],
    queryFn: async () => {
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getMovieDetails(movieId);
      }
      if (!data) {
        data = await DetailCache.getCachedMovieDetail(movieId);
      } else {
        DetailCache.cacheMovieDetail(movieId, data);
      }
      if (!data) throw new Error('Failed to load movie');
      return data;
    },
    enabled: !!movieId,
  });

  const { data: imdbData } = useQuery({
    queryKey: ['imdb', movie?.imdb_id],
    queryFn: async () => {
      const imdbId = movie!.imdb_id!;
      let data = null;
      if (!useAppStore.getState().isOffline) {
        data = await tmdbService.getIMDbRating(imdbId);
      }
      if (!data) {
        data = await DetailCache.getCachedIMDbRating(imdbId);
      } else {
        DetailCache.cacheIMDbRating(imdbId, data);
      }
      return data;
    },
    enabled: !!movie?.imdb_id,
  });

  const { data: trailerKey } = useQuery({
    queryKey: ['trailer', movieId],
    queryFn: async () => {
      if (useAppStore.getState().isOffline) return null;
      return await tmdbService.getMovieTrailer(movieId);
    },
    enabled: !!movieId,
  });

  const loadError = !!error;
  const imdbRating = imdbData?.imdbRating ?? null;
  const imdbVotes = imdbData?.imdbVotes ?? null;

  // For backward compatibility
  const loadData = useCallback(async () => {
    await queryClient.refetchQueries({ queryKey: ['movie', movieId] });
  }, [queryClient, movieId]);

  const toggleWatchlist = async () => {
    if (!movie) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (isInWatchlist) {
      await storeRemoveFromWatchlist(movieId, 'movie');
    } else {
      await storeAddToWatchlist({
        itemId: movieId,
        name: movie.title,
        posterPath: movie.poster_path,
        addedDate: new Date().toISOString(),
        itemType: 'movie',
      });
    }
  };

  const toggleFavorite = async () => {
    if (!movie) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const newState = !isFavorite;
    await storeToggleFavorite(movieId, newState, newState ? {
      movieId: movie.id,
      title: movie.title,
      posterPath: movie.poster_path,
      addedDate: new Date().toISOString(),
    } : undefined);
  };

  /**
   * Open the log sheet. With no argument it picks the natural mode: a first
   * log, or editing the latest entry. Rewatches are only ever logged when the
   * caller explicitly asks for mode 'rewatch'.
   */
  const openLogSheet = useCallback((mode?: LogSheetMode, entry?: WatchedMovie) => {
    if (!movie) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const resolved: LogSheetMode = mode ?? (latestEntry ? 'edit' : 'new');
    setSheet({ mode: resolved, entry: resolved === 'edit' ? (entry ?? latestEntry) : null });
  }, [movie, latestEntry]);

  const closeLogSheet = useCallback(() => setSheet(null), []);

  const handleSubmitLog = async (form: LogFormData): Promise<boolean> => {
    if (!movie || !sheet || isSubmitting.current) return false;
    isSubmitting.current = true;
    try {
      let message: string;
      if (sheet.mode === 'edit' && sheet.entry) {
        const ok = await storeUpdateMovieLog(applyForm(sheet.entry, form));
        if (!ok) return false;
        message = `Updated ${movie.title}`;
      } else {
        const base = {
          movieId: movie.id,
          title: movie.title,
          posterPath: movie.poster_path,
          backdropPath: movie.backdrop_path,
          runtime: movie.runtime,
          releaseDate: movie.release_date,
          genres: movie.genres.map(g => g.name),
          overview: movie.overview,
        };
        const draft = applyForm({ ...base, logId: '' } as WatchedMovie, {
          ...form,
          // Rewatch mode is the explicit "count this again" action.
          rewatch: sheet.mode === 'rewatch' ? true : form.rewatch,
        });
        // An empty logId tells the store to assign one (or reuse the latest on update).
        const outcome = await storeLogMovie(draft);
        if (!outcome) return false;
        message = outcome.kind === 'rewatch'
          ? `Logged rewatch of ${movie.title} · ${watchCount + 1}× watched`
          : outcome.kind === 'updated' ? `Updated ${movie.title}` : `Logged ${movie.title}`;
        // Auto-remove from watchlist once watched
        if (isInWatchlist) await storeRemoveFromWatchlist(movieId, 'movie');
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

  /** Delete one diary entry, with an Undo action. */
  const removeLog = useCallback(async (logId: string) => {
    const removed = await storeRemoveMovieLog(logId);
    if (!removed || !isMounted.current) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    setSheet(null);
    setSnackbar({
      message: removed.rewatch ? 'Rewatch removed' : 'Log removed',
      type: 'info',
      duration: 5000,
      action: { label: 'Undo', onPress: () => { storeRestoreMovieLog(removed); } },
    });
  }, [storeRemoveMovieLog, storeRestoreMovieLog]);

  const share = async () => {
    if (!movie) return;
    const result = await shareText(titleShareText('movie', movieId, movie.title, yearOf(movie.release_date)), movie.title);
    if (!isMounted.current) return;
    if (result === 'copied') setSnackbar({ message: 'Link copied' });
    else if (result === 'failed') setSnackbar({ message: "Couldn't share this", type: 'error' });
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    tmdbService.clearCache();
    try {
      await loadData();
    } finally {
      if (isMounted.current) setRefreshing(false);
    }
  }, [loadData]);

  return {
    movie,
    loading,
    refreshing,
    loadError,
    isFavorite,
    isInWatchlist,
    imdbRating,
    imdbVotes,
    trailerKey,
    trailerPlaying,
    setTrailerPlaying,
    isWatched,
    movieLogs,
    latestEntry,
    watchCount,
    rewatchCount,
    sheet,
    openLogSheet,
    closeLogSheet,
    handleSubmitLog,
    removeLog,
    snackbar,
    setSnackbar,
    loadData,
    handleRefresh,
    toggleWatchlist,
    toggleFavorite,
    share,
  };
};
