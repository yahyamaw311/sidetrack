/** Rules for logging a whole season at once. Pure functions. */
import { Episode } from '../types';

/** Noon on a TMDB calendar day ("2011-04-17") in local time, or null when unknown. */
const airNoon = (airDate: string | null | undefined): Date | null => {
  const [y, m, d] = (airDate || '').split('-').map(Number);
  return y && m && d ? new Date(y, m - 1, d, 12) : null;
};

/** Episodes that are out and have no log yet, in order. */
export const unwatchedAired = (
  episodes: Episode[],
  isWatched: (episodeId: number) => boolean,
  now: Date = new Date(),
): Episode[] => {
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return episodes.filter(ep => {
    const aired = airNoon(ep.air_date);
    return !!aired && aired < endOfToday && !isWatched(ep.id);
  });
};

/**
 * When a batch-logged episode counts as watched: now, or the day it aired.
 * `fromLast` (0 = last episode) spaces the dates a second apart, so the diary
 * lists them in the order they were watched.
 */
export const seasonLogDate = (
  airDate: string | null | undefined,
  when: 'now' | 'aired',
  now: Date,
  fromLast: number,
): string => {
  const aired = when === 'aired' ? airNoon(airDate) : null;
  const base = aired && aired < now ? aired : now;
  return new Date(base.getTime() - fromLast * 1000).toISOString();
};
