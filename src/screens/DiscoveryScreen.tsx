import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, FlatList, TextInput, TouchableOpacity, ScrollView,
  RefreshControl, ActivityIndicator, Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, SPACING, getRatingColor } from '../constants/theme';
import { BROWSE_GENRES, CONFIG } from '../constants/config';
import { tmdbService } from '../services/tmdbService';
import { useAppStore } from '../store/appStore';
import { SearchResult } from '../types';
import { useSearch } from '../hooks/useSearch';
import { useDiscoveryData } from '../hooks/useDiscoveryData';
import { FadeImage } from '../components/FadeImage';
import { DiscoverySkeleton, PosterSkeleton, useDiscoveryDimensions } from '../components/discovery/DiscoverySkeletons';
import { PopcornLoader } from '../components/discovery/PopcornLoader';
import { ActionSheet, ActionSheetConfig } from '../components/ui/ActionSheet';
import { Snackbar, SnackbarConfig } from '../components/Snackbar';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { joinMeta, yearOf } from '../utils/format';
import { styles } from './DiscoveryScreen.styles';

interface DiscoveryScreenProps {
  onSelectShow: (show: SearchResult) => void;
  onBackRef?: (fn: (() => boolean) | null) => void;
}

/** The fields a poster needs; lets stored "currently watching" items reuse it. */
type PosterItem = Pick<SearchResult, 'id' | 'media_type' | 'name' | 'title' | 'poster_path'>;

type BrowseSection =
  | { key: 'spotlight'; title: string; items: SearchResult[] }
  | { key: 'posters'; id: string; title: string; items: PosterItem[] };

const WATCHING = 'watching';

const titleOf = (item: Pick<SearchResult, 'name' | 'title'>) => item.name || item.title || 'Untitled';
const kindOf = (item: Pick<SearchResult, 'media_type'>) => (item.media_type === 'movie' ? 'Movie' : 'Series');
const keyOf = (item: Pick<SearchResult, 'id' | 'media_type'>) => `${item.media_type}_${item.id}`;
const metaOf = (item: SearchResult) => joinMeta(yearOf(item.release_date || item.first_air_date), kindOf(item));

const Rating: React.FC<{ value: number | undefined; textStyle: object }> = ({ value, textStyle }) => {
  if (!value) return null; // 0 means "no votes yet", not a bad score
  return (
    <View style={styles.spotlightMeta}>
      <View style={[styles.ratingDot, { backgroundColor: getRatingColor(value) }]} />
      <Text style={textStyle}>{value.toFixed(1)}</Text>
    </View>
  );
};

const SectionHeader: React.FC<{ title: string; dot?: string }> = ({ title, dot }) => (
  <View style={styles.sectionHeader}>
    <View style={[styles.sectionDot, dot ? { backgroundColor: dot } : null]} />
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
  </View>
);

type PosterBadge = 'watched' | 'watchlist';

const PosterCard = React.memo<{
  item: PosterItem;
  width: number;
  badge?: PosterBadge;
  onPress: (item: PosterItem) => void;
  onLongPress?: (item: PosterItem) => void;
}>(
  ({ item, width, badge, onPress, onLongPress }) => (
    <TouchableOpacity
      onPress={() => onPress(item)}
      onLongPress={onLongPress ? () => onLongPress(item) : undefined}
      activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY_CARD}
      style={[styles.posterCard, { width }]}
      accessibilityRole="button"
      accessibilityLabel={`${titleOf(item)}, ${kindOf(item)}${badge ? (badge === 'watched' ? ', watched' : ', on your watchlist') : ''}`}
      accessibilityHint={onLongPress ? 'Long press for options' : undefined}
    >
      <View>
        <FadeImage
          source={{ uri: tmdbService.getImageUrl(item.poster_path) }}
          style={[styles.posterImage, { width }]}
          resizeMode="cover"
        />
        {badge && (
          <View style={styles.posterBadge}>
            <Ionicons
              name={badge === 'watched' ? 'checkmark' : 'bookmark'}
              size={13}
              color={badge === 'watched' ? COLORS.teal : COLORS.primary}
            />
          </View>
        )}
      </View>
      <Text style={styles.posterTitle} numberOfLines={2}>{titleOf(item)}</Text>
    </TouchableOpacity>
  ),
);

const Message: React.FC<{
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  onRetry?: () => void;
}> = ({ icon, title, body, onRetry }) => (
  <View style={styles.centered}>
    <Ionicons name={icon} size={40} color={COLORS.text.muted} />
    <Text style={styles.emptyTitle}>{title}</Text>
    <Text style={styles.emptyText}>{body}</Text>
    {onRetry && (
      <TouchableOpacity onPress={onRetry} style={styles.retryButton} accessibilityRole="button">
        <Text style={styles.retryText}>Retry</Text>
      </TouchableOpacity>
    )}
  </View>
);

