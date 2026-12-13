/**
 * Pure domain helpers for diary (log) entries.
 *
 * Everything here is synchronous and side-effect free so it can be shared by
 * the storage layer, the store, stats, backup import and the tests.
 *
 * Rewatch rule (the core invariant of the diary):
 *   A title (movie or episode) has at most ONE log entry, unless the user
 *   explicitly logs a rewatch. Every rewatch is its own entry, carries
 *   `rewatch: true`, and counts again in totals and stats.
 */
import { WatchedEpisode, WatchedMovie, LogFormData } from '../types';

let counter = 0;

/** Unique id for a log entry. Time-ordered prefix + random suffix + counter. */
export const createLogId = (): string => {
  counter = (counter + 1) % 1_000_000;
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${counter.toString(36)}`;
};

/** Deterministic id for legacy entries so re-running a migration is idempotent. */
export const legacyLogId = (kind: 'm' | 'e', id: number, watchedDate: string) =>
  `legacy-${kind}${id}-${watchedDate}`;

/** "Drama, drama ,  Slow burn" -> ['drama', 'slow burn'] (or undefined when empty). */
export const parseTags = (raw: string): string[] | undefined => {
  const tags = Array.from(
    new Set(raw.split(',').map(t => t.trim().toLowerCase()).filter(Boolean)),
  );
  return tags.length > 0 ? tags : undefined;
};

/** Milliseconds since epoch for an ISO date, 0 when invalid (keeps sorts stable). */
export const toTime = (iso: string | undefined): number => {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
};

export const sortByDateDesc = <T extends { watchedDate: string }>(items: T[]): T[] =>
  [...items].sort((a, b) => toTime(b.watchedDate) - toTime(a.watchedDate));

/** Clamp a date to "now" so nothing is ever logged in the future. */
export const clampToNow = (d: Date): Date => {
  const now = new Date();
  return d > now ? now : d;
};

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const normalizeRating = (r: unknown): number | null => {
  if (!isFiniteNumber(r)) return null;
  // Legacy entries stored 1–10; the app uses 0–5 stars in 0.5 steps.
  const stars = r > 5 ? r / 2 : r;
  return Math.max(0, Math.min(5, Math.round(stars * 2) / 2));
};

const isValidDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/**
 * Validate + normalise a movie entry read from storage or a backup file.
 * Returns null for anything unusable so one corrupt row can't crash the app.
 */
export const sanitizeMovie = (raw: any): WatchedMovie | null => {
  if (!raw || typeof raw !== 'object') return null;
  if (!isFiniteNumber(raw.movieId) || !isValidDate(raw.watchedDate)) return null;
  return {
    ...raw,
    logId: typeof raw.logId === 'string' && raw.logId ? raw.logId : legacyLogId('m', raw.movieId, raw.watchedDate),
    title: typeof raw.title === 'string' ? raw.title : 'Untitled',
    posterPath: raw.posterPath ?? null,
    backdropPath: raw.backdropPath ?? null,
    rating: normalizeRating(raw.rating),
    runtime: isFiniteNumber(raw.runtime) ? raw.runtime : 0,
    releaseDate: typeof raw.releaseDate === 'string' ? raw.releaseDate : '',
    genres: Array.isArray(raw.genres) ? raw.genres.filter((g: unknown) => typeof g === 'string') : [],
    overview: typeof raw.overview === 'string' ? raw.overview : '',
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: unknown) => typeof t === 'string') : undefined,
    rewatch: raw.rewatch === true,
  };
};

export const sanitizeEpisode = (raw: any): WatchedEpisode | null => {
  if (!raw || typeof raw !== 'object') return null;
  if (!isFiniteNumber(raw.episodeId) || !isFiniteNumber(raw.seriesId) || !isValidDate(raw.watchedDate)) return null;
  return {
    ...raw,
    logId: typeof raw.logId === 'string' && raw.logId ? raw.logId : legacyLogId('e', raw.episodeId, raw.watchedDate),
    seasonNumber: isFiniteNumber(raw.seasonNumber) ? raw.seasonNumber : 0,
    episodeNumber: isFiniteNumber(raw.episodeNumber) ? raw.episodeNumber : 0,
    rating: normalizeRating(raw.rating),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: unknown) => typeof t === 'string') : undefined,
    genres: Array.isArray(raw.genres) ? raw.genres.filter((g: unknown) => typeof g === 'string') : undefined,
    rewatch: raw.rewatch === true,
  };
};

/**
 * Turn any historic storage shape (array, or object keyed by episodeId /
 * `${movieId}_${date}` / logId) into a list of sanitized entries.
 */
export const entriesFromStored = <T>(stored: unknown, sanitize: (raw: any) => T | null): T[] => {
  const values = Array.isArray(stored)
    ? stored
    : stored && typeof stored === 'object'
      ? Object.values(stored as Record<string, unknown>)
      : [];
  const out: T[] = [];
  for (const v of values) {
    const clean = sanitize(v);
    if (clean) out.push(clean);
  }
  return out;
};

/** Index entries by logId (later duplicates win). */
export const indexByLogId = <T extends { logId: string }>(entries: T[]): Record<string, T> => {
  const map: Record<string, T> = {};
  for (const e of entries) map[e.logId] = e;
  return map;
};

/** Latest log for a title, or null. `entries` may be in any order. */
export const latestLog = <T extends { watchedDate: string }>(entries: T[]): T | null => {
  let best: T | null = null;
  for (const e of entries) {
    if (!best || toTime(e.watchedDate) > toTime(best.watchedDate)) best = e;
  }
  return best;
};

/**
 * True when `entry` is a later watch of its title (not the chronologically
 * first log). Later watches only exist because the user logged a rewatch, so
 * their rewatch flag is locked on in the editor.
 */
export const isLaterWatch = <T extends { logId: string; watchedDate: string }>(entry: T, logsOfTitle: T[]): boolean =>
  logsOfTitle.some(other =>
    other.logId !== entry.logId &&
    (toTime(other.watchedDate) < toTime(entry.watchedDate) ||
      (toTime(other.watchedDate) === toTime(entry.watchedDate) && other.logId < entry.logId)));

/** Build the user-editable form state from an existing entry. */
export const formFromEntry = (e: WatchedMovie | WatchedEpisode): Partial<LogFormData> & { tags: string } => ({
  rating: e.rating,
  liked: !!e.liked,
  review: e.review ?? '',
  tags: e.tags?.join(', ') ?? '',
  rewatch: !!e.rewatch,
  noSpoilers: !!e.noSpoilers,
  watchedDate: new Date(e.watchedDate),
});

/** Apply form data on top of an entry (keeps identity fields like logId). */
export const applyForm = <T extends WatchedMovie | WatchedEpisode>(base: T, form: LogFormData): T => ({
  ...base,
  rating: form.rating,
  liked: form.liked,
  review: form.review.trim() || undefined,
  tags: parseTags(form.tags),
  rewatch: form.rewatch,
  noSpoilers: form.noSpoilers,
  watchedDate: clampToNow(form.watchedDate).toISOString(),
});

/** Count how many times each key appears (e.g. watch count per movieId). */
export const countBy = <T>(items: T[], key: (item: T) => number): Map<number, number> => {
  const map = new Map<number, number>();
  for (const it of items) {
    const k = key(it);
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return map;
};
