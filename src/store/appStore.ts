import { create } from 'zustand';
import Constants from 'expo-constants';
import { DEFAULT_PREFERENCES, StorageProvider } from '../services/StorageProvider';
import { DetailCache } from '../services/DetailCache';
import { notifyErrorGlobal } from '../contexts/ErrorNotifier';
import { createLogId, isLaterWatch, latestLog, sortByDateDesc, toTime } from '../services/logEntries';
import { mergeBackupData } from '../services/BackupService';
import {
  Preferences,
  WatchedMovie,
  WatchedEpisode,
  QueuedItem,
  FavoriteMovie,
  CurrentlyWatchingItem,
  BackupFile,
} from '../types';

/**
 * Inserts an item into an array sorted newest-first, using binary search.
 */
function binaryDateInsert<T extends { watchedDate: string }>(array: T[], item: T): T[] {
  const itemTime = toTime(item.watchedDate);
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (toTime(array[mid].watchedDate) > itemTime) low = mid + 1;
    else high = mid;
  }
  const next = array.slice();
  next.splice(low, 0, item);
  return next;
}

/** Replace (or insert) an entry by logId, keeping newest-first order. */
function upsertByLogId<T extends { logId: string; watchedDate: string }>(array: T[], item: T): T[] {
  return binaryDateInsert(array.filter(e => e.logId !== item.logId), item);
}

/** Entry as handed to log actions: logId is assigned by the store when missing. */
export type NewMovieLog = Omit<WatchedMovie, 'logId'> & { logId?: string };
export type NewEpisodeLog = Omit<WatchedEpisode, 'logId'> & { logId?: string };

/**
 * What a log action did:
 *  - `added`   first log for this title
 *  - `rewatch` an additional, explicitly-flagged rewatch log
 *  - `updated` the title was already logged and the entry was NOT a rewatch,
 *              so the latest existing log was updated instead of duplicated
 */
export type LogOutcome<T> = { entry: T; kind: 'added' | 'rewatch' | 'updated' };

interface AppState {
  // ── Data slices ──────────────────────────────────────────────
  /** Every movie log, newest first (a rewatched movie appears once per log). */
  watchedMovies: WatchedMovie[];
  /** Every episode log, newest first (a rewatched episode appears once per log). */
  watchedEpisodes: WatchedEpisode[];
  watchlist: QueuedItem[];
  favoriteMovieIds: Set<number>;
  favoriteEpisodeIds: Set<number>;
  currentlyWatching: CurrentlyWatchingItem[];

  // ── Lifecycle ───────────────────────────────────────────────
  hydrated: boolean;
  /** Set when boot failed (storage unreadable); the app shows a retry screen. */
  bootError: string | null;
  /** Migrate storage, load everything, and schedule background maintenance. */
  boot: () => Promise<void>;
  hydrate: () => Promise<void>;
  consentGiven: boolean | null;
  setConsentGiven: (given: boolean) => Promise<void>;
  tmdbApiKey: string | null;
  /** Save the user's own key; null goes back to the built-in one. Resolves false if it couldn't be saved. */
  setTmdbApiKey: (key: string | null) => Promise<boolean>;

  // ── Movie diary ─────────────────────────────────────────────
  logMovie: (entry: NewMovieLog) => Promise<LogOutcome<WatchedMovie> | null>;
  updateMovieLog: (entry: WatchedMovie) => Promise<boolean>;
  removeMovieLog: (logId: string) => Promise<WatchedMovie | null>;
  /** Put a previously removed log back exactly as it was (used by Undo). */
  restoreMovieLog: (entry: WatchedMovie) => Promise<boolean>;

  // ── Episode diary ───────────────────────────────────────────
  logEpisode: (entry: NewEpisodeLog) => Promise<LogOutcome<WatchedEpisode> | null>;
  updateEpisodeLog: (entry: WatchedEpisode) => Promise<boolean>;
  removeEpisodeLog: (logId: string) => Promise<WatchedEpisode | null>;
  restoreEpisodeLog: (entry: WatchedEpisode) => Promise<boolean>;
  /**
   * Log many episodes at once. Already watched ones are left alone (never a
   * rewatch). Resolves with the logs that were added, or null if saving failed.
   */
  logEpisodes: (entries: NewEpisodeLog[]) => Promise<WatchedEpisode[] | null>;
  removeEpisodeLogs: (logIds: string[]) => Promise<boolean>;

