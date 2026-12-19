import AsyncStorage from '@react-native-async-storage/async-storage';

// Mock the ErrorNotifier so it doesn't pollute tests
jest.mock('../../contexts/ErrorNotifier', () => ({
  notifyErrorGlobal: jest.fn(),
}));

import { StorageProvider, STORAGE_KEYS, SCHEMA_VERSION } from '../StorageProvider';
import { WatchedEpisode, WatchedMovie, QueuedItem, SearchResult } from '../../types';

const store = (AsyncStorage as any).__store as Map<string, string>;

beforeEach(async () => {
  store.clear();
  StorageProvider.__resetMemoryCache();
  jest.clearAllMocks();
});

// ── Helper factories ──

const makeEpisode = (overrides: Partial<WatchedEpisode> = {}): WatchedEpisode => ({
  logId: 'ep-log-1',
  episodeId: 1001,
  seriesId: 42,
  seriesName: 'Test Show',
  episodeName: 'Pilot',
  seasonNumber: 1,
  episodeNumber: 1,
  rating: 4,
  watchedDate: '2025-01-15T12:00:00.000Z',
  ...overrides,
});

const makeMovie = (overrides: Partial<WatchedMovie> = {}): WatchedMovie => ({
  logId: 'movie-log-1',
  movieId: 500,
  title: 'Test Movie',
  posterPath: '/poster.jpg',
  backdropPath: '/bg.jpg',
  rating: 4,
  watchedDate: '2025-02-20T12:00:00.000Z',
  runtime: 120,
  releaseDate: '2024-06-15',
  genres: ['Action'],
  overview: 'A great movie',
  ...overrides,
});

const makeQueuedItem = (overrides: Partial<QueuedItem> = {}): QueuedItem => ({
  itemId: 42,
  name: 'Queued Show',
  posterPath: '/poster.jpg',
  addedDate: '2025-01-10T12:00:00.000Z',
  itemType: 'tv',
  ...overrides,
});

// ── Tests ──

