import { nextEpisode, watchedPerSeason } from '../progress';

const seasons = [
  { season_number: 0, episode_count: 5 },
  { season_number: 1, episode_count: 3 },
  { season_number: 2, episode_count: 2 },
];
const log = (seasonNumber: number, episodeNumber: number) => ({
  episodeId: seasonNumber * 100 + episodeNumber, seasonNumber, episodeNumber,
});

describe('watchedPerSeason', () => {
  it('counts distinct episodes, not rewatches', () => {
    const counts = watchedPerSeason([log(1, 1), log(1, 1), log(1, 2), log(2, 1)]);
    expect([...counts]).toEqual([[1, 2], [2, 1]]);
  });
});

describe('nextEpisode', () => {
  it('starts a new show at S1E1, ignoring specials', () => {
    expect(nextEpisode(seasons, [])).toEqual({ season: 1, episode: 1 });
  });
  it('moves on across seasons', () => {
    expect(nextEpisode(seasons, [log(1, 1)])).toEqual({ season: 1, episode: 2 });
    expect(nextEpisode(seasons, [log(1, 1), log(1, 2), log(1, 3)])).toEqual({ season: 2, episode: 1 });
  });
  it('continues after the furthest episode when tracking started mid-show', () => {
    expect(nextEpisode(seasons, [log(2, 1)])).toEqual({ season: 2, episode: 2 });
  });
  it('goes back to the first gap once the end is reached', () => {
    expect(nextEpisode(seasons, [log(1, 1), log(2, 1), log(2, 2)])).toEqual({ season: 1, episode: 2 });
  });
  it('is null when everything is watched', () => {
    expect(nextEpisode(seasons, [log(1, 1), log(1, 2), log(1, 3), log(2, 1), log(2, 2)])).toBeNull();
  });
  it('never suggests an episode that has not aired', () => {
    const lastAired = { season: 1, episode: 2 };
    expect(nextEpisode(seasons, [log(1, 1)], lastAired)).toEqual({ season: 1, episode: 2 });
    expect(nextEpisode(seasons, [log(1, 1), log(1, 2)], lastAired)).toBeNull();
  });
  it('ignores logs of specials', () => {
    expect(nextEpisode(seasons, [log(0, 3)])).toEqual({ season: 1, episode: 1 });
  });
});
