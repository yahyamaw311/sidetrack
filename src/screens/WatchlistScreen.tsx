import React, { useState, useMemo, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, RefreshControl, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { COLORS, FONTS, SPACING, BORDER_RADIUS, LETTER_SPACING, TYPE } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { tmdbService } from '../services/tmdbService';
import { toTime } from '../services/logEntries';
import { SwipeableRow } from '../components/SwipeableRow';
import { SkeletonBox } from '../components/SkeletonBox';
import { FadeImage } from '../components/FadeImage';
import { Snackbar, SnackbarConfig } from '../components/Snackbar';
import { Chip, EmptyState, SearchField, Segmented } from '../components/ui/primitives';
import { Preferences, QueuedItem } from '../types';
import { useAppStore } from '../store/appStore';
import { useScrollToTop } from '../hooks/useScrollToTop';
import { formatShortDate } from '../utils/format';

const CARD_HEIGHT = 120;

const WatchlistSkeleton = () => (
  <View style={styles.skeleton}>
    {[0, 1, 2, 3, 4, 5].map(i => (
      <View key={i} style={styles.card}>
        <SkeletonBox style={styles.poster} />
        <View style={styles.cardContent}>
          <SkeletonBox style={{ width: 50, height: 20, borderRadius: BORDER_RADIUS.xs }} />
          <View style={styles.cardBottom}>
            <SkeletonBox style={{ width: '80%', height: 16, borderRadius: BORDER_RADIUS.xs }} />
            <SkeletonBox style={{ width: '40%', height: 12, borderRadius: BORDER_RADIUS.xs }} />
          </View>
        </View>
      </View>
    ))}
  </View>
);

interface WatchlistScreenProps {
  onSelectShow: (id: number, type: 'tv' | 'movie') => void;
  onNavigateToExplore?: () => void;
}

type WatchlistFilter = 'all' | 'movie' | 'tv';
type WatchlistSort = Preferences['watchlistSort'];

const FILTER_OPTIONS: { value: WatchlistFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'movie', label: 'Movies' },
  { value: 'tv', label: 'Shows' },
];

const SORT_OPTIONS: { value: WatchlistSort; label: string; icon: 'arrow-down' | 'arrow-up' | 'text-outline' }[] = [
  { value: 'newest', label: 'Recently added', icon: 'arrow-down' },
  { value: 'oldest', label: 'Oldest first', icon: 'arrow-up' },
  { value: 'title', label: 'A–Z', icon: 'text-outline' },
];

const COMPARE: Record<WatchlistSort, (a: QueuedItem, b: QueuedItem) => number> = {
  newest: (a, b) => toTime(b.addedDate) - toTime(a.addedDate),
  oldest: (a, b) => toTime(a.addedDate) - toTime(b.addedDate),
  title: (a, b) => a.name.localeCompare(b.name),
};

