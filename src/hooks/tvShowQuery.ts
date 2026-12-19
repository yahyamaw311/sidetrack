import { DetailCache } from '../services/DetailCache';
import { tmdbService } from '../services/tmdbService';
import { useAppStore } from '../store/appStore';

/**
 * A show's details: network first, then the copy saved for offline use.
 * Shared so every screen that fills this cache entry fills it the same way.
 */
export const tvShowQuery = (tvId: number) => ({
  queryKey: ['tv', tvId] as const,
  queryFn: async () => {
    const fresh = useAppStore.getState().isOffline ? null : await tmdbService.getTVShowDetails(tvId);
    if (fresh) DetailCache.cacheTVShowDetail(tvId, fresh);
    const data = fresh ?? await DetailCache.getCachedTVShowDetail(tvId);
    if (!data) throw new Error('Show not found');
    return data;
  },
});