describe('StorageProvider', () => {
  // --- Episodes ---
  describe('Episodes', () => {
    it('saves an episode log and retrieves it', async () => {
      await StorageProvider.saveEpisodeLog(makeEpisode());

      const logs = await StorageProvider.getEpisodeLogs(1001);
      expect(logs).toHaveLength(1);
      expect(logs[0].episodeId).toBe(1001);
    });

    it('saving the same logId again updates in place', async () => {
      const ep = makeEpisode({ rating: 3 });
      await StorageProvider.saveEpisodeLog(ep);
      await StorageProvider.saveEpisodeLog({ ...ep, rating: 5 });

      const logs = await StorageProvider.getEpisodeLogs(1001);
      expect(logs).toHaveLength(1);
      expect(logs[0].rating).toBe(5);
    });

    it('keeps separate logs for a rewatch of the same episode', async () => {
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'a' }));
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'b', rewatch: true, watchedDate: '2025-06-01T12:00:00.000Z' }));

      const logs = await StorageProvider.getEpisodeLogs(1001);
      expect(logs.map(l => l.logId)).toEqual(['b', 'a']); // newest first
    });

    it('deletes one log without touching the other logs of that episode', async () => {
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'a' }));
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'b', rewatch: true }));
      await StorageProvider.deleteEpisodeLog('b');

      const logs = await StorageProvider.getEpisodeLogs(1001);
      expect(logs.map(l => l.logId)).toEqual(['a']);
    });

    it('isShowFullyWatched counts distinct episodes, not rewatch logs', async () => {
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'a', episodeId: 1 }));
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'b', episodeId: 1, rewatch: true }));
      expect(await StorageProvider.isShowFullyWatched(42, { 1: 2 })).toBe(false);

      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'c', episodeId: 2 }));
      expect(await StorageProvider.isShowFullyWatched(42, { 1: 2 })).toBe(true);
    });

    it('persists to AsyncStorage keyed by logId', async () => {
      await StorageProvider.saveEpisodeLog(makeEpisode({ logId: 'xyz' }));
      const raw = JSON.parse(store.get(STORAGE_KEYS.WATCHED)!);
      expect(Object.keys(raw)).toEqual(['xyz']);
    });
  });

  // --- Movies ---
  describe('Movies', () => {
    it('saves and retrieves a movie log', async () => {
      await StorageProvider.saveMovieLog(makeMovie());

      const all = await StorageProvider.getWatchedMovies();
      expect(all).toHaveLength(1);
      expect(all[0].title).toBe('Test Movie');
    });

    it('deletes a movie log by logId', async () => {
      await StorageProvider.saveMovieLog(makeMovie());
      await StorageProvider.deleteMovieLog('movie-log-1');

      expect(await StorageProvider.getWatchedMovies()).toHaveLength(0);
    });

    it('updates a log (including its date) without duplicating it', async () => {
      const movie = makeMovie();
      await StorageProvider.saveMovieLog(movie);
      await StorageProvider.saveMovieLog({ ...movie, rating: 5, watchedDate: '2025-03-01T12:00:00.000Z' });

      const all = await StorageProvider.getWatchedMovies();
      expect(all).toHaveLength(1);
      expect(all[0].rating).toBe(5);
      expect(all[0].watchedDate).toBe('2025-03-01T12:00:00.000Z');
    });

    it('normalizes legacy 1-10 ratings to 0-5 when reading', async () => {
      store.set(STORAGE_KEYS.WATCHED_MOVIES, JSON.stringify({ x: makeMovie({ rating: 8 }) }));
      const all = await StorageProvider.getWatchedMovies();
      expect(all[0].rating).toBe(4);
    });

    it('drops malformed rows instead of crashing', async () => {
      store.set(STORAGE_KEYS.WATCHED_MOVIES, JSON.stringify({ ok: makeMovie(), bad: { title: 'no id' }, worse: null }));
      const all = await StorageProvider.getWatchedMovies();
      expect(all).toHaveLength(1);
    });
  });

  // --- Migration ---
  describe('Migration v1 -> v2', () => {
    it('re-keys legacy episodes (by episodeId) and movies (by id_date) to logIds', async () => {
      const { logId: _e, ...legacyEp } = makeEpisode();
      const { logId: _m, ...legacyMovie } = makeMovie();
      store.set(STORAGE_KEYS.WATCHED, JSON.stringify({ 1001: legacyEp }));
      store.set(STORAGE_KEYS.WATCHED_MOVIES, JSON.stringify({ [`500_${legacyMovie.watchedDate}`]: legacyMovie }));

      await StorageProvider.migrate();

      expect(store.get(STORAGE_KEYS.SCHEMA_VERSION)).toBe(String(SCHEMA_VERSION));
      const eps = JSON.parse(store.get(STORAGE_KEYS.WATCHED)!);
      const movies = JSON.parse(store.get(STORAGE_KEYS.WATCHED_MOVIES)!);
      const epLog = Object.values(eps)[0] as WatchedEpisode;
      const movieLog = Object.values(movies)[0] as WatchedMovie;
      expect(Object.keys(eps)).toEqual([epLog.logId]);
      expect(Object.keys(movies)).toEqual([movieLog.logId]);
      expect(epLog.rewatch).toBe(false);
    });

    it('is idempotent (running twice yields identical data)', async () => {
      const { logId: _e, ...legacyEp } = makeEpisode();
      store.set(STORAGE_KEYS.WATCHED, JSON.stringify({ 1001: legacyEp }));
      await StorageProvider.migrate();
      const first = store.get(STORAGE_KEYS.WATCHED);

      store.set(STORAGE_KEYS.SCHEMA_VERSION, '1');
      StorageProvider.__resetMemoryCache();
      await StorageProvider.migrate();
      expect(store.get(STORAGE_KEYS.WATCHED)).toBe(first);
    });
  });

  // --- Resilience ---
  describe('Resilience', () => {
    it('quarantines corrupt JSON instead of overwriting it', async () => {
      store.set(STORAGE_KEYS.WATCHED_MOVIES, '{not json');
      expect(await StorageProvider.getWatchedMovies()).toEqual([]);

      const quarantined = [...store.keys()].find(k => k.startsWith(`${STORAGE_KEYS.WATCHED_MOVIES}__corrupt_`));
      expect(quarantined).toBeDefined();
      expect(store.get(quarantined!)).toBe('{not json');
    });

    it('propagates write failures and keeps the previous value', async () => {
      await StorageProvider.saveMovieLog(makeMovie({ logId: 'a' }));
      (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));

      await expect(StorageProvider.saveMovieLog(makeMovie({ logId: 'b' }))).rejects.toThrow('disk full');
      expect((await StorageProvider.getWatchedMovies()).map(m => m.logId)).toEqual(['a']);
    });

    it('serializes concurrent writes so none are lost', async () => {
      await Promise.all(
        Array.from({ length: 20 }, (_, i) => StorageProvider.saveMovieLog(makeMovie({ logId: `l${i}` }))),
      );
      StorageProvider.__resetMemoryCache();
      expect(await StorageProvider.getWatchedMovies()).toHaveLength(20);
    });
  });

  // --- Backup ---
  describe('Export / replace', () => {
    it('round-trips user data through exportUserData and replaceUserData', async () => {
      await StorageProvider.saveMovieLog(makeMovie());
      await StorageProvider.saveEpisodeLog(makeEpisode());
      await StorageProvider.addToWatchlist(makeQueuedItem());
      const backup = await StorageProvider.exportUserData();

      store.clear();
      StorageProvider.__resetMemoryCache();
      await StorageProvider.replaceUserData(backup.data);
      StorageProvider.__resetMemoryCache();

      expect(await StorageProvider.getWatchedMovies()).toHaveLength(1);
      expect(await StorageProvider.getAllWatchedEpisodes()).toHaveLength(1);
      expect(await StorageProvider.getWatchlist()).toHaveLength(1);
    });
  });

  // --- Watchlist ---
  describe('Watchlist', () => {
    it('adds and retrieves watchlist items', async () => {
      await StorageProvider.addToWatchlist(makeQueuedItem());

      const list = await StorageProvider.getWatchlist();
      expect(list).toHaveLength(1);
      expect(list[0].name).toBe('Queued Show');
    });

    it('removes from watchlist', async () => {
      await StorageProvider.addToWatchlist(makeQueuedItem());
      await StorageProvider.removeFromWatchlist(42, 'tv');

      const list = await StorageProvider.getWatchlist();
      expect(list).toHaveLength(0);
    });

    it('separates tv and movie items with the same itemId', async () => {
      await StorageProvider.addToWatchlist(makeQueuedItem({ itemType: 'tv', itemId: 1 }));
      await StorageProvider.addToWatchlist(makeQueuedItem({ itemType: 'movie', itemId: 1, name: 'Movie 1' }));

      const list = await StorageProvider.getWatchlist();
      expect(list).toHaveLength(2);
    });

    // Every key/field format shipped so far. Each must load, delete, and STAY deleted.
    const legacy = { name: 'Old Movie', posterPath: null, addedDate: '2026-03-01T00:00:00.000Z' };
    it.each([
      ['Feb 2026: bare id key, seriesId field', '603', { ...legacy, seriesId: 603, itemType: 'movie' }],
      ['Mar 2026: type_id key, seriesId field', 'movie_603', { ...legacy, seriesId: 603, itemType: 'movie' }],
      ['Apr 2026: type_id key, itemId field', 'movie_603', { ...legacy, itemId: 603, itemType: 'movie' }],
      ['Apr 2026: "undefined" key', 'undefined', { ...legacy, itemId: 603, itemType: 'movie' }],
      ['current: id_type key', '603_movie', { ...legacy, itemId: 603, itemType: 'movie' }],
    ])('deletes a legacy item for good (%s)', async (_label, key, stored) => {
      const keep = { ...legacy, seriesId: 7, name: 'Keep me', itemType: 'tv' };
      store.set(STORAGE_KEYS.WATCHLIST, JSON.stringify({ [key]: stored, 7: keep }));

      const before = await StorageProvider.getWatchlist();
      expect(before).toContainEqual(expect.objectContaining({ itemId: 603, itemType: 'movie', name: 'Old Movie' }));
      await StorageProvider.removeFromWatchlist(603, 'movie');

      StorageProvider.__resetMemoryCache(); // app restart
      await StorageProvider.migrate();
      const after = await StorageProvider.getWatchlist();
      expect(after.map(i => i.name)).toEqual(['Keep me']);
    });

    it('collapses the same title stored under several legacy keys into one item', async () => {
      store.set(STORAGE_KEYS.WATCHLIST, JSON.stringify({
        603: { ...legacy, seriesId: 603, itemType: 'movie' },
        movie_603: { ...legacy, itemId: 603, itemType: 'movie' },
        '603_movie': { ...legacy, itemId: 603, itemType: 'movie', addedDate: '2026-11-01T00:00:00.000Z' },
      }));
      const list = await StorageProvider.getWatchlist();
      expect(list).toHaveLength(1);
      expect(list[0].addedDate).toBe('2026-11-01T00:00:00.000Z');
    });

    it('migration rewrites legacy keys on disk for users already on schema 2', async () => {
      store.set(STORAGE_KEYS.SCHEMA_VERSION, '2');
      store.set(STORAGE_KEYS.WATCHLIST, JSON.stringify({ 603: { ...legacy, seriesId: 603, itemType: 'movie' } }));
      await StorageProvider.migrate();
      expect(Object.keys(JSON.parse(store.get(STORAGE_KEYS.WATCHLIST)!))).toEqual(['603_movie']);
    });

    it('a slow read never overwrites a newer write in the cache', async () => {
      store.set(STORAGE_KEYS.WATCHLIST, JSON.stringify({ '42_tv': makeQueuedItem() }));
      const old = store.get(STORAGE_KEYS.WATCHLIST)!;
      let release!: () => void;
      (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(() => new Promise(res => { release = () => res(old); }));

      const slowRead = StorageProvider.getWatchlist();
      await StorageProvider.removeFromWatchlist(42, 'tv');
      release();

      expect(await slowRead).toEqual([]);
      expect(await StorageProvider.getWatchlist()).toEqual([]);
    });
  });

  // --- Favorites ---
  describe('Favorites (Episodes)', () => {
    it('toggles episode favorite on', async () => {
      await StorageProvider.toggleFavoriteEpisode(1001, true);
      expect(await StorageProvider.isEpisodeFavorite(1001)).toBe(true);
    });

    it('toggles episode favorite off', async () => {
      await StorageProvider.toggleFavoriteEpisode(1001, true);
      await StorageProvider.toggleFavoriteEpisode(1001, false);
      expect(await StorageProvider.isEpisodeFavorite(1001)).toBe(false);
    });

    it('getAllFavorites returns favorite episode IDs', async () => {
      await StorageProvider.toggleFavoriteEpisode(1, true);
      await StorageProvider.toggleFavoriteEpisode(2, true);

      const faves = await StorageProvider.getAllFavorites();
      expect(faves).toContain(1);
      expect(faves).toContain(2);
    });
  });

  describe('Favorites (Movies)', () => {
    it('toggles movie favorite on', async () => {
      await StorageProvider.toggleFavoriteMovie(500, true, {
        movieId: 500, title: 'Test', posterPath: null, addedDate: '2025-01-01',
      });
      expect(await StorageProvider.isMovieFavorite(500)).toBe(true);
    });

    it('toggles movie favorite off', async () => {
      await StorageProvider.toggleFavoriteMovie(500, true, {
        movieId: 500, title: 'Test', posterPath: null, addedDate: '2025-01-01',
      });
      await StorageProvider.toggleFavoriteMovie(500, false);
      expect(await StorageProvider.isMovieFavorite(500)).toBe(false);
    });
  });

  // --- Currently Watching ---
  describe('Currently Watching', () => {
    it('adds and retrieves currently watching', async () => {
      await StorageProvider.addToCurrentlyWatching({
        seriesId: 42, name: 'Show', posterPath: null, lastUpdated: '',
      });

      const list = await StorageProvider.getCurrentlyWatching();
      expect(list).toHaveLength(1);
      expect(list[0].seriesId).toBe(42);
    });

    it('removes from currently watching', async () => {
      await StorageProvider.addToCurrentlyWatching({
        seriesId: 42, name: 'Show', posterPath: null, lastUpdated: '',
      });
      await StorageProvider.removeFromCurrentlyWatching(42);

      const list = await StorageProvider.getCurrentlyWatching();
      expect(list).toHaveLength(0);
    });

    it('re-adding a show moves it to the front', async () => {
      await StorageProvider.addToCurrentlyWatching({
        seriesId: 1, name: 'A', posterPath: null, lastUpdated: '',
      });
      await StorageProvider.addToCurrentlyWatching({
        seriesId: 2, name: 'B', posterPath: null, lastUpdated: '',
      });
      // Re-add show 1
      await StorageProvider.addToCurrentlyWatching({
        seriesId: 1, name: 'A', posterPath: null, lastUpdated: '',
      });

      const list = await StorageProvider.getCurrentlyWatching();
      expect(list[0].seriesId).toBe(1);
    });
  });

  // --- Search History ---
  describe('Search History', () => {
    const makeSearchResult = (id: number, mediaType: 'tv' | 'movie' = 'tv'): SearchResult => ({
      id,
      name: `Result ${id}`,
      poster_path: null,
      backdrop_path: null,
      overview: '',
      vote_average: 7,
      media_type: mediaType,
    });

    it('adds and retrieves search history', async () => {
      await StorageProvider.addSearchHistoryItem(makeSearchResult(1));
      const history = await StorageProvider.getSearchHistory();
      expect(history).toHaveLength(1);
    });

    it('deduplicates by id+media_type', async () => {
      await StorageProvider.addSearchHistoryItem(makeSearchResult(1));
      await StorageProvider.addSearchHistoryItem(makeSearchResult(1));

      const history = await StorageProvider.getSearchHistory();
      expect(history).toHaveLength(1);
    });

    it('clears search history', async () => {
      await StorageProvider.addSearchHistoryItem(makeSearchResult(1));
      await StorageProvider.clearSearchHistory();

      const history = await StorageProvider.getSearchHistory();
      expect(history).toHaveLength(0);
    });

    it('removes specific search history item', async () => {
      await StorageProvider.addSearchHistoryItem(makeSearchResult(1, 'tv'));
      await StorageProvider.addSearchHistoryItem(makeSearchResult(2, 'movie'));
      await StorageProvider.removeSearchHistoryItem(1, 'tv');

      const history = await StorageProvider.getSearchHistory();
      expect(history).toHaveLength(1);
      expect(history[0].id).toBe(2);
    });
  });

  // --- Onboarding ---
  describe('Onboarding', () => {
    it('defaults to not completed', async () => {
      expect(await StorageProvider.hasCompletedOnboarding()).toBe(false);
    });

    it('completeOnboarding marks it as done', async () => {
      await StorageProvider.completeOnboarding();
      expect(await StorageProvider.hasCompletedOnboarding()).toBe(true);
    });
  });
});

