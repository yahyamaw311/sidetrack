import { useState, useRef, useCallback, useEffect } from 'react';
import { tmdbService } from '../services/tmdbService';
import { StorageProvider } from '../services/StorageProvider';
import { useAppStore } from '../store/appStore';
import { SearchResult } from '../types';
import { CONFIG } from '../constants/config';
import { appendUnique } from '../utils/lists';

const isTitle = (item: SearchResult) => item.media_type === 'movie' || item.media_type === 'tv';
const resultKey = (item: SearchResult) => `${item.media_type}_${item.id}`;
const isSearchable = (text: string) => text.trim().length >= CONFIG.LIMITS.MIN_SEARCH_LENGTH;

/** Title search, recent searches and genre browsing for the Explore tab. */
export const useSearch = () => {
  const isMounted = useRef(true);
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    };
  }, []);

  const isOffline = useAppStore(s => s.isOffline);

  // ── Search ──
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchActive, setSearchActive] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchPage, setSearchPage] = useState(1);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchHistory, setSearchHistory] = useState<SearchResult[]>([]);

  // ── Genre browsing ──
  const [selectedGenre, setSelectedGenre] = useState<number | null>(null);
  const [genreResults, setGenreResults] = useState<SearchResult[]>([]);
  const [genreLoading, setGenreLoading] = useState(false);
  const [genreError, setGenreError] = useState(false);
  const [genrePage, setGenrePage] = useState(1);
  const [genreHasMore, setGenreHasMore] = useState(false);

  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Bumped whenever the list changes subject, so late responses are ignored. */
  const searchSeq = useRef(0);
  const genreSeq = useRef(0);
  /** A ref, not state: onEndReached can fire twice before a re-render. */
  const loadingMore = useRef(false);

  const performSearch = useCallback(async (text: string) => {
    const seq = ++searchSeq.current;
    const isCurrent = () => isMounted.current && seq === searchSeq.current;
    if (!isSearchable(text)) return;
    setSearching(true);
    setSearchError(false);
    try {
      const { results: found, hasNextPage } = await tmdbService.search(text.trim(), 1);
      if (!isCurrent()) return;
      setResults(appendUnique([], found.filter(isTitle), resultKey));
      setSearchPage(1);
      setSearchHasMore(hasNextPage);
    } catch {
      if (!isCurrent()) return;
      setResults([]);
      setSearchHasMore(false);
      setSearchError(true);
    } finally {
      if (isCurrent()) setSearching(false);
    }
  }, []);

  const handleSearch = useCallback((text: string) => {
    setQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    searchSeq.current++; // whatever is in flight is for an older query
    if (!isSearchable(text)) {
      setResults([]);
      setSearchHasMore(false);
      setSearching(false);
      setSearchError(false);
      return;
    }
    setSearching(true);
    setSearchError(false);
    debounceTimer.current = setTimeout(() => performSearch(text), CONFIG.TIMING.DEBOUNCE_DELAY);
  }, [performSearch]);

  /** Run the current query right away (keyboard "search" key, Retry button). */
  const submitSearch = useCallback(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    return performSearch(query);
  }, [performSearch, query]);

  const loadMoreSearchResults = useCallback(async () => {
    if (isOffline || !searchHasMore || searching || loadingMore.current || !isSearchable(query)) return;
    loadingMore.current = true;
    setIsLoadingMore(true);
    const seq = searchSeq.current;
    const nextPage = searchPage + 1;
    try {
      const { results: found, hasNextPage } = await tmdbService.search(query.trim(), nextPage);
      if (!isMounted.current || seq !== searchSeq.current) return;
      setResults(prev => appendUnique(prev, found.filter(isTitle), resultKey));
      setSearchPage(nextPage);
      setSearchHasMore(hasNextPage);
    } catch {
      // Keep what is shown; scrolling again retries.
    } finally {
      loadingMore.current = false;
      if (isMounted.current) setIsLoadingMore(false);
    }
  }, [isOffline, searchHasMore, searching, query, searchPage]);

  /** Empty the search box but stay in search. */
  const clearQuery = useCallback(() => handleSearch(''), [handleSearch]);

  /** Leave search altogether. */
  const clearSearch = useCallback(() => {
    handleSearch('');
    setSearchActive(false);
  }, [handleSearch]);

  // ── Recent searches ──
  useEffect(() => {
    if (!searchActive) return;
    StorageProvider.getSearchHistory().then(history => {
      if (isMounted.current) setSearchHistory(history);
    });
  }, [searchActive]);

  /** Save the title, then show the new order (it moves to the top). */
  const addHistoryItem = useCallback(async (item: SearchResult) => {
    try {
      await StorageProvider.addSearchHistoryItem(item);
      const history = await StorageProvider.getSearchHistory();
      if (isMounted.current) setSearchHistory(history);
    } catch {
      // Recent searches are a convenience: never block opening a title.
    }
  }, []);

  const removeHistoryItem = useCallback(async (item: SearchResult) => {
    setSearchHistory(prev => prev.filter(h => resultKey(h) !== resultKey(item)));
    try {
      await StorageProvider.removeSearchHistoryItem(item.id, item.media_type);
    } catch {
      const history = await StorageProvider.getSearchHistory();
      if (isMounted.current) setSearchHistory(history);
    }
  }, []);

  const clearAllHistory = useCallback(async () => {
    setSearchHistory([]);
    try {
      await StorageProvider.clearSearchHistory();
    } catch {
      const history = await StorageProvider.getSearchHistory();
      if (isMounted.current) setSearchHistory(history);
    }
  }, []);

  // ── Genres ──
  const loadGenre = useCallback(async (genreId: number) => {
    const seq = ++genreSeq.current;
    const isCurrent = () => isMounted.current && seq === genreSeq.current;
    setGenreError(false);
    try {
      const { results: found, hasNextPage } = await tmdbService.discoverByGenre(genreId, 1);
      if (!isCurrent()) return;
      setGenreResults(appendUnique([], found, resultKey));
      setGenrePage(1);
      setGenreHasMore(hasNextPage);
    } catch {
      if (isCurrent()) setGenreError(true);
    } finally {
      if (isCurrent()) setGenreLoading(false);
    }
  }, []);

  const clearGenre = useCallback(() => {
    genreSeq.current++;
    setSelectedGenre(null);
    setGenreResults([]);
    setGenreHasMore(false);
    setGenreLoading(false);
    setGenreError(false);
  }, []);

  /** Select a genre; tapping the selected one again clears it. */
  const handleGenreSelect = useCallback((genreId: number) => {
    if (selectedGenre === genreId) {
      clearGenre();
      return;
    }
    setSelectedGenre(genreId);
    setGenreResults([]);
    setGenreHasMore(false);
    setGenreLoading(true);
    loadGenre(genreId);
  }, [selectedGenre, clearGenre, loadGenre]);

  const retryGenre = useCallback(() => {
    if (!selectedGenre) return;
    setGenreLoading(true);
    loadGenre(selectedGenre);
  }, [selectedGenre, loadGenre]);

  const loadMoreGenreResults = useCallback(async () => {
    if (isOffline || !selectedGenre || !genreHasMore || genreLoading || loadingMore.current) return;
    loadingMore.current = true;
    setIsLoadingMore(true);
    const seq = genreSeq.current;
    const nextPage = genrePage + 1;
    try {
      const { results: found, hasNextPage } = await tmdbService.discoverByGenre(selectedGenre, nextPage);
      if (!isMounted.current || seq !== genreSeq.current) return;
      setGenreResults(prev => appendUnique(prev, found, resultKey));
      setGenrePage(nextPage);
      setGenreHasMore(hasNextPage);
    } catch {
      // Keep what is shown; scrolling again retries.
    } finally {
      loadingMore.current = false;
      if (isMounted.current) setIsLoadingMore(false);
    }
  }, [isOffline, selectedGenre, genreHasMore, genreLoading, genrePage]);

  const refreshGenre = useCallback(async () => {
    if (!selectedGenre) return;
    setRefreshing(true);
    tmdbService.clearCache();
    try {
      await loadGenre(selectedGenre);
    } finally {
      if (isMounted.current) setRefreshing(false);
    }
  }, [selectedGenre, loadGenre]);

  return {
    query,
    hasQuery: isSearchable(query),
    results,
    searchActive,
    setSearchActive,
    searching,
    searchError,
    searchHistory,
    handleSearch,
    submitSearch,
    loadMoreSearchResults,
    clearQuery,
    clearSearch,
    addHistoryItem,
    removeHistoryItem,
    clearAllHistory,
    selectedGenre,
    genreResults,
    genreLoading,
    genreError,
    handleGenreSelect,
    clearGenre,
    retryGenre,
    loadMoreGenreResults,
    refreshGenre,
    refreshing,
    isLoadingMore,
    isOffline,
  };
};
