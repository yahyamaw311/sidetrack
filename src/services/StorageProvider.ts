/**
 * StorageProvider — the only module that talks to AsyncStorage for user data.
 *
 * Design:
 *  - Every collection is loaded once into an in-memory cache; reads are served
 *    from memory, so a write no longer has to re-read and re-parse the whole
 *    history first.
 *  - Every read-modify-write runs under `storageMutex`, so two quick taps can
 *    never interleave and lose an update.
 *  - Writes are immutable: the cache is only replaced after AsyncStorage has
 *    accepted the new value, and failures propagate to the caller (the store
 *    uses that to roll back its optimistic update).
 *  - A value that fails to parse is copied to a `__corrupt_<ts>` key before
 *    falling back to an empty default, so data is never silently destroyed.
 *  - Diary entries (movies / episodes) are keyed by `logId`; the schema is
 *    versioned and migrated on boot (v1 keyed episodes by episodeId, which
 *    made rewatches impossible; v2 could still hold watchlist items under the
 *    keys and field names of older versions, which made them undeletable).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  WatchedEpisode, QueuedItem, WatchedMovie, FavoriteMovie, CurrentlyWatchingItem, SearchResult, BackupFile, Preferences,
} from '../types';
import { storageMutex } from './Mutex';
import { notifyErrorGlobal } from '../contexts/ErrorNotifier';
import {
  entriesFromStored, indexByLogId, indexWatchlist, sanitizeEpisode, sanitizeFavoriteMovie, sanitizeMovie,
  sanitizeQueued, sanitizeWatching, sortByDateDesc, toTime, watchlistKey,
} from './logEntries';

export const SCHEMA_VERSION = 3;

export const STORAGE_KEYS = {
  SCHEMA_VERSION: '@sidetrack_schema_version',
  WATCHED: '@sidetrack_watched',
  FAVORITES: '@sidetrack_favorites',
  WATCHLIST: '@sidetrack_watchlist',
  WATCHED_MOVIES: '@sidetrack_watched_movies',
  FAVORITE_MOVIES: '@sidetrack_favorite_movies',
  CURRENTLY_WATCHING: '@sidetrack_currently_watching',
  SEARCH_HISTORY: '@sidetrack_search_history',
  CONSENT_GIVEN: '@sidetrack_consent_given',
  TMDB_API_KEY: '@sidetrack_tmdb_api_key',
  PREFERENCES: '@sidetrack_preferences',
  ONBOARDING_COMPLETE: '@sidetrack_onboarding_complete',
  TRENDING_TV: '@cache_trending_tv',
  TRENDING_MOVIE: '@cache_trending_movie',
  TOP_RATED_MOVIE: '@cache_top_rated_movie',
} as const;

export const DETAIL_CACHE_PREFIX = '@sidetrack_detail_cache_';
const SEARCH_HISTORY_LIMIT = 10;

type MovieMap = Record<string, WatchedMovie>;
type EpisodeMap = Record<string, WatchedEpisode>;
type WatchlistMap = Record<string, QueuedItem>;

// ── Low-level JSON I/O ──────────────────────────────────────────────────────

/** Read + parse. I/O errors throw (so we never overwrite data we failed to read). */
const readJson = async <T>(key: string, fallback: T): Promise<T> => {
  const raw = await AsyncStorage.getItem(key);
  if (raw == null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Quarantine the unreadable value instead of losing it on the next write.
    const backupKey = `${key}__corrupt_${Date.now()}`;
    try { await AsyncStorage.setItem(backupKey, raw); } catch { /* best effort */ }
    console.warn(`[StorageProvider] corrupt JSON in ${key}, moved to ${backupKey}`);
    notifyErrorGlobal('Some saved data was unreadable and has been set aside', 'storage');
    return fallback;
  }
};

const writeJson = async (key: string, value: unknown): Promise<void> => {
  await AsyncStorage.setItem(key, JSON.stringify(value));
};

/** Best-effort write for caches — never throws. */
const writeJsonQuiet = async (key: string, value: unknown): Promise<void> => {
  try { await writeJson(key, value); } catch (e) { console.warn(`[StorageProvider] cache write failed for ${key}`, e); }
};