export const DiscoveryScreen: React.FC<DiscoveryScreenProps> = ({ onSelectShow, onBackRef }) => {
  const { spotlightWidth, posterWidth } = useDiscoveryDimensions();
  const browseRef = useRef<FlatList<BrowseSection>>(null);
  useScrollToTop('Explore', browseRef);

  const currentlyWatching = useAppStore(s => s.currentlyWatching);
  const watchlist = useAppStore(s => s.watchlist);
  const watchedMovies = useAppStore(s => s.watchedMovies);
  const addToCurrentlyWatching = useAppStore(s => s.addToCurrentlyWatching);
  const removeFromCurrentlyWatching = useAppStore(s => s.removeFromCurrentlyWatching);
  const [actionSheet, setActionSheet] = useState<ActionSheetConfig | null>(null);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);
  const { trending, trendingMovies, topRated, loading, loadError, refreshing, handleRefresh } = useDiscoveryData();
  const search = useSearch();
  const {
    query, hasQuery, searchActive, setSearchActive, clearSearch, searchHistory, addHistoryItem,
    selectedGenre, clearGenre, isOffline,
  } = search;

  // Android back (and tapping the active tab) leaves search, then genre browsing.
  useEffect(() => {
    onBackRef?.(() => {
      if (searchActive) { clearSearch(); return true; }
      if (selectedGenre !== null) { clearGenre(); return true; }
      return false;
    });
    return () => onBackRef?.(null);
  }, [onBackRef, searchActive, selectedGenre, clearSearch, clearGenre]);

  const openTitle = useCallback((item: PosterItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    Keyboard.dismiss();
    onSelectShow(item as SearchResult);
  }, [onSelectShow]);

  const openFromSearch = useCallback((item: SearchResult) => {
    openTitle(item);
    addHistoryItem(item);
  }, [openTitle, addHistoryItem]);

  /** Titles you already watched or saved, so you don't open them by mistake. */
  const badges = useMemo(() => {
    const map = new Map<string, PosterBadge>();
    for (const w of watchlist) map.set(`${w.itemType}_${w.itemId}`, 'watchlist');
    for (const m of watchedMovies) map.set(`movie_${m.movieId}`, 'watched');
    return map;
  }, [watchlist, watchedMovies]);

  const showWatchingOptions = useCallback((item: PosterItem) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setActionSheet({
      title: titleOf(item),
      options: [
        { label: 'Open', icon: 'tv-outline', onPress: () => openTitle(item) },
        {
          label: 'Remove from Currently Watching',
          description: 'Your logged episodes stay in your diary',
          icon: 'remove-circle-outline',
          tone: 'destructive',
          onPress: async () => {
            const removed = await removeFromCurrentlyWatching(item.id);
            if (!removed) return;
            setSnackbar({
              message: `Removed ${removed.name}`,
              type: 'info',
              duration: 5000,
              action: { label: 'Undo', onPress: () => { addToCurrentlyWatching(removed); } },
            });
          },
        },
      ],
    });
  }, [openTitle, removeFromCurrentlyWatching, addToCurrentlyWatching]);

  const sections = useMemo<BrowseSection[]>(() => {
    const list: BrowseSection[] = [];
    const add = (id: string, title: string, items: PosterItem[]) => {
      if (items.length > 0) list.push({ key: 'posters', id, title, items });
    };
    const spotlight = trending.slice(0, 8);
    if (spotlight.length > 0) list.push({ key: 'spotlight', title: 'Spotlight', items: spotlight });
    add(WATCHING, 'Currently Watching', currentlyWatching.map(w => ({
      id: w.seriesId, media_type: 'tv' as const, name: w.name, poster_path: w.posterPath,
    })));
    add('popular', 'Popular Shows', trending.slice(8));
    add('movies', 'Trending Movies', trendingMovies.slice(0, 12));
    add('topRated', 'Top Rated Movies', topRated.slice(0, 12));
    return list;
  }, [trending, trendingMovies, topRated, currentlyWatching]);

  const renderSection = useCallback(({ item: section }: { item: BrowseSection }) => (
    <View style={styles.section}>
      <SectionHeader title={section.title} dot={section.key === 'posters' && section.id === WATCHING ? COLORS.teal : undefined} />
      {section.key === 'spotlight' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.spotlightList}
          snapToInterval={spotlightWidth + SPACING.s}
          decelerationRate="fast"
        >
          {section.items.map(item => (
            <TouchableOpacity
              key={keyOf(item)}
              onPress={() => openTitle(item)}
              activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY_CARD}
              style={[styles.spotlightCard, { width: spotlightWidth, height: spotlightWidth * CONFIG.LAYOUT.BACKDROP_HEIGHT_RATIO_LOW }]}
              accessibilityRole="button"
              accessibilityLabel={`${titleOf(item)}, ${kindOf(item)}`}
            >
              <FadeImage
                source={{ uri: tmdbService.getImageUrl(item.backdrop_path || item.poster_path, 'w780') }}
                style={styles.spotlightImage}
                resizeMode="cover"
              />
              <LinearGradient colors={['transparent', COLORS.overlay.imageFade]} style={styles.spotlightGradient}>
                <View style={styles.spotlightInfo}>
                  <Text style={styles.spotlightTitle} numberOfLines={1}>{titleOf(item)}</Text>
                  <Rating value={item.vote_average} textStyle={styles.spotlightRating} />
                </View>
              </LinearGradient>
            </TouchableOpacity>
          ))}
        </ScrollView>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.posterList}>
          {section.items.map(item => (
            <PosterCard
              key={keyOf(item)}
              item={item}
              width={posterWidth}
              badge={section.id === WATCHING ? undefined : badges.get(keyOf(item))}
              onPress={openTitle}
              onLongPress={section.id === WATCHING ? showWatchingOptions : undefined}
            />
          ))}
        </ScrollView>
      )}
    </View>
  ), [spotlightWidth, posterWidth, openTitle, badges, showWatchingOptions]);

  const renderSearchResult = useCallback(({ item }: { item: SearchResult }) => (
    <TouchableOpacity
      onPress={() => openFromSearch(item)}
      activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
      style={styles.searchResultCard}
      accessibilityRole="button"
      accessibilityLabel={`${titleOf(item)}, ${metaOf(item)}`}
    >
      <FadeImage source={{ uri: tmdbService.getImageUrl(item.poster_path) }} style={styles.searchPoster} />
      <View style={styles.searchInfo}>
        <Text style={styles.searchTitle} numberOfLines={2}>{titleOf(item)}</Text>
        <Text style={styles.searchMeta}>{metaOf(item)}</Text>
        <Rating value={item.vote_average} textStyle={styles.searchRatingText} />
      </View>
    </TouchableOpacity>
  ), [openFromSearch]);

  const renderHistoryItem = useCallback(({ item }: { item: SearchResult }) => (
    <View style={styles.recentRow}>
      <TouchableOpacity
        style={styles.recentMain}
        onPress={() => openFromSearch(item)}
        activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
        accessibilityRole="button"
        accessibilityLabel={`${titleOf(item)}, ${metaOf(item)}`}
      >
        <FadeImage source={{ uri: tmdbService.getImageUrl(item.poster_path, 'w92') }} style={styles.recentPoster} />
        <View style={styles.recentInfo}>
          <Text style={styles.recentItemTitle} numberOfLines={1}>{titleOf(item)}</Text>
          <Text style={styles.recentItemMeta}>{metaOf(item)}</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={() => search.removeHistoryItem(item)}
        style={styles.recentRemove}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${titleOf(item)} from recent searches`}
      >
        <Ionicons name="close" size={16} color={COLORS.text.muted} />
      </TouchableOpacity>
    </View>
  ), [openFromSearch, search.removeHistoryItem]);

  const loadingMoreFooter = search.isLoadingMore
    ? <ActivityIndicator color={COLORS.primary} style={styles.footerLoader} />
    : null;

  const toggleSearch = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (searchActive) clearSearch();
    else setSearchActive(true);
  };

  const renderSearch = () => {
    if (!hasQuery) {
      return (
        <FlatList
          data={searchHistory}
          renderItem={renderHistoryItem}
          keyExtractor={keyOf}
          contentContainerStyle={styles.searchList}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
          ListHeaderComponent={searchHistory.length > 0 ? (
            <View style={styles.recentHeader}>
              <Text style={styles.recentTitle}>Recent</Text>
              <TouchableOpacity
                onPress={search.clearAllHistory}
                hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                accessibilityRole="button"
              >
                <Text style={styles.recentClear}>Clear all</Text>
              </TouchableOpacity>
            </View>
          ) : null}
          ListEmptyComponent={
            <Message icon="search-outline" title="Find something to watch" body="Search movies and shows by title" />
          }
        />
      );
    }
    return (
      <FlatList
        data={search.results}
        renderItem={renderSearchResult}
        keyExtractor={keyOf}
        contentContainerStyle={styles.searchList}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onEndReached={search.loadMoreSearchResults}
        onEndReachedThreshold={0.6}
        ListFooterComponent={loadingMoreFooter}
        ListEmptyComponent={
          search.searching ? <PopcornLoader />
            : search.searchError ? (
              <Message
                icon="cloud-offline-outline"
                title={isOffline ? "You're offline" : "Search didn't work"}
                body="Check your connection and try again"
                onRetry={search.submitSearch}
              />
            ) : (
              <Message icon="search-outline" title="No results found" body="Try a different spelling or search term" />
            )
        }
      />
    );
  };

  const renderGenre = () => (
    <FlatList
      key="genre"
      data={search.genreResults}
      renderItem={({ item }) => <PosterCard item={item} width={posterWidth} badge={badges.get(keyOf(item))} onPress={openTitle} />}
      keyExtractor={keyOf}
      numColumns={3}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={styles.gridList}
      showsVerticalScrollIndicator={false}
      onEndReached={search.loadMoreGenreResults}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <SectionHeader title={`Popular ${BROWSE_GENRES.find(g => g.id === selectedGenre)?.name ?? ''} Movies`} />
      }
      ListFooterComponent={loadingMoreFooter}
      ListEmptyComponent={
        search.genreLoading ? (
          <View style={styles.gridSkeleton}><PosterSkeleton /><PosterSkeleton /></View>
        ) : search.genreError ? (
          <Message
            icon="cloud-offline-outline"
            title={isOffline ? "You're offline" : "Couldn't load this genre"}
            body="Check your connection and try again"
            onRetry={search.retryGenre}
          />
        ) : (
          <Message icon="film-outline" title="Nothing here yet" body="Try another genre" />
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={search.refreshing}
          onRefresh={search.refreshGenre}
          tintColor={COLORS.primary}
          colors={[COLORS.primary]}
          progressBackgroundColor={COLORS.card}
        />
      }
    />
  );

  const renderBrowse = () => {
    if (loading) return <DiscoverySkeleton />;
    return (
      <FlatList
        key="browse"
        ref={browseRef}
        data={sections}
        renderItem={renderSection}
        keyExtractor={section => (section.key === 'posters' ? section.id : section.key)}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        // Saved "currently watching" shows stay reachable even if nothing else loads.
        ListFooterComponent={loadError ? (
          <Message
            icon="cloud-offline-outline"
            title={isOffline ? "You're offline" : "Couldn't load trending titles"}
            body="Check your connection and try again"
            onRetry={handleRefresh}
          />
        ) : null}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
            progressBackgroundColor={COLORS.card}
          />
        }
      />
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle} accessibilityRole="header">Explore</Text>
          <TouchableOpacity
            onPress={toggleSearch}
            style={styles.searchToggle}
            accessibilityRole="button"
            accessibilityLabel={searchActive ? 'Close search' : 'Search'}
          >
            <Ionicons name={searchActive ? 'close' : 'search'} size={20} color={COLORS.text.primary} />
          </TouchableOpacity>
        </View>

        {searchActive ? (
          <>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={18} color={COLORS.text.muted} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search movies and shows..."
                placeholderTextColor={COLORS.text.muted}
                value={query}
                onChangeText={search.handleSearch}
                onSubmitEditing={search.submitSearch}
                returnKeyType="search"
                autoCorrect={false}
                autoFocus
                accessibilityLabel="Search movies and shows"
              />
              {query.length > 0 && (
                <TouchableOpacity
                  onPress={search.clearQuery}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.clearButton}
                  accessibilityRole="button"
                  accessibilityLabel="Clear text"
                >
                  <Ionicons name="close-circle" size={20} color={COLORS.text.secondary} />
                </TouchableOpacity>
              )}
            </View>
            {renderSearch()}
          </>
        ) : (
          <>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.genreBar}
              contentContainerStyle={styles.genreChipList}
            >
              {BROWSE_GENRES.map(genre => {
                const active = genre.id === selectedGenre;
                return (
                  <TouchableOpacity
                    key={genre.id}
                    onPress={() => {
                      Haptics.selectionAsync();
                      search.handleGenreSelect(genre.id);
                    }}
                    style={[styles.genreChip, active && styles.genreChipActive]}
                    hitSlop={{ top: 6, bottom: 6 }}
                    activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${genre.name} movies`}
                  >
                    <Text style={[styles.genreChipText, active && styles.genreChipTextActive]}>{genre.name}</Text>
                    {active && <Ionicons name="close" size={14} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            {selectedGenre !== null ? renderGenre() : renderBrowse()}
          </>
        )}
      </SafeAreaView>
      <ActionSheet config={actionSheet} onClose={() => setActionSheet(null)} />
      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </View>
  );
};
