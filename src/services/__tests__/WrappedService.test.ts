import {
  allTimePersona, availableWrappedYears, buildWrapped, defaultWrappedYear, formatNumber, wrappedShareText,
} from '../WrappedService';
import { WatchedEpisode, WatchedMovie } from '../../types';

let seq = 0;
const movie = (over: Partial<WatchedMovie> = {}): WatchedMovie => ({
  logId: `m${++seq}`,
  movieId: 1,
  title: 'Arrival',
  posterPath: '/arrival.jpg',
  backdropPath: null,
  rating: null,
  watchedDate: new Date(2026, 2, 4, 20).toISOString(),
  runtime: 116,
  releaseDate: '2016-11-11',
  genres: ['Science Fiction', 'Drama'],
  overview: '',
  ...over,
});

const episode = (over: Partial<WatchedEpisode> = {}): WatchedEpisode => ({
  logId: `e${++seq}`,
  episodeId: 100,
  seriesId: 10,
  seriesName: 'Severance',
  seasonNumber: 1,
  episodeNumber: 1,
  rating: null,
  watchedDate: new Date(2026, 2, 5, 21).toISOString(),
  runtime: 50,
  genres: ['Sci-Fi & Fantasy', 'Drama'],
  ...over,
});

const NOW = new Date(2026, 11, 13);

describe('buildWrapped', () => {
  it('handles an empty year without NaN or crashes', () => {
    const d = buildWrapped(2026, [], [], NOW);
    expect(d.totalLogs).toBe(0);
    expect(d.hours).toBe(0);
    expect(d.days).toBe(0);
    expect(d.ratings).toBeNull();
    expect(d.topMovie).toBeNull();
    expect(d.topShow).toBeNull();
    expect(d.streak).toBeNull();
    expect(d.busiestMonth).toBeNull();
    expect(d.weekendShare).toBe(0);
    expect(d.persona.id).toBe('fresh');
    expect(wrappedShareText(d)).toContain('0 hours');
  });

  it('only counts logs from the requested year', () => {
    const d = buildWrapped(2026, [movie(), movie({ watchedDate: new Date(2025, 5, 1).toISOString() })], [], NOW);
    expect(d.movieLogs).toBe(1);
    expect(d.isPartialYear).toBe(true);
    expect(buildWrapped(2025, [movie()], [], NOW).isPartialYear).toBe(false);
  });

  it('counts every log in time but only flagged logs as rewatches', () => {
    const d = buildWrapped(2026, [
      movie({ rating: 4 }),
      movie({ rating: 5, rewatch: true, watchedDate: new Date(2026, 5, 1).toISOString() }),
      movie({ movieId: 2, title: 'Heat', runtime: 0 }),
    ], [], NOW);
    expect(d.movieLogs).toBe(3);
    expect(d.uniqueMovies).toBe(2);
    expect(d.minutes).toBe(232);
    expect(d.missingRuntimeLogs).toBe(1);
    expect(d.rewatches).toBe(1);
    expect(d.mostRewatched).toEqual(expect.objectContaining({ title: 'Arrival', times: 1, kind: 'movie' }));
    expect(d.topMovie).toEqual(expect.objectContaining({ movieId: 1, rating: 5, times: 2 }));
  });

  it('merges TMDB movie and TV genre names', () => {
    const d = buildWrapped(2026, [movie()], [episode()], NOW);
    expect(d.genres[0]).toEqual({ name: 'Drama', count: 2, share: 1 });
    expect(d.genres.map(g => g.name)).toContain('Sci-Fi');
    expect(d.distinctGenres).toBe(2);
  });

  it('finds the longest run of consecutive days and the biggest day', () => {
    const on = (day: number, hour = 20) => new Date(2026, 0, day, hour).toISOString();
    const d = buildWrapped(2026, [], [
      episode({ watchedDate: on(1) }), episode({ watchedDate: on(2) }), episode({ watchedDate: on(2, 23) }),
      episode({ watchedDate: on(3) }), episode({ watchedDate: on(10) }),
    ], NOW);
    expect(d.streak).toEqual({ days: 3, start: '2026-01-01', end: '2026-01-03' });
    expect(d.biggestDay).toEqual({ date: '2026-01-02', count: 2 });
    expect(d.busiestMonth).toEqual({ index: 0, count: 5 });
    expect(d.topShow).toEqual(expect.objectContaining({ name: 'Severance', episodes: 5, uniqueEpisodes: 1 }));
  });

  it('computes rating buckets and a generosity label', () => {
    const d = buildWrapped(2026, [movie({ rating: 0.5 }), movie({ rating: 3.5 }), movie({ rating: 5 })], [], NOW);
    expect(d.ratings).toEqual(expect.objectContaining({ count: 3, average: 3, buckets: [1, 0, 0, 1, 1], generosity: 60, label: 'Balanced' }));
  });

  it('ignores corrupt dates and missing fields', () => {
    const d = buildWrapped(2026, [
      movie({ watchedDate: 'not a date' }),
      movie({ genres: undefined as unknown as string[], releaseDate: '', runtime: undefined as unknown as number }),
    ], [], NOW);
    expect(d.movieLogs).toBe(1);
    expect(d.genres).toEqual([]);
    expect(d.favoriteDecade).toBeNull();
    expect(d.minutes).toBe(0);
  });

  it('picks a binge persona for episode-heavy years', () => {
    const eps = Array.from({ length: 9 }, (_, i) => episode({ episodeId: i, watchedDate: new Date(2026, 3, i + 1).toISOString() }));
    expect(buildWrapped(2026, [movie()], eps, NOW).persona.id).toBe('binge');
  });

  it('picks a genre persona when one genre dominates', () => {
    const ms = Array.from({ length: 4 }, (_, i) => movie({ movieId: i, genres: ['Horror'] }));
    const d = buildWrapped(2026, ms, [], NOW);
    expect(d.persona.id).toBe('horror');
    expect(d.persona.reason).toContain('100%');
  });
});