// ── Cached collections ─────────────────────────────────────────────────────

const memory = new Map<string, unknown>();

interface CollectionSpec<T> {
  key: string;
  fallback: () => T;
  /** Coerce whatever is stored (any historic shape) into the current shape. */
  normalize?: (stored: unknown) => T;
}

const load = async <T>(spec: CollectionSpec<T>): Promise<T> => {
  if (memory.has(spec.key)) return memory.get(spec.key) as T;
  const stored = await readJson<unknown>(spec.key, spec.fallback());
  // Another caller may have loaded (and even changed) this collection while we
  // were reading: its copy is newer, so never overwrite it with ours.
  if (memory.has(spec.key)) return memory.get(spec.key) as T;
  const value = spec.normalize ? spec.normalize(stored) : (stored as T);
  memory.set(spec.key, value);
  return value;
};

/** Serialized, immutable read-modify-write. `fn` must return a NEW value. */
const mutate = <T>(spec: CollectionSpec<T>, fn: (current: T) => T): Promise<T> =>
  storageMutex.runExclusive(async () => {
    const next = fn(await load(spec));
    await writeJson(spec.key, next);
    memory.set(spec.key, next); // only after a successful write
    return next;
  });

const MOVIES: CollectionSpec<MovieMap> = {
  key: STORAGE_KEYS.WATCHED_MOVIES,
  fallback: () => ({}),
  normalize: s => indexByLogId(entriesFromStored(s, sanitizeMovie)),
};
const EPISODES: CollectionSpec<EpisodeMap> = {
  key: STORAGE_KEYS.WATCHED,
  fallback: () => ({}),
  normalize: s => indexByLogId(entriesFromStored(s, sanitizeEpisode)),
};
const isPlainObject = (s: unknown): s is Record<string, unknown> => !!s && typeof s === 'object' && !Array.isArray(s);
const FAVORITE_EPISODES: CollectionSpec<Record<string, boolean>> = {
  key: STORAGE_KEYS.FAVORITES, fallback: () => ({}), normalize: s => (isPlainObject(s) ? s as Record<string, boolean> : {}),
};
const FAVORITE_MOVIES: CollectionSpec<Record<string, FavoriteMovie>> = {
  key: STORAGE_KEYS.FAVORITE_MOVIES, fallback: () => ({}),
  normalize: s => Object.fromEntries(entriesFromStored(s, sanitizeFavoriteMovie).map(f => [f.movieId, f])),
};
const WATCHLIST: CollectionSpec<WatchlistMap> = {
  key: STORAGE_KEYS.WATCHLIST, fallback: () => ({}),
  // Always re-key from the item itself: older versions used `603` and `movie_603`
  // as keys, so trusting the stored key would make those items undeletable.
  normalize: s => indexWatchlist(entriesFromStored(s, sanitizeQueued)),
};
const CURRENTLY_WATCHING: CollectionSpec<CurrentlyWatchingItem[]> = {
  key: STORAGE_KEYS.CURRENTLY_WATCHING, fallback: () => [], normalize: s => entriesFromStored(s, sanitizeWatching),
};
const SEARCH_HISTORY: CollectionSpec<SearchResult[]> = {
  key: STORAGE_KEYS.SEARCH_HISTORY, fallback: () => [], normalize: s => (Array.isArray(s) ? s : []),
};

export const DEFAULT_PREFERENCES: Preferences = { watchlistSort: 'newest', logSort: 'date' };
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed.includes(value as T) ? value as T : fallback);
const PREFERENCES: CollectionSpec<Preferences> = {
  key: STORAGE_KEYS.PREFERENCES, fallback: () => DEFAULT_PREFERENCES,
  normalize: s => {
    const stored = isPlainObject(s) ? s : {};
    return {
      watchlistSort: oneOf(stored.watchlistSort, ['newest', 'oldest', 'title'], DEFAULT_PREFERENCES.watchlistSort),
      logSort: oneOf(stored.logSort, ['date', 'rating', 'title'], DEFAULT_PREFERENCES.logSort),
    };
  },
};

