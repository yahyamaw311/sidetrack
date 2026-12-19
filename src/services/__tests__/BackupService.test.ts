jest.mock('../../contexts/ErrorNotifier', () => ({
  notifyErrorGlobal: jest.fn(),
}));

import { parseBackup, mergeBackupData, serializeBackup, BackupData } from '../BackupService';
import { WatchedMovie, WatchedEpisode, BackupFile } from '../../types';

const movie = (logId: string, movieId: number, rewatch = false, watchedDate = '2025-01-01T00:00:00.000Z'): WatchedMovie => ({
  logId, movieId, title: `Movie ${movieId}`, posterPath: null, backdropPath: null, rating: 4,
  watchedDate, runtime: 100, releaseDate: '2020-01-01', genres: [], overview: '', rewatch,
});

const episode = (logId: string, episodeId: number, rewatch = false): WatchedEpisode => ({
  logId, episodeId, seriesId: 9, seasonNumber: 1, episodeNumber: episodeId, rating: null,
  watchedDate: '2025-02-01T00:00:00.000Z', rewatch,
});

const empty: BackupData = {
  watchedMovies: [], watchedEpisodes: [], watchlist: [], favoriteMovies: [], favoriteEpisodeIds: [], currentlyWatching: [],
};

const file = (data: Partial<BackupData>, extra: Partial<BackupFile> = {}): string => serializeBackup({
  app: 'sidetrack', schemaVersion: 2, exportedAt: '2026-01-01T00:00:00.000Z', data: { ...empty, ...data }, ...extra,
});

describe('parseBackup', () => {
  it('rejects empty input, invalid JSON and foreign files with readable errors', () => {
    expect(parseBackup('   ')).toMatchObject({ ok: false });
    expect(parseBackup('{oops')).toMatchObject({ ok: false, error: expect.stringContaining('valid JSON') });
    expect(parseBackup('{"hello":1}')).toMatchObject({ ok: false, error: expect.stringContaining("doesn't look like") });
  });

  it('rejects backups from a newer schema', () => {
    expect(parseBackup(file({}, { schemaVersion: 99 }))).toMatchObject({ ok: false, error: expect.stringContaining('newer version') });
  });

  it('keeps valid entries, skips broken ones, and preserves rewatch flags', () => {
    const text = file({ watchedMovies: [movie('a', 1), movie('b', 1, true), { nope: true } as any], watchedEpisodes: [episode('e', 5)] });
    const result = parseBackup(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.summary).toMatchObject({ movieLogs: 2, episodeLogs: 1, rewatches: 1, skipped: 1 });
    expect(result.data.watchedMovies.find(m => m.logId === 'b')?.rewatch).toBe(true);
  });

  it('gives legacy entries without logId a deterministic id', () => {
    const { logId: _l, ...legacy } = movie('x', 7);
    const result = parseBackup(file({ watchedMovies: [legacy as any] }));
    expect(result.ok && result.data.watchedMovies[0].logId).toMatch(/^legacy-m7-/);
  });

  it('reads watchlist items exported with the old seriesId field', () => {
    const old = { seriesId: 603, name: 'Old Movie', posterPath: null, addedDate: '2026-03-01T00:00:00.000Z', itemType: 'movie' };
    const result = parseBackup(file({ watchlist: [old as any] }));
    expect(result.ok && result.data.watchlist).toEqual([expect.objectContaining({ itemId: 603, itemType: 'movie' })]);
  });
});

describe('mergeBackupData', () => {
  it('unions logs by logId so re-importing never duplicates or invents rewatches', () => {
    const current: BackupData = { ...empty, watchedMovies: [movie('a', 1)] };
    const incoming: BackupData = { ...empty, watchedMovies: [movie('a', 1), movie('b', 1, true, '2025-06-01T00:00:00.000Z')] };
    const once = mergeBackupData(current, incoming);
    const twice = mergeBackupData(once, incoming);
    expect(twice.watchedMovies.map(m => m.logId)).toEqual(['b', 'a']);
    expect(twice.watchedMovies.filter(m => m.rewatch)).toHaveLength(1);
  });

  it('keeps the local version of a log when both sides have the same logId', () => {
    const current: BackupData = { ...empty, watchedMovies: [{ ...movie('a', 1), rating: 5 }] };
    const incoming: BackupData = { ...empty, watchedMovies: [{ ...movie('a', 1), rating: 1 }] };
    expect(mergeBackupData(current, incoming).watchedMovies[0].rating).toBe(5);
  });

  it('dedupes watchlist and favorites', () => {
    const item = { itemId: 1, name: 'X', posterPath: null, addedDate: '2025-01-01', itemType: 'tv' as const };
    const merged = mergeBackupData(
      { ...empty, watchlist: [item], favoriteEpisodeIds: [1, 2] },
      { ...empty, watchlist: [item], favoriteEpisodeIds: [2, 3] },
    );
    expect(merged.watchlist).toHaveLength(1);
    expect(merged.favoriteEpisodeIds.sort()).toEqual([1, 2, 3]);
  });
});
