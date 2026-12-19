/**
 * How far along a show the user is, worked out from the diary. Pure functions,
 * so they can't drift from the logs the way a stored counter would.
 */
import { SeasonSummary, WatchedEpisode } from '../types';

export interface EpisodeRef {
  season: number;
  episode: number;
}

type SeasonSize = Pick<SeasonSummary, 'season_number' | 'episode_count'>;
type EpisodeLog = Pick<WatchedEpisode, 'episodeId' | 'seasonNumber' | 'episodeNumber'>;

const isAfter = (a: EpisodeRef, b: EpisodeRef) =>
  a.season > b.season || (a.season === b.season && a.episode > b.episode);

/** Season number -> distinct episodes watched. Rewatches don't count twice. */
export const watchedPerSeason = (logs: EpisodeLog[]): Map<number, number> => {
  const counts = new Map<number, number>();
  const seen = new Set<number>();
  for (const log of logs) {
    if (seen.has(log.episodeId)) continue;
    seen.add(log.episodeId);
    counts.set(log.seasonNumber, (counts.get(log.seasonNumber) ?? 0) + 1);
  }
  return counts;
};

/**
 * The episode to watch next: the first unwatched one after the furthest episode
 * logged (people start tracking mid-show), else the first gap before it.
 * Null when everything that has aired is watched. Specials are ignored.
 */
export const nextEpisode = (
  seasons: SeasonSize[],
  logs: EpisodeLog[],
  lastAired?: EpisodeRef | null,
): EpisodeRef | null => {
  const watched = new Set(logs.map(l => `${l.seasonNumber}x${l.episodeNumber}`));
  let furthest: EpisodeRef | null = null;
  for (const log of logs) {
    const ref = { season: log.seasonNumber, episode: log.episodeNumber };
    if (ref.season > 0 && (!furthest || isAfter(ref, furthest))) furthest = ref;
  }

  let firstGap: EpisodeRef | null = null;
  const ordered = seasons.filter(s => s.season_number > 0).sort((a, b) => a.season_number - b.season_number);
  for (const { season_number: season, episode_count } of ordered) {
    for (let episode = 1; episode <= episode_count; episode++) {
      const ref = { season, episode };
      if (lastAired && isAfter(ref, lastAired)) return firstGap;
      if (watched.has(`${season}x${episode}`)) continue;
      if (!furthest || isAfter(ref, furthest)) return ref;
      firstGap ??= ref;
    }
  }
  return firstGap;
};