const without = <V>(map: Record<string, V>, key: string): Record<string, V> => {
  if (!(key in map)) return map;
  const next = { ...map };
  delete next[key];
  return next;
};

// ── Public API ─────────────────────────────────────────────────────────────

export const StorageProvider = {
  /**
   * Bring stored data up to SCHEMA_VERSION. Idempotent and crash-safe: each
   * collection is rewritten in a single setItem, and the version is bumped last.
   */
  migrate: async (): Promise<void> => {
    const current = Number(await AsyncStorage.getItem(STORAGE_KEYS.SCHEMA_VERSION)) || 1;
    if (current >= SCHEMA_VERSION) return;
    await storageMutex.runExclusive(async () => {
      for (const spec of [MOVIES, EPISODES, WATCHLIST] as CollectionSpec<unknown>[]) {
        memory.delete(spec.key);
        await writeJson(spec.key, await load(spec));
      }
      await AsyncStorage.setItem(STORAGE_KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
    });
  },

  /** Resolves once every write queued so far has settled. */
  whenIdle: (): Promise<void> => storageMutex.runExclusive(async () => {}),

  // ── Movie diary ──

  getWatchedMovies: async (): Promise<WatchedMovie[]> =>
    sortByDateDesc(Object.values(await load(MOVIES))),

  /** Insert or replace a movie log by its logId. */
  saveMovieLog: async (entry: WatchedMovie): Promise<void> => {
    await mutate(MOVIES, map => ({ ...map, [entry.logId]: entry }));
  },

  deleteMovieLog: async (logId: string): Promise<void> => {
    await mutate(MOVIES, map => without(map, logId));
  },

  // ── Episode diary ──

  getAllWatchedEpisodes: async (): Promise<WatchedEpisode[]> =>
    sortByDateDesc(Object.values(await load(EPISODES))),

  getEpisodeLogs: async (episodeId: number): Promise<WatchedEpisode[]> =>
    sortByDateDesc(Object.values(await load(EPISODES)).filter(e => e.episodeId === episodeId)),

  saveEpisodeLog: async (entry: WatchedEpisode): Promise<void> => {
    await mutate(EPISODES, map => ({ ...map, [entry.logId]: entry }));
  },

  deleteEpisodeLog: async (logId: string): Promise<void> => {
    await mutate(EPISODES, map => without(map, logId));
  },

  /** Save many logs in a single write: all of them land, or none. */
  saveEpisodeLogs: async (entries: WatchedEpisode[]): Promise<void> => {
    await mutate(EPISODES, map => ({ ...map, ...indexByLogId(entries) }));
  },

  deleteEpisodeLogs: async (logIds: string[]): Promise<void> => {
    await mutate(EPISODES, map => logIds.reduce(without, map));
  },

  /** True when every regular-season episode of a show has at least one log. */
  isShowFullyWatched: async (seriesId: number, totalEpisodesBySeasons: Record<number, number>): Promise<boolean> => {
    const episodes = Object.values(await load(EPISODES));
    let totalExpected = 0;
    for (const [season, count] of Object.entries(totalEpisodesBySeasons)) {
      if (Number(season) > 0) totalExpected += count;
    }
    const watchedIds = new Set(
      episodes.filter(w => w.seriesId === seriesId && w.seasonNumber > 0).map(w => w.episodeId),
    );
    return totalExpected > 0 && watchedIds.size >= totalExpected;
  },

  // ── Favorites (episodes) ──

  toggleFavoriteEpisode: async (episodeId: number, isFavorite: boolean): Promise<void> => {
    await mutate(FAVORITE_EPISODES, map => (isFavorite ? { ...map, [episodeId]: true } : without(map, String(episodeId))));
  },

  isEpisodeFavorite: async (episodeId: number): Promise<boolean> => !!(await load(FAVORITE_EPISODES))[episodeId],

  getAllFavorites: async (): Promise<number[]> => Object.keys(await load(FAVORITE_EPISODES)).map(Number),

  // ── Favorites (movies) ──

  toggleFavoriteMovie: async (movieId: number, isFavorite: boolean, movieInfo?: FavoriteMovie): Promise<void> => {
    await mutate(FAVORITE_MOVIES, map =>
      (isFavorite && movieInfo ? { ...map, [movieId]: movieInfo } : without(map, String(movieId))));
  },

  isMovieFavorite: async (movieId: number): Promise<boolean> => !!(await load(FAVORITE_MOVIES))[movieId],

  getAllFavoriteMovies: async (): Promise<FavoriteMovie[]> => Object.values(await load(FAVORITE_MOVIES)),

  // ── Watchlist ──

  addToWatchlist: async (item: QueuedItem): Promise<void> => {
    await mutate(WATCHLIST, map => ({ ...map, [watchlistKey(item.itemId, item.itemType)]: item }));
  },

  removeFromWatchlist: async (itemId: number, itemType: 'tv' | 'movie'): Promise<void> => {
    await mutate(WATCHLIST, map => without(map, watchlistKey(itemId, itemType)));
  },

  getWatchlist: async (): Promise<QueuedItem[]> =>
    Object.values(await load(WATCHLIST)).sort((a, b) => toTime(b.addedDate) - toTime(a.addedDate)),

  // ── Currently watching ──

  addToCurrentlyWatching: async (item: CurrentlyWatchingItem): Promise<void> => {
    await mutate(CURRENTLY_WATCHING, list => [
      { ...item, lastUpdated: new Date().toISOString() },
      ...list.filter(i => i.seriesId !== item.seriesId),
    ]);
  },

  removeFromCurrentlyWatching: async (seriesId: number): Promise<void> => {
    await mutate(CURRENTLY_WATCHING, list => list.filter(i => i.seriesId !== seriesId));
  },

  getCurrentlyWatching: async (): Promise<CurrentlyWatchingItem[]> => load(CURRENTLY_WATCHING),

  // ── Search history (recently tapped items) ──

  getSearchHistory: async (): Promise<SearchResult[]> => load(SEARCH_HISTORY),

  addSearchHistoryItem: async (item: SearchResult): Promise<void> => {
    await mutate(SEARCH_HISTORY, list =>
      [item, ...list.filter(h => !(h.id === item.id && h.media_type === item.media_type))].slice(0, SEARCH_HISTORY_LIMIT));
  },

  removeSearchHistoryItem: async (id: number, mediaType: string): Promise<void> => {
    await mutate(SEARCH_HISTORY, list => list.filter(h => !(h.id === id && h.media_type === mediaType)));
  },

  clearSearchHistory: async (): Promise<void> => {
    await mutate(SEARCH_HISTORY, () => []);
  },

  // ── Preferences ──

  /** Never throws: losing a sort order must not stop the app from opening. */
  getPreferences: async (): Promise<Preferences> => {
    try {
      return await load(PREFERENCES);
    } catch {
      return DEFAULT_PREFERENCES;
    }
  },

  savePreferences: async (changes: Partial<Preferences>): Promise<void> => {
    await mutate(PREFERENCES, current => ({ ...current, ...changes }));
  },

  // ── Consent & API key ──

  hasGivenConsent: async (): Promise<boolean | null> => {
    try {
      const value = await AsyncStorage.getItem(STORAGE_KEYS.CONSENT_GIVEN);
      return value != null ? JSON.parse(value) : null;
    } catch {
      return null;
    }
  },

  setConsentGiven: async (given: boolean): Promise<void> => {
    await AsyncStorage.setItem(STORAGE_KEYS.CONSENT_GIVEN, JSON.stringify(given));
  },

  getTmdbApiKey: async (): Promise<string | null> => {
    try {
      return await AsyncStorage.getItem(STORAGE_KEYS.TMDB_API_KEY);
    } catch {
      return null;
    }
  },

  setTmdbApiKey: async (key: string | null): Promise<void> => {
    if (key) await AsyncStorage.setItem(STORAGE_KEYS.TMDB_API_KEY, key);
    else await AsyncStorage.removeItem(STORAGE_KEYS.TMDB_API_KEY);
  },

  // ── Onboarding ──

  hasCompletedOnboarding: async (): Promise<boolean> => {
    try {
      return (await AsyncStorage.getItem(STORAGE_KEYS.ONBOARDING_COMPLETE)) === 'true';
    } catch {
      return false;
    }
  },

  completeOnboarding: async (): Promise<void> => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.ONBOARDING_COMPLETE, 'true');
    } catch (e) {
      console.warn('[StorageProvider] failed to save onboarding flag', e);
    }
  },

  // ── Discovery caches (offline fallbacks; best effort) ──

  getTrendingCache: async (): Promise<SearchResult[]> => readJson<SearchResult[]>(STORAGE_KEYS.TRENDING_TV, []).catch(() => []),
  setTrendingCache: (data: SearchResult[]) => writeJsonQuiet(STORAGE_KEYS.TRENDING_TV, data),
  getTrendingMovieCache: async (): Promise<SearchResult[]> => readJson<SearchResult[]>(STORAGE_KEYS.TRENDING_MOVIE, []).catch(() => []),
  setTrendingMovieCache: (data: SearchResult[]) => writeJsonQuiet(STORAGE_KEYS.TRENDING_MOVIE, data),
  getTopRatedMovieCache: async (): Promise<SearchResult[]> => readJson<SearchResult[]>(STORAGE_KEYS.TOP_RATED_MOVIE, []).catch(() => []),
  setTopRatedMovieCache: (data: SearchResult[]) => writeJsonQuiet(STORAGE_KEYS.TOP_RATED_MOVIE, data),

  // ── Maintenance ──

  /** Remove cached TMDB detail pages and discovery caches. User data is untouched. */
  clearApiCaches: async (): Promise<number> => {
    const keys = (await AsyncStorage.getAllKeys()).filter(k =>
      k.startsWith(DETAIL_CACHE_PREFIX) || k.startsWith('@cache_'));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
    return keys.length;
  },

  /** Permanently delete everything this app stored, and drop the memory cache. */
  clearAllData: async (): Promise<void> => {
    await storageMutex.runExclusive(async () => {
      await AsyncStorage.clear();
      memory.clear();
      await AsyncStorage.setItem(STORAGE_KEYS.SCHEMA_VERSION, String(SCHEMA_VERSION));
    });
  },

  /** Snapshot of all user data (no API key, no consent, no caches). */
  exportUserData: async (): Promise<BackupFile> => ({
    app: 'sidetrack',
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      watchedMovies: await StorageProvider.getWatchedMovies(),
      watchedEpisodes: await StorageProvider.getAllWatchedEpisodes(),
      watchlist: await StorageProvider.getWatchlist(),
      favoriteMovies: await StorageProvider.getAllFavoriteMovies(),
      favoriteEpisodeIds: await StorageProvider.getAllFavorites(),
      currentlyWatching: await StorageProvider.getCurrentlyWatching(),
    },
  }),

  /**
   * Write a full, already-validated data set. Each collection is a single
   * setItem; the memory cache is only updated after every write succeeded.
   */
  replaceUserData: async (data: BackupFile['data']): Promise<void> => {
    await storageMutex.runExclusive(async () => {
      const next: Array<[string, unknown]> = [
        [MOVIES.key, indexByLogId(data.watchedMovies)],
        [EPISODES.key, indexByLogId(data.watchedEpisodes)],
        [WATCHLIST.key, indexWatchlist(data.watchlist)],
        [FAVORITE_MOVIES.key, Object.fromEntries(data.favoriteMovies.map(f => [f.movieId, f]))],
        [FAVORITE_EPISODES.key, Object.fromEntries(data.favoriteEpisodeIds.map(id => [id, true]))],
        [CURRENTLY_WATCHING.key, data.currentlyWatching],
      ];
      await AsyncStorage.multiSet(next.map(([k, v]) => [k, JSON.stringify(v)]));
      for (const [k, v] of next) memory.set(k, v);
    });
  },

  /** Test hook: forget the in-memory cache so the next read hits AsyncStorage. */
  __resetMemoryCache: () => memory.clear(),
};