  // ── Favorites ───────────────────────────────────────────────
  toggleFavoriteMovie: (movieId: number, isFavorite: boolean, movieInfo?: FavoriteMovie) => Promise<void>;
  toggleFavoriteEpisode: (episodeId: number, isFavorite: boolean) => Promise<void>;

  // ── Watchlist ───────────────────────────────────────────────
  /** Add (or put back, keeping its original date) an item. Resolves false if it couldn't be saved. */
  addToWatchlist: (item: QueuedItem) => Promise<boolean>;
  /** Remove an item. Resolves with it (for Undo), or null if nothing was removed. */
  removeFromWatchlist: (itemId: number, itemType: 'tv' | 'movie') => Promise<QueuedItem | null>;

  // ── Currently Watching ──────────────────────────────────────
  addToCurrentlyWatching: (item: CurrentlyWatchingItem) => Promise<void>;
  /** Resolves with the removed show (for Undo), or null if nothing was removed. */
  removeFromCurrentlyWatching: (seriesId: number) => Promise<CurrentlyWatchingItem | null>;

  // ── Preferences ─────────────────────────────────────────────
  preferences: Preferences;
  setPreferences: (changes: Partial<Preferences>) => Promise<void>;

  // ── Data management ─────────────────────────────────────────
  /** Replace all user data with an already-validated snapshot. */
  replaceAllData: (data: BackupFile['data']) => Promise<boolean>;
  /**
   * Import a validated backup. 'merge' keeps everything you have and adds what
   * is new (matched by logId, so rewatches are never duplicated); 'replace'
   * swaps your data for the backup's.
   */
  importBackup: (data: BackupFile['data'], mode: 'merge' | 'replace') => Promise<boolean>;
  clearAllData: () => Promise<boolean>;

  // ── Network Status ──────────────────────────────────────────
  isOffline: boolean;
  setIsOffline: (isOffline: boolean) => void;
}

/** Key bundled at build time, if any. A key the user saved always wins. */
export const builtInTmdbKey = (Constants.expoConfig?.extra?.tmdbApiKey || process.env.EXPO_PUBLIC_TMDB_API_KEY || null) as string | null;