describe('bulk episode logs', () => {
  it('adds and removes many logs without touching the others', async () => {
    await StorageProvider.saveEpisodeLog(makeEpisode());
    await StorageProvider.saveEpisodeLogs([
      makeEpisode({ logId: 'b', episodeId: 1002 }),
      makeEpisode({ logId: 'c', episodeId: 1003 }),
    ]);
    StorageProvider.__resetMemoryCache();
    expect(await StorageProvider.getAllWatchedEpisodes()).toHaveLength(3);
    await StorageProvider.deleteEpisodeLogs(['b', 'c', 'missing']);
    StorageProvider.__resetMemoryCache();
    expect((await StorageProvider.getAllWatchedEpisodes()).map(e => e.logId)).toEqual(['ep-log-1']);
  });
});

describe('preferences', () => {
  it('merge changes and survive a restart', async () => {
    await StorageProvider.savePreferences({ watchlistSort: 'title' });
    await StorageProvider.savePreferences({ logSort: 'rating' });
    StorageProvider.__resetMemoryCache();
    expect(await StorageProvider.getPreferences()).toEqual({ watchlistSort: 'title', logSort: 'rating' });
  });

  it('fall back to defaults for values this version does not know', async () => {
    store.set(STORAGE_KEYS.PREFERENCES, JSON.stringify({ watchlistSort: 'by-mood', logSort: 'title' }));
    expect(await StorageProvider.getPreferences()).toEqual({ watchlistSort: 'newest', logSort: 'title' });
  });
});