export const WatchlistScreen: React.FC<WatchlistScreenProps> = ({ onSelectShow, onNavigateToExplore }) => {
  const items = useAppStore(s => s.watchlist);
  const hydrated = useAppStore(s => s.hydrated);
  const hydrate = useAppStore(s => s.hydrate);
  const removeFromWatchlist = useAppStore(s => s.removeFromWatchlist);
  const addToWatchlist = useAppStore(s => s.addToWatchlist);

  const [filter, setFilter] = useState<WatchlistFilter>('all');
  const sort = useAppStore(s => s.preferences.watchlistSort);
  const setPreferences = useAppStore(s => s.setPreferences);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);

  const listRef = useRef<FlatList<QueuedItem>>(null);
  useScrollToTop('Watchlist', listRef);

  const query = search.trim().toLowerCase();

  const visibleItems = useMemo(
    () => items
      .filter(i => filter === 'all' || i.itemType === filter)
      .filter(i => !query || i.name.toLowerCase().includes(query))
      .sort(COMPARE[sort]),
    [items, filter, query, sort],
  );

  const handleRemove = useCallback(async (itemId: number, itemType: 'tv' | 'movie') => {
    // On failure the store has already put the item back and shown why.
    const removed = await removeFromWatchlist(itemId, itemType);
    if (!removed) return;
    setSnackbar({
      message: `Removed ${removed.name}`,
      type: 'info',
      duration: 5000,
      action: { label: 'Undo', onPress: () => { addToWatchlist(removed); } },
    });
  }, [removeFromWatchlist, addToWatchlist]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await hydrate();
    } finally {
      setRefreshing(false);
    }
  }, [hydrate]);

  const renderItem = useCallback(({ item }: { item: QueuedItem }) => {
    const added = formatShortDate(item.addedDate);
    const isMovie = item.itemType === 'movie';
    return (
      <SwipeableRow onDelete={() => handleRemove(item.itemId, item.itemType)} height={CARD_HEIGHT} itemLabel={item.name}>
        <TouchableOpacity
          onPress={() => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            onSelectShow(item.itemId, item.itemType);
          }}
          style={styles.card}
          activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY_CARD}
          accessibilityRole="button"
          accessibilityLabel={`${item.name}, ${isMovie ? 'Movie' : 'Series'}`}
          accessibilityHint="Double tap to view details, swipe left to delete"
        >
          <FadeImage
            source={tmdbService.getImageSource(item.posterPath)}
            style={styles.poster}
            resizeMode="cover"
          />
          <View style={styles.cardContent}>
            <View style={styles.typeBadge}>
              <Text style={styles.typeBadgeText}>{isMovie ? 'MOVIE' : 'SERIES'}</Text>
            </View>
            <View style={styles.cardBottom}>
              <Text style={styles.title} numberOfLines={2}>{item.name}</Text>
              {added ? (
                <View style={styles.dateLine}>
                  <Ionicons name="time-outline" size={12} color={COLORS.text.muted} />
                  <Text style={styles.dateText}>Added {added}</Text>
                </View>
              ) : null}
            </View>
          </View>
        </TouchableOpacity>
      </SwipeableRow>
    );
  }, [handleRemove, onSelectShow]);

  const renderEmpty = () => {
    if (items.length === 0) {
      return (
        <EmptyState
          style={styles.empty}
          icon="bookmark-outline"
          title="Your watchlist is empty"
          message="Add movies and shows you want to watch next."
          actionLabel={onNavigateToExplore ? 'Browse Explore' : undefined}
          actionIcon="compass-outline"
          onAction={onNavigateToExplore}
        />
      );
    }
    if (query) {
      return (
        <EmptyState
          style={styles.empty}
          icon="search-outline"
          title="No results"
          message={`Nothing on your watchlist matches "${search.trim()}".`}
          actionLabel="Clear search"
          onAction={() => setSearch('')}
        />
      );
    }
    return (
      <EmptyState
        style={styles.empty}
        icon="filter-outline"
        title={`No ${filter === 'movie' ? 'movies' : 'shows'} on your watchlist`}
        actionLabel="Show everything"
        onAction={() => setFilter('all')}
      />
    );
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <Text style={styles.headerTitle} accessibilityRole="header">Watchlist</Text>
          {visibleItems.length > 0 && (
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{visibleItems.length}</Text>
            </View>
          )}
        </View>

        {items.length > 0 && (
          <>
            <SearchField
              value={search}
              onChangeText={setSearch}
              placeholder="Search your watchlist..."
              accessibilityLabel="Search watchlist"
            />
            <Segmented style={styles.segmented} value={filter} onChange={setFilter} options={FILTER_OPTIONS} />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.sortBar}
              contentContainerStyle={styles.sortContent}
            >
              {SORT_OPTIONS.map(option => (
                <Chip
                  key={option.value}
                  label={option.label}
                  icon={option.icon}
                  selected={sort === option.value}
                  onPress={() => setPreferences({ watchlistSort: option.value })}
                  accessibilityLabel={`Sort by ${option.label}`}
                />
              ))}
            </ScrollView>
          </>
        )}

        {!hydrated && items.length === 0 ? (
          <WatchlistSkeleton />
        ) : visibleItems.length === 0 ? (
          renderEmpty()
        ) : (
          <FlatList
            ref={listRef}
            data={visibleItems}
            renderItem={renderItem}
            keyExtractor={(item) => `${item.itemType}_${item.itemId}`}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            getItemLayout={(_, index) => ({
              length: CARD_HEIGHT + SPACING.s,
              offset: (CARD_HEIGHT + SPACING.s) * index,
              index,
            })}
            windowSize={9}
            initialNumToRender={8}
            maxToRenderPerBatch={8}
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
        )}
      </SafeAreaView>
      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  safeArea: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 60,
    paddingHorizontal: SPACING.m,
    paddingVertical: SPACING.s,
    gap: SPACING.s,
  },
  headerTitle: {
    ...TYPE.display,
    color: COLORS.primary,
  },
  countBadge: {
    paddingHorizontal: SPACING.s,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.primaryMuted,
  },
  countText: {
    color: COLORS.primary,
    fontFamily: FONTS.mono,
    fontSize: 13,
  },
  segmented: {
    marginHorizontal: SPACING.m,
  },
  sortBar: {
    flexGrow: 0,
    flexShrink: 0,
  },
  sortContent: {
    paddingHorizontal: SPACING.m,
    paddingVertical: SPACING.s,
    gap: SPACING.s,
  },
  skeleton: {
    flex: 1,
    paddingHorizontal: SPACING.m,
    paddingTop: SPACING.s,
    gap: SPACING.s,
  },
  list: {
    paddingHorizontal: SPACING.m,
    paddingBottom: CONFIG.LAYOUT.TAB_BAR_FULL_HEIGHT,
    gap: SPACING.s,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    height: CARD_HEIGHT,
  },
  poster: {
    width: 80,
    height: '100%',
    backgroundColor: COLORS.surface,
  },
  cardContent: {
    flex: 1,
    padding: SPACING.m,
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  typeBadge: {
    paddingHorizontal: SPACING.s,
    paddingVertical: SPACING.xxs,
    borderRadius: BORDER_RADIUS.xs,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  typeBadgeText: {
    color: COLORS.text.muted,
    fontFamily: FONTS.mono,
    fontSize: 10,
    letterSpacing: LETTER_SPACING.wide,
  },
  cardBottom: {
    alignSelf: 'stretch',
    gap: SPACING.xs,
  },
  title: {
    color: COLORS.text.primary,
    fontFamily: FONTS.heading,
    fontSize: 16,
  },
  dateLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  dateText: {
    color: COLORS.text.muted,
    fontFamily: FONTS.body,
    fontSize: 12,
  },
  empty: {
    paddingBottom: CONFIG.LAYOUT.TAB_BAR_FULL_HEIGHT,
  },
});