describe('year helpers', () => {
  it('lists years with logs newest first and defaults sensibly', () => {
    const years = availableWrappedYears([movie(), movie({ watchedDate: new Date(2024, 1, 1).toISOString() })], [episode()]);
    expect(years).toEqual([2026, 2024]);
    expect(defaultWrappedYear(years, NOW)).toBe(2026);
    expect(defaultWrappedYear([2024], NOW)).toBe(2024);
    expect(defaultWrappedYear([], NOW)).toBe(2026);
  });

  it('formats thousands', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatNumber(12.6)).toBe('13');
  });
});

describe('allTimePersona', () => {
  it('uses the Wrapped rules across every year', () => {
    const ms = [
      movie({ movieId: 1, genres: ['Horror'], watchedDate: new Date(2024, 1, 1).toISOString() }),
      movie({ movieId: 2, genres: ['Horror'], watchedDate: new Date(2025, 1, 1).toISOString() }),
      movie({ movieId: 3, genres: ['Horror'], watchedDate: new Date(2026, 1, 1).toISOString() }),
    ];
    // No single year has 3 logs, but all time does.
    expect(buildWrapped(2026, ms, [], NOW).persona.id).toBe('fresh');
    expect(allTimePersona(ms, []).id).toBe('horror');
  });

  it('matches Wrapped when every log is in one year', () => {
    const eps = Array.from({ length: 9 }, (_, i) => episode({ episodeId: i, watchedDate: new Date(2026, 3, i + 1).toISOString() }));
    expect(allTimePersona([movie()], eps)).toEqual(buildWrapped(2026, [movie()], eps, NOW).persona);
  });

  it('is the fresh-start persona with no logs and ignores corrupt dates', () => {
    expect(allTimePersona([], []).id).toBe('fresh');
    expect(allTimePersona([movie({ watchedDate: 'garbage' })], []).reason).toBe('Nothing logged yet');
  });
});
