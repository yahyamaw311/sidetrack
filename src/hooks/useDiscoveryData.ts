import { useState, useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { tmdbService } from '../services/tmdbService';
import { StorageProvider } from '../services/StorageProvider';
import { useAppStore } from '../store/appStore';
import { SearchResult } from '../types';

/**
 * Fetch a list and save a copy; when that fails (or we're offline) use the last
 * saved copy. Throws only when there is nothing at all to show.
 */
const loadList = async (
  fetchList: () => Promise<SearchResult[]>,
  readCopy: () => Promise<SearchResult[]>,
  saveCopy: (items: SearchResult[]) => Promise<void>,
): Promise<SearchResult[]> => {
  let failure: unknown = new Error('OFFLINE');
  if (!useAppStore.getState().isOffline) {
    try {
      const items = await fetchList();
      if (items.length > 0) {
        saveCopy(items).catch(() => {});
        return items;
      }
      failure = new Error('EMPTY_RESPONSE');
    } catch (error) {
      failure = error;
    }
  }
  const saved = await readCopy();
  if (saved.length > 0) return saved;
  throw failure;
};

export const useDiscoveryData = () => {
  const queryClient = useQueryClient();
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => { isMounted.current = false; };
  }, []);
  const [refreshing, setRefreshing] = useState(false);

  const shows = useQuery({
    queryKey: ['discovery', 'trendingShows'],
    queryFn: () => loadList(tmdbService.getTrending, StorageProvider.getTrendingCache, StorageProvider.setTrendingCache),
  });
  const movies = useQuery({
    queryKey: ['discovery', 'trendingMovies'],
    queryFn: () => loadList(tmdbService.getTrendingMovies, StorageProvider.getTrendingMovieCache, StorageProvider.setTrendingMovieCache),
  });
  const rated = useQuery({
    queryKey: ['discovery', 'topRated'],
    queryFn: () => loadList(tmdbService.getTopRatedMovies, StorageProvider.getTopRatedMovieCache, StorageProvider.setTopRatedMovieCache),
  });

  const trending = shows.data ?? [];
  const trendingMovies = movies.data ?? [];
  const topRated = rated.data ?? [];
  const hasContent = trending.length + trendingMovies.length + topRated.length > 0;

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    tmdbService.clearCache(); // otherwise a refresh returns the same in-memory copy
    try {
      await queryClient.refetchQueries({ queryKey: ['discovery'] });
    } finally {
      if (isMounted.current) setRefreshing(false);
    }
  }, [queryClient]);

  return {
    trending,
    trendingMovies,
    topRated,
    /** First load, nothing to show yet. */
    loading: !hasContent && (shows.isFetching || movies.isFetching || rated.isFetching),
    /** Everything failed and there is no saved copy either. */
    loadError: !hasContent && shows.isError && movies.isError && rated.isError,
    refreshing,
    handleRefresh,
  };
};
