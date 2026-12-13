/**
 * Backup export / import — pure, synchronous helpers (no I/O, fully testable).
 *
 * A backup is a JSON `BackupFile`. Import never trusts the file: every entry
 * is validated with the same sanitizers storage uses, unknown fields are
 * ignored, and a summary is shown before anything is written.
 */
import { BackupFile, CurrentlyWatchingItem, FavoriteMovie, QueuedItem } from '../types';
import { SCHEMA_VERSION } from './StorageProvider';
import { entriesFromStored, indexByLogId, sanitizeEpisode, sanitizeMovie, sortByDateDesc } from './logEntries';

export type BackupData = BackupFile['data'];

export interface BackupSummary {
  movieLogs: number;
  episodeLogs: number;
  rewatches: number;
  watchlist: number;
  favorites: number;
  skipped: number;
  exportedAt: string | null;
}

export type ParseResult =
  | { ok: true; data: BackupData; summary: BackupSummary }
  | { ok: false; error: string };

const isObj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const validQueued = (v: any): v is QueuedItem =>
  isObj(v) && typeof v.itemId === 'number' && (v.itemType === 'tv' || v.itemType === 'movie') && typeof v.name === 'string';
const validFavorite = (v: any): v is FavoriteMovie =>
  isObj(v) && typeof v.movieId === 'number' && typeof v.title === 'string';
const validWatching = (v: any): v is CurrentlyWatchingItem =>
  isObj(v) && typeof v.seriesId === 'number' && typeof v.name === 'string';

/** Compact JSON (no indentation keeps share-sheet payloads small). */
export const serializeBackup = (backup: BackupFile): string => JSON.stringify(backup);

export const backupFileName = (date = new Date()) =>
  `sidetrack-backup-${date.toISOString().slice(0, 10)}.json`;

export const summarize = (data: BackupData, skipped = 0, exportedAt: string | null = null): BackupSummary => ({
  movieLogs: data.watchedMovies.length,
  episodeLogs: data.watchedEpisodes.length,
  rewatches: data.watchedMovies.filter(m => m.rewatch).length + data.watchedEpisodes.filter(e => e.rewatch).length,
  watchlist: data.watchlist.length,
  favorites: data.favoriteMovies.length + data.favoriteEpisodeIds.length,
  skipped,
  exportedAt,
});

/** Parse + validate pasted/loaded text. Never throws. */
export const parseBackup = (text: string): ParseResult => {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: 'Paste the contents of a Sidetrack backup first.' };

  let raw: unknown;
  try {
    raw = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: "That isn't valid JSON. Make sure you copied the whole backup." };
  }
  if (!isObj(raw) || raw.app !== 'sidetrack' || !isObj(raw.data)) {
    return { ok: false, error: "This doesn't look like a Sidetrack backup." };
  }
  if (typeof raw.schemaVersion === 'number' && raw.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: 'This backup was made by a newer version of Sidetrack. Update the app and try again.' };
  }

  const d = raw.data;
  const rawMovies = arr(d.watchedMovies);
  const rawEpisodes = arr(d.watchedEpisodes);
  const rawWatchlist = arr(d.watchlist);
  const rawFavMovies = arr(d.favoriteMovies);
  const rawFavEpisodes = arr(d.favoriteEpisodeIds);
  const rawWatching = arr(d.currentlyWatching);

  const data: BackupData = {
    watchedMovies: entriesFromStored(rawMovies, sanitizeMovie),
    watchedEpisodes: entriesFromStored(rawEpisodes, sanitizeEpisode),
    watchlist: rawWatchlist.filter(validQueued),
    favoriteMovies: rawFavMovies.filter(validFavorite),
    favoriteEpisodeIds: rawFavEpisodes.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)),
    currentlyWatching: rawWatching.filter(validWatching),
  };
  const kept = data.watchedMovies.length + data.watchedEpisodes.length + data.watchlist.length
    + data.favoriteMovies.length + data.favoriteEpisodeIds.length + data.currentlyWatching.length;
  const total = rawMovies.length + rawEpisodes.length + rawWatchlist.length
    + rawFavMovies.length + rawFavEpisodes.length + rawWatching.length;

  if (total > 0 && kept === 0) {
    return { ok: false, error: 'None of the entries in this backup could be read.' };
  }
  return {
    ok: true,
    data,
    summary: summarize(data, total - kept, typeof raw.exportedAt === 'string' ? raw.exportedAt : null),
  };
};

/**
 * Merge an imported backup into current data. Logs are matched by logId, so
 * importing the same backup twice never duplicates (or invents) rewatches.
 */
export const mergeBackupData = (current: BackupData, incoming: BackupData): BackupData => {
  const byKey = <T>(items: T[], key: (t: T) => string) => {
    const map = new Map<string, T>();
    for (const it of items) map.set(key(it), it);
    return map;
  };
  const watchlist = byKey([...incoming.watchlist, ...current.watchlist], i => `${i.itemId}_${i.itemType}`);
  const favMovies = byKey([...incoming.favoriteMovies, ...current.favoriteMovies], f => String(f.movieId));
  const watching = byKey(
    [...current.currentlyWatching, ...incoming.currentlyWatching]
      .sort((a, b) => Date.parse(a.lastUpdated || '') - Date.parse(b.lastUpdated || '')),
    w => String(w.seriesId),
  );
  return {
    // Current wins on logId collisions so local edits are never overwritten.
    watchedMovies: sortByDateDesc(Object.values({ ...indexByLogId(incoming.watchedMovies), ...indexByLogId(current.watchedMovies) })),
    watchedEpisodes: sortByDateDesc(Object.values({ ...indexByLogId(incoming.watchedEpisodes), ...indexByLogId(current.watchedEpisodes) })),
    watchlist: [...watchlist.values()],
    favoriteMovies: [...favMovies.values()],
    favoriteEpisodeIds: [...new Set([...current.favoriteEpisodeIds, ...incoming.favoriteEpisodeIds])],
    currentlyWatching: [...watching.values()].sort((a, b) => Date.parse(b.lastUpdated || '') - Date.parse(a.lastUpdated || '')),
  };
};
