// ── Mock StorageProvider ──
// jest.mock is hoisted before imports
jest.mock('../../services/StorageProvider', () => ({
  DEFAULT_PREFERENCES: { watchlistSort: 'newest', logSort: 'date' },
  StorageProvider: {
    whenIdle: jest.fn().mockResolvedValue(undefined),
    getWatchedMovies: jest.fn().mockResolvedValue([]),
    getAllWatchedEpisodes: jest.fn().mockResolvedValue([]),
    getWatchlist: jest.fn().mockResolvedValue([]),
    getAllFavoriteMovies: jest.fn().mockResolvedValue([]),
    getAllFavorites: jest.fn().mockResolvedValue([]),
    getCurrentlyWatching: jest.fn().mockResolvedValue([]),
    hasGivenConsent: jest.fn().mockResolvedValue(true),
    getTmdbApiKey: jest.fn().mockResolvedValue(null),
    setTmdbApiKey: jest.fn().mockResolvedValue(undefined),
    saveMovieLog: jest.fn().mockResolvedValue(undefined),
    deleteMovieLog: jest.fn().mockResolvedValue(undefined),
    saveEpisodeLog: jest.fn().mockResolvedValue(undefined),
    deleteEpisodeLog: jest.fn().mockResolvedValue(undefined),
    toggleFavoriteMovie: jest.fn().mockResolvedValue(undefined),
    toggleFavoriteEpisode: jest.fn().mockResolvedValue(undefined),
    addToWatchlist: jest.fn().mockResolvedValue(undefined),
    removeFromWatchlist: jest.fn().mockResolvedValue(undefined),
    addToCurrentlyWatching: jest.fn().mockResolvedValue(undefined),
    removeFromCurrentlyWatching: jest.fn().mockResolvedValue(undefined),
    saveEpisodeLogs: jest.fn().mockResolvedValue(undefined),
    deleteEpisodeLogs: jest.fn().mockResolvedValue(undefined),
    getPreferences: jest.fn().mockResolvedValue({ watchlistSort: 'title', logSort: 'date' }),
    savePreferences: jest.fn().mockResolvedValue(undefined),
    exportUserData: jest.fn(),
    replaceUserData: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../contexts/ErrorNotifier', () => ({
  notifyErrorGlobal: jest.fn(),
}));

import { useAppStore } from '../appStore';
import { StorageProvider } from '../../services/StorageProvider';

// Cast to access mock methods
const mocked = StorageProvider as jest.Mocked<typeof StorageProvider>;

// ── Helpers ──
const resetStore = () => {
  useAppStore.setState({
    watchedMovies: [],
    watchedEpisodes: [],
    watchlist: [],
    favoriteMovieIds: new Set(),
    favoriteEpisodeIds: new Set(),
    currentlyWatching: [],
    hydrated: false,
  });
  jest.clearAllMocks();
};

const makeMovie = (id: number, date = '2026-01-01T00:00:00.000Z', logId = `m${id}-${date}`) => ({
  logId,
  movieId: id,
  title: `Movie ${id}`,
  posterPath: null,
  backdropPath: null,
  rating: 4,
  watchedDate: date,
  runtime: 120,
  releaseDate: '2026-01-01',
  genres: ['Action'],
  overview: 'A movie',
  liked: true,
  rewatch: false,
  noSpoilers: false,
});

const makeEpisode = (epId: number, seriesId: number, date = '2026-01-01T00:00:00.000Z', logId = `e${epId}-${date}`) => ({
  logId,
  episodeId: epId,
  seriesId,
  seriesName: `Show ${seriesId}`,
  episodeName: `Episode ${epId}`,
  stillPath: null,
  seasonNumber: 1,
  episodeNumber: epId,
  rating: 3,
  watchedDate: date,
  liked: false,
  rewatch: false,
  noSpoilers: false,
});

// ── Tests ──

describe('appStore', () => {
  beforeEach(resetStore);

  describe('hydrate', () => {
    it('loads all data from StorageProvider and sets hydrated = true', async () => {
      const movie = makeMovie(1);
      const episode = makeEpisode(101, 1);
      mocked.getWatchedMovies.mockResolvedValueOnce([movie] as any);
      mocked.getAllWatchedEpisodes.mockResolvedValueOnce([episode] as any);
      mocked.getWatchlist.mockResolvedValueOnce([]);
      mocked.getAllFavoriteMovies.mockResolvedValueOnce([{ movieId: 1 }] as any);
      mocked.getAllFavorites.mockResolvedValueOnce([101]);
      mocked.getCurrentlyWatching.mockResolvedValueOnce([]);

      await useAppStore.getState().hydrate();

      const state = useAppStore.getState();
      expect(state.hydrated).toBe(true);
      expect(state.watchedMovies).toEqual([movie]);
      expect(state.watchedEpisodes).toEqual([episode]);
      expect(state.favoriteMovieIds.has(1)).toBe(true);
      expect(state.favoriteEpisodeIds.has(101)).toBe(true);
    });
  });

  describe('logMovie (rewatch rule)', () => {
    it('adds the first log of a movie and assigns a logId', async () => {
      const { logId: _l, ...movie } = makeMovie(42);
      const outcome = await useAppStore.getState().logMovie(movie as any);

      expect(outcome?.kind).toBe('added');
      expect(outcome?.entry.logId).toBeTruthy();
      expect(useAppStore.getState().watchedMovies).toHaveLength(1);
      expect(mocked.saveMovieLog).toHaveBeenCalledWith(outcome!.entry);
    });

    it('does NOT duplicate an already-logged movie unless it is flagged as a rewatch', async () => {
      const first = makeMovie(42, '2026-01-01T00:00:00.000Z', 'first');
      useAppStore.setState({ watchedMovies: [first] as any });

      const { logId: _l, ...again } = makeMovie(42, '2026-02-01T00:00:00.000Z');
      const outcome = await useAppStore.getState().logMovie({ ...again, rating: 1 } as any);

      expect(outcome?.kind).toBe('updated');
      expect(outcome?.entry.logId).toBe('first');
      expect(useAppStore.getState().watchedMovies).toHaveLength(1);
      expect(useAppStore.getState().watchedMovies[0].rating).toBe(1);
    });

    it('adds a second log when the user explicitly marks it as a rewatch', async () => {
      const first = makeMovie(42, '2026-01-01T00:00:00.000Z', 'first');
      useAppStore.setState({ watchedMovies: [first] as any });

      const { logId: _l, ...again } = makeMovie(42, '2026-02-01T00:00:00.000Z');
      const outcome = await useAppStore.getState().logMovie({ ...again, rewatch: true } as any);

      expect(outcome?.kind).toBe('rewatch');
      expect(outcome?.entry.logId).not.toBe('first');
      const logs = useAppStore.getState().watchedMovies;
      expect(logs).toHaveLength(2);
      expect(logs[0].rewatch).toBe(true); // newest first
    });

    it('re-syncs from storage and returns null when persisting fails', async () => {
      mocked.saveMovieLog.mockRejectedValueOnce(new Error('disk full'));
      mocked.getWatchedMovies.mockResolvedValueOnce([]);

      const { logId: _l, ...movie } = makeMovie(99);
      const outcome = await useAppStore.getState().logMovie(movie as any);

      expect(outcome).toBeNull();
      expect(useAppStore.getState().watchedMovies).toEqual([]);
    });
  });

  describe('updateMovieLog', () => {
    it('keeps a later watch flagged as a rewatch even if the edit tries to clear it', async () => {
      const first = makeMovie(1, '2026-01-01T00:00:00.000Z', 'first');
      const second = { ...makeMovie(1, '2026-02-01T00:00:00.000Z', 'second'), rewatch: true };
      useAppStore.setState({ watchedMovies: [second, first] as any });

      await useAppStore.getState().updateMovieLog({ ...second, rewatch: false, rating: 2 } as any);

      const saved = useAppStore.getState().watchedMovies.find(m => m.logId === 'second')!;
      expect(saved.rewatch).toBe(true);
      expect(saved.rating).toBe(2);
    });

    it('lets the first log toggle its "seen it before" rewatch flag', async () => {
      const first = { ...makeMovie(1, '2026-01-01T00:00:00.000Z', 'first'), rewatch: true };
      useAppStore.setState({ watchedMovies: [first] as any });

      await useAppStore.getState().updateMovieLog({ ...first, rewatch: false } as any);
      expect(useAppStore.getState().watchedMovies[0].rewatch).toBe(false);
    });
  });

  describe('removeMovieLog / restoreMovieLog', () => {
    it('removes exactly one log and can restore it (undo)', async () => {
      const a = makeMovie(1, '2026-01-01T00:00:00.000Z', 'a');
      const b = { ...makeMovie(1, '2026-02-01T00:00:00.000Z', 'b'), rewatch: true };
      useAppStore.setState({ watchedMovies: [b, a] as any });

      const removed = await useAppStore.getState().removeMovieLog('b');
      expect(removed?.logId).toBe('b');
      expect(useAppStore.getState().watchedMovies.map(m => m.logId)).toEqual(['a']);
      expect(mocked.deleteMovieLog).toHaveBeenCalledWith('b');

      await useAppStore.getState().restoreMovieLog(removed!);
      expect(useAppStore.getState().watchedMovies.map(m => m.logId)).toEqual(['b', 'a']);
    });
  });

  describe('logEpisode (rewatch rule)', () => {
    it('adds a new episode log', async () => {
      const { logId: _l, ...ep } = makeEpisode(201, 10);
      const outcome = await useAppStore.getState().logEpisode(ep as any);

      expect(outcome?.kind).toBe('added');
      expect(useAppStore.getState().watchedEpisodes).toHaveLength(1);
      expect(mocked.saveEpisodeLog).toHaveBeenCalled();
    });

    it('updates the existing log in place when not a rewatch', async () => {
      const ep = makeEpisode(201, 10, '2026-01-01T00:00:00.000Z', 'x');
      useAppStore.setState({ watchedEpisodes: [ep] as any });

      const { logId: _l, ...again } = { ...ep, rating: 5 };
      const outcome = await useAppStore.getState().logEpisode(again as any);

      expect(outcome?.kind).toBe('updated');
      expect(useAppStore.getState().watchedEpisodes).toHaveLength(1);
      expect(useAppStore.getState().watchedEpisodes[0].rating).toBe(5);
    });

    it('counts an explicit rewatch as a second log', async () => {
      const ep = makeEpisode(201, 10, '2026-01-01T00:00:00.000Z', 'x');
      useAppStore.setState({ watchedEpisodes: [ep] as any });

      const { logId: _l, ...again } = { ...ep, rewatch: true, watchedDate: '2026-03-01T00:00:00.000Z' };
      const outcome = await useAppStore.getState().logEpisode(again as any);

      expect(outcome?.kind).toBe('rewatch');
      expect(useAppStore.getState().watchedEpisodes).toHaveLength(2);
    });
  });

  describe('removeEpisodeLog', () => {
    it('removes one episode log by logId', async () => {
      const ep = makeEpisode(301, 20, '2026-01-01T00:00:00.000Z', 'only');
      useAppStore.setState({ watchedEpisodes: [ep] as any });

      await useAppStore.getState().removeEpisodeLog('only');

      expect(useAppStore.getState().watchedEpisodes).toHaveLength(0);
      expect(mocked.deleteEpisodeLog).toHaveBeenCalledWith('only');
    });
  });

  describe('toggleFavoriteMovie', () => {
    it('adds movieId to favoriteMovieIds', async () => {
      await useAppStore.getState().toggleFavoriteMovie(42, true, { movieId: 42, title: 'T', posterPath: null, addedDate: '' });

      expect(useAppStore.getState().favoriteMovieIds.has(42)).toBe(true);
      expect(mocked.toggleFavoriteMovie).toHaveBeenCalled();
    });

    it('removes movieId from favoriteMovieIds', async () => {
      useAppStore.setState({ favoriteMovieIds: new Set([42]) });

      await useAppStore.getState().toggleFavoriteMovie(42, false);

      expect(useAppStore.getState().favoriteMovieIds.has(42)).toBe(false);
    });
  });

  describe('toggleFavoriteEpisode', () => {
    it('adds/removes episodeId', async () => {
      await useAppStore.getState().toggleFavoriteEpisode(101, true);
      expect(useAppStore.getState().favoriteEpisodeIds.has(101)).toBe(true);

      await useAppStore.getState().toggleFavoriteEpisode(101, false);
      expect(useAppStore.getState().favoriteEpisodeIds.has(101)).toBe(false);
    });
  });

  describe('watchlist', () => {
    it('addToWatchlist adds item', async () => {
      const item = { itemId: 1, name: 'Show', posterPath: null, addedDate: '2026-01-01', itemType: 'tv' as const };
      await useAppStore.getState().addToWatchlist(item);

      expect(useAppStore.getState().watchlist).toHaveLength(1);
      expect(mocked.addToWatchlist).toHaveBeenCalledWith(item);
    });

    it('removeFromWatchlist removes item', async () => {
      useAppStore.setState({
        watchlist: [{ itemId: 1, name: 'Show', posterPath: null, addedDate: '2026-01-01', itemType: 'tv' as const }],
      });

      await useAppStore.getState().removeFromWatchlist(1, 'tv');

      expect(useAppStore.getState().watchlist).toHaveLength(0);
      expect(mocked.removeFromWatchlist).toHaveBeenCalledWith(1, 'tv');
    });
  });

  describe('currentlyWatching', () => {
    it('addToCurrentlyWatching adds item to front', async () => {
      const item = { seriesId: 5, name: 'Show 5', posterPath: null, lastUpdated: '2026-01-01' };
      await useAppStore.getState().addToCurrentlyWatching(item);

      expect(useAppStore.getState().currentlyWatching).toHaveLength(1);
      expect(useAppStore.getState().currentlyWatching[0].seriesId).toBe(5);
    });

    it('removeFromCurrentlyWatching removes item', async () => {
      useAppStore.setState({
        currentlyWatching: [{ seriesId: 5, name: 'Show 5', posterPath: null, lastUpdated: '2026-01-01' }],
      });

      await useAppStore.getState().removeFromCurrentlyWatching(5);

      expect(useAppStore.getState().currentlyWatching).toHaveLength(0);
    });
  });

  describe('importBackup', () => {
    const empty = { watchedMovies: [], watchedEpisodes: [], watchlist: [], favoriteMovies: [], favoriteEpisodeIds: [], currentlyWatching: [] };

    it('merge keeps current logs and adds new ones without duplicating', async () => {
      const mine = makeMovie(1, '2026-01-01T00:00:00.000Z', 'mine');
      const theirs = { ...makeMovie(1, '2026-02-01T00:00:00.000Z', 'theirs'), rewatch: true };
      mocked.exportUserData.mockResolvedValueOnce({ app: 'sidetrack', schemaVersion: 2, exportedAt: '', data: { ...empty, watchedMovies: [mine] } } as any);

      const ok = await useAppStore.getState().importBackup({ ...empty, watchedMovies: [mine, theirs] } as any, 'merge');

      expect(ok).toBe(true);
      const written = mocked.replaceUserData.mock.calls[0][0];
      expect(written.watchedMovies.map((m: any) => m.logId)).toEqual(['theirs', 'mine']);
    });

    it('replace writes the backup as-is', async () => {
      const incoming = { ...empty, watchedMovies: [makeMovie(5)] };
      await useAppStore.getState().importBackup(incoming as any, 'replace');
      expect(mocked.replaceUserData).toHaveBeenCalledWith(incoming);
      expect(mocked.exportUserData).not.toHaveBeenCalled();
    });
  });
});

describe('logEpisodes (season at once)', () => {
  beforeEach(resetStore);

  const entry = (episodeId: number, watchedDate = '2026-01-02T12:00:00.000Z') => ({
    episodeId, seriesId: 1, seriesName: 'Show', episodeName: `E${episodeId}`, stillPath: null,
    seasonNumber: 1, episodeNumber: episodeId, rating: null, watchedDate,
  }) as Parameters<ReturnType<typeof useAppStore.getState>['logEpisodes']>[0][number];

  it('adds only episodes without a log, in one write, never as rewatches', async () => {
    await useAppStore.getState().logEpisode({ ...entry(1), rating: 4 });
    const added = await useAppStore.getState().logEpisodes([entry(1), entry(2), entry(3)]);
    expect(added?.map(e => e.episodeId)).toEqual([2, 3]);
    expect(new Set(added?.map(e => e.logId)).size).toBe(2);
    const logs = useAppStore.getState().watchedEpisodes;
    expect(logs).toHaveLength(3);
    expect(logs.find(e => e.episodeId === 1)?.rating).toBe(4);
    expect(logs.some(e => e.rewatch)).toBe(false);
    expect(mocked.saveEpisodeLogs).toHaveBeenCalledTimes(1);
  });

  it('undo removes exactly what was added', async () => {
    await useAppStore.getState().logEpisode(entry(1));
    const added = await useAppStore.getState().logEpisodes([entry(2), entry(3)]);
    await useAppStore.getState().removeEpisodeLogs(added!.map(e => e.logId));
    expect(useAppStore.getState().watchedEpisodes.map(e => e.episodeId)).toEqual([1]);
  });

  it('reverts and reports null when saving fails', async () => {
    mocked.saveEpisodeLogs.mockRejectedValueOnce(new Error('disk full'));
    expect(await useAppStore.getState().logEpisodes([entry(2)])).toBeNull();
    expect(useAppStore.getState().watchedEpisodes).toEqual([]);
  });
});

describe('removals report what they removed', () => {
  beforeEach(resetStore);
  const show = { seriesId: 7, name: 'Show', posterPath: null, lastUpdated: '2026-01-01T00:00:00.000Z' };

  it('returns the removed show, or null when there is none', async () => {
    useAppStore.setState({ currentlyWatching: [show] });
    expect(await useAppStore.getState().removeFromCurrentlyWatching(7)).toEqual(show);
    expect(await useAppStore.getState().removeFromCurrentlyWatching(7)).toBeNull();
  });
});

describe('preferences', () => {
  beforeEach(resetStore);

  it('are loaded on hydrate and saved on change', async () => {
    await useAppStore.getState().hydrate();
    expect(useAppStore.getState().preferences.watchlistSort).toBe('title');
    await useAppStore.getState().setPreferences({ logSort: 'rating' });
    expect(useAppStore.getState().preferences).toEqual({ watchlistSort: 'title', logSort: 'rating' });
    expect(mocked.savePreferences).toHaveBeenCalledWith({ logSort: 'rating' });
  });

  it('a failed save does not throw', async () => {
    mocked.savePreferences.mockRejectedValueOnce(new Error('disk full'));
    await expect(useAppStore.getState().setPreferences({ logSort: 'title' })).resolves.toBeUndefined();
  });
});