export const useAppStore = create<AppState>()((set, get) => {
  /** Re-sync slices from storage (the source of truth) after a failed write. */
  const resync = {
    movies: async () => set({ watchedMovies: await StorageProvider.getWatchedMovies() }),
    episodes: async () => set({ watchedEpisodes: await StorageProvider.getAllWatchedEpisodes() }),
    watchlist: async () => set({ watchlist: await StorageProvider.getWatchlist() }),
    favMovies: async () => set({ favoriteMovieIds: new Set((await StorageProvider.getAllFavoriteMovies()).map(m => m.movieId)) }),
    favEpisodes: async () => set({ favoriteEpisodeIds: new Set(await StorageProvider.getAllFavorites()) }),
    currentlyWatching: async () => set({ currentlyWatching: await StorageProvider.getCurrentlyWatching() }),
  };

  /**
   * Run an optimistic update: apply `optimistic` now, persist, and on failure
   * re-sync the affected slice and show a toast. Returns whether it persisted.
   */
  const commit = async (
    optimistic: () => void,
    persist: () => Promise<void>,
    rollback: () => Promise<void>,
    failureMessage: string,
  ): Promise<boolean> => {
    optimistic();
    try {
      await persist();
      return true;
    } catch (e) {
      console.warn('[appStore] persist failed:', e);
      try { await rollback(); } catch { /* storage fully unavailable; keep UI state */ }
      notifyErrorGlobal(failureMessage, 'storage');
      return false;
    }
  };

  /** A later watch of a title is always a rewatch: keep its flag on when edited. */
  const keepRewatchInvariant = <T extends { logId: string; watchedDate: string; rewatch?: boolean }>(entry: T, logsOfTitle: T[]): T => {
    if (entry.rewatch) return entry;
    const others = logsOfTitle.map(l => (l.logId === entry.logId ? entry : l));
    return isLaterWatch(entry, others) ? { ...entry, rewatch: true } : entry;
  };

  /** Write a movie log exactly as given (used by update + undo-restore). */
  const putMovieLog = (entry: WatchedMovie, failure: string) => commit(
    () => set(s => ({ watchedMovies: upsertByLogId(s.watchedMovies, entry) })),
    () => StorageProvider.saveMovieLog(entry),
    resync.movies,
    failure,
  );

  const putEpisodeLog = (entry: WatchedEpisode, failure: string) => commit(
    () => set(s => ({ watchedEpisodes: upsertByLogId(s.watchedEpisodes, entry) })),
    () => StorageProvider.saveEpisodeLog(entry),
    resync.episodes,
    failure,
  );

  /** Decide how a new log lands, per the rewatch rule. */
  const resolveLog = <T extends { logId: string; watchedDate: string; rewatch?: boolean }>(
    existing: T[],
    incoming: Omit<T, 'logId'> & { logId?: string },
  ): LogOutcome<T> => {
    const latest = latestLog(existing);
    if (latest && !incoming.rewatch) {
      // Already logged and not flagged as rewatch: update, never duplicate.
      return { entry: { ...(incoming as T), logId: latest.logId }, kind: 'updated' };
    }
    return {
      entry: { ...(incoming as T), logId: incoming.logId || createLogId() },
      kind: latest ? 'rewatch' : 'added',
    };
  };

  return {
    // ── Initial state ───────────────────────────────────────────
    watchedMovies: [],
    watchedEpisodes: [],
    watchlist: [],
    favoriteMovieIds: new Set<number>(),
    favoriteEpisodeIds: new Set<number>(),
    currentlyWatching: [],
    hydrated: false,
    bootError: null,
    consentGiven: null,
    tmdbApiKey: builtInTmdbKey,
    preferences: DEFAULT_PREFERENCES,
    isOffline: false,

    setIsOffline: (isOffline) => {
      if (get().isOffline !== isOffline) set({ isOffline });
    },

    boot: async () => {
      set({ bootError: null });
      try {
        await StorageProvider.migrate();
        await get().hydrate();
        // Cache pruning is maintenance: never block first paint on it.
        setTimeout(() => { DetailCache.pruneStaleEntries(); }, 3000);
      } catch (e) {
        console.error('[appStore] boot failed', e);
        set({ bootError: e instanceof Error ? e.message : String(e) });
      }
    },

    // ── Hydrate from storage ────────────────────────────────────
    hydrate: async () => {
      // Let in-flight writes land first, or a refresh right after a delete
      // would read the old data and bring the deleted item back.
      await StorageProvider.whenIdle();
      const [movies, episodes, watchlist, favMovies, favEpisodeIds, cw, consentGiven, apiKey, preferences] = await Promise.all([
        StorageProvider.getWatchedMovies(),
        StorageProvider.getAllWatchedEpisodes(),
        StorageProvider.getWatchlist(),
        StorageProvider.getAllFavoriteMovies(),
        StorageProvider.getAllFavorites(),
        StorageProvider.getCurrentlyWatching(),
        StorageProvider.hasGivenConsent(),
        StorageProvider.getTmdbApiKey(),
        StorageProvider.getPreferences(),
      ]);
      set({
        watchedMovies: movies,
        watchedEpisodes: episodes,
        watchlist,
        favoriteMovieIds: new Set(favMovies.map(m => m.movieId)),
        favoriteEpisodeIds: new Set(favEpisodeIds),
        currentlyWatching: cw,
        hydrated: true,
        bootError: null,
        consentGiven,
        tmdbApiKey: apiKey || builtInTmdbKey,
        preferences,
      });
    },

    setConsentGiven: async (given) => {
      set({ consentGiven: given });
      try {
        await StorageProvider.setConsentGiven(given);
      } catch (e) {
        // Still valid for this session; the question comes back next launch.
        console.warn('[appStore] could not save consent', e);
      }
    },

    setTmdbApiKey: async (key) => {
      try {
        await StorageProvider.setTmdbApiKey(key);
      } catch (e) {
        console.warn('[appStore] could not save API key', e);
        return false;
      }
      set({ tmdbApiKey: key || builtInTmdbKey });
      return true;
    },

    // ── Movie diary ─────────────────────────────────────────────
    logMovie: async (incoming) => {
      const outcome = resolveLog(get().watchedMovies.filter(m => m.movieId === incoming.movieId), incoming);
      const ok = await commit(
        () => set(s => ({ watchedMovies: upsertByLogId(s.watchedMovies, outcome.entry) })),
        () => StorageProvider.saveMovieLog(outcome.entry),
        resync.movies,
        "Couldn't save movie — change reverted",
      );
      return ok ? outcome : null;
    },

    updateMovieLog: (entry) => putMovieLog(
      keepRewatchInvariant(entry, get().watchedMovies.filter(m => m.movieId === entry.movieId)),
      "Couldn't update movie — change reverted",
    ),

    removeMovieLog: async (logId) => {
      const removed = get().watchedMovies.find(m => m.logId === logId) ?? null;
      if (!removed) return null;
      const ok = await commit(
        () => set(s => ({ watchedMovies: s.watchedMovies.filter(m => m.logId !== logId) })),
        () => StorageProvider.deleteMovieLog(logId),
        resync.movies,
        "Couldn't remove movie — change reverted",
      );
      return ok ? removed : null;
    },

    restoreMovieLog: (entry) => putMovieLog(entry, "Couldn't restore movie log"),

    // ── Episode diary ───────────────────────────────────────────
    logEpisode: async (incoming) => {
      const outcome = resolveLog(get().watchedEpisodes.filter(e => e.episodeId === incoming.episodeId), incoming);
      const ok = await commit(
        () => set(s => ({ watchedEpisodes: upsertByLogId(s.watchedEpisodes, outcome.entry) })),
        () => StorageProvider.saveEpisodeLog(outcome.entry),
        resync.episodes,
        "Couldn't save episode — change reverted",
      );
      return ok ? outcome : null;
    },

    updateEpisodeLog: (entry) => putEpisodeLog(
      keepRewatchInvariant(entry, get().watchedEpisodes.filter(e => e.episodeId === entry.episodeId)),
      "Couldn't update episode — change reverted",
    ),

    removeEpisodeLog: async (logId) => {
      const removed = get().watchedEpisodes.find(e => e.logId === logId) ?? null;
      if (!removed) return null;
      const ok = await commit(
        () => set(s => ({ watchedEpisodes: s.watchedEpisodes.filter(e => e.logId !== logId) })),
        () => StorageProvider.deleteEpisodeLog(logId),
        resync.episodes,
        "Couldn't remove episode — change reverted",
      );
      return ok ? removed : null;
    },

    restoreEpisodeLog: (entry) => putEpisodeLog(entry, "Couldn't restore episode log"),

    logEpisodes: async (entries) => {
      const watched = new Set(get().watchedEpisodes.map(e => e.episodeId));
      const added = entries
        .filter(e => !watched.has(e.episodeId))
        .map(e => ({ ...e, logId: createLogId() } as WatchedEpisode));
      if (added.length === 0) return [];
      const ok = await commit(
        () => set(s => ({ watchedEpisodes: sortByDateDesc([...s.watchedEpisodes, ...added]) })),
        () => StorageProvider.saveEpisodeLogs(added),
        resync.episodes,
        "Couldn't save episodes — change reverted",
      );
      return ok ? added : null;
    },

    removeEpisodeLogs: (logIds) => {
      const ids = new Set(logIds);
      return commit(
        () => set(s => ({ watchedEpisodes: s.watchedEpisodes.filter(e => !ids.has(e.logId)) })),
        () => StorageProvider.deleteEpisodeLogs(logIds),
        resync.episodes,
        "Couldn't remove episodes — change reverted",
      );
    },

    // ── Favorites ───────────────────────────────────────────────
    toggleFavoriteMovie: async (movieId, isFavorite, movieInfo) => {
      await commit(
        () => set(s => {
          const next = new Set(s.favoriteMovieIds);
          if (isFavorite) next.add(movieId); else next.delete(movieId);
          return { favoriteMovieIds: next };
        }),
        () => StorageProvider.toggleFavoriteMovie(movieId, isFavorite, movieInfo),
        resync.favMovies,
        "Couldn't update favorite — change reverted",
      );
    },

    toggleFavoriteEpisode: async (episodeId, isFavorite) => {
      await commit(
        () => set(s => {
          const next = new Set(s.favoriteEpisodeIds);
          if (isFavorite) next.add(episodeId); else next.delete(episodeId);
          return { favoriteEpisodeIds: next };
        }),
        () => StorageProvider.toggleFavoriteEpisode(episodeId, isFavorite),
        resync.favEpisodes,
        "Couldn't update favorite — change reverted",
      );
    },

    // ── Watchlist ───────────────────────────────────────────────
    addToWatchlist: (item) => commit(
      () => set(s => ({
        watchlist: [item, ...s.watchlist.filter(w => !(w.itemId === item.itemId && w.itemType === item.itemType))]
          .sort((a, b) => toTime(b.addedDate) - toTime(a.addedDate)),
      })),
      () => StorageProvider.addToWatchlist(item),
      resync.watchlist,
      "Couldn't update watchlist — change reverted",
    ),

    removeFromWatchlist: async (itemId, itemType) => {
      const removed = get().watchlist.find(w => w.itemId === itemId && w.itemType === itemType) ?? null;
      if (!removed) return null;
      const ok = await commit(
        () => set(s => ({ watchlist: s.watchlist.filter(w => !(w.itemId === itemId && w.itemType === itemType)) })),
        () => StorageProvider.removeFromWatchlist(itemId, itemType),
        resync.watchlist,
        "Couldn't update watchlist — change reverted",
      );
      return ok ? removed : null;
    },

    // ── Currently Watching ──────────────────────────────────────
    addToCurrentlyWatching: async (item) => {
      await commit(
        () => set(s => ({
          currentlyWatching: [
            { ...item, lastUpdated: new Date().toISOString() },
            ...s.currentlyWatching.filter(i => i.seriesId !== item.seriesId),
          ],
        })),
        () => StorageProvider.addToCurrentlyWatching(item),
        resync.currentlyWatching,
        "Couldn't update currently watching — change reverted",
      );
    },

    removeFromCurrentlyWatching: async (seriesId) => {
      const removed = get().currentlyWatching.find(i => i.seriesId === seriesId) ?? null;
      if (!removed) return null;
      const ok = await commit(
        () => set(s => ({ currentlyWatching: s.currentlyWatching.filter(i => i.seriesId !== seriesId) })),
        () => StorageProvider.removeFromCurrentlyWatching(seriesId),
        resync.currentlyWatching,
        "Couldn't update currently watching — change reverted",
      );
      return ok ? removed : null;
    },

    // ── Preferences ─────────────────────────────────────────────
    setPreferences: async (changes) => {
      set(s => ({ preferences: { ...s.preferences, ...changes } }));
      try {
        await StorageProvider.savePreferences(changes);
      } catch (e) {
        // Still applies until the app closes: not worth interrupting anyone for.
        console.warn('[appStore] could not save preferences', e);
      }
    },

    // ── Data management ─────────────────────────────────────────
    replaceAllData: async (data) => {
      try {
        await StorageProvider.replaceUserData(data);
        await get().hydrate();
        return true;
      } catch (e) {
        console.warn('[appStore] replaceAllData failed', e);
        notifyErrorGlobal("Couldn't import data — please try again", 'storage');
        return false;
      }
    },

    importBackup: async (incoming, mode) => {
      try {
        const data = mode === 'merge'
          ? mergeBackupData((await StorageProvider.exportUserData()).data, incoming)
          : incoming;
        return await get().replaceAllData(data);
      } catch (e) {
        console.warn('[appStore] importBackup failed', e);
        notifyErrorGlobal("Couldn't import data — please try again", 'storage');
        return false;
      }
    },

    clearAllData: async () => {
      try {
        await StorageProvider.clearAllData();
        await get().hydrate();
        return true;
      } catch (e) {
        console.warn('[appStore] clearAllData failed', e);
        notifyErrorGlobal("Couldn't clear data", 'storage');
        return false;
      }
    },
  };
});
