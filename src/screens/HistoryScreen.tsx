import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  LayoutAnimation,
  RefreshControl,
  ScrollView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS } from '../constants/theme';
import { CONFIG } from '../constants/config';

import { WrappedEntryCard } from '../components/wrapped/WrappedEntryCard';
import { LogEntrySheet } from '../components/LogEntrySheet';
import { Snackbar } from '../components/Snackbar';
import { WatchedEpisode, LogFormData } from '../types';
import { applyForm, isLaterWatch } from '../services/logEntries';

import { useScrollToTop } from '../hooks/useScrollToTop';
import { useHistoryData, HistoryPreset, UnifiedItem, HistoryMediaType, HistorySortBy } from '../hooks/useHistoryData';
import { Chip, EmptyState, SearchField, Segmented } from '../components/ui/primitives';
import { useAppStore } from '../store/appStore';
import { HistorySkeleton } from '../components/history/HistorySkeletons';
import { HistoryMovieRow, HistoryShowCard, HistoryEpisodeRow } from '../components/history/HistoryItemCards';
import { styles, tvStyles } from './HistoryScreen.styles';

const SORT_OPTIONS: { value: HistorySortBy; label: string; icon: 'calendar-outline' | 'star-outline' | 'text-outline' }[] = [
  { value: 'date', label: 'Newest', icon: 'calendar-outline' },
  { value: 'rating', label: 'Top rated', icon: 'star-outline' },
  { value: 'title', label: 'A–Z', icon: 'text-outline' },
];

interface HistoryScreenProps {
  onSelectMovie?: (id: number) => void;
  onSelectShow?: (id: number) => void;
  onOpenWrapped?: () => void;
  onBackRef?: (fn: (() => boolean) | null) => void;
  onNavigateToExplore?: () => void;
  /** Filters to apply; pass a new object to apply them again. */
  preset?: HistoryPreset | null;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  onSelectMovie,
  onSelectShow,
  onOpenWrapped,
  onBackRef,
  onNavigateToExplore,
  preset,
}) => {
  const {
    applyPreset,
    episodes,
    loading,
    refreshing,
    searchQuery,
    setSearchQuery,
    showFavoritesOnly,
    setShowFavoritesOnly,
    favoriteMovieIds,
    favoriteEpisodeIds,
    tvLevel,
    selectedShow,
    selectedShowEpisodes,
    unifiedItems,
    hasMore,
    loadMore,
    totalCount,
    handleRefresh,
    handleRemoveMovie,
    handleRemoveEpisode,
    drillIntoShow,
    drillBack,
    deletingIds,
    snackbar,
    setSnackbar,
    sortBy,
    setSortBy,
    filterMediaType,
    setFilterMediaType,
    filterGenre,
    setFilterGenre,
    allAvailableGenres,
    rewatchesOnly,
    setRewatchesOnly,
    totalRewatches,
  } = useHistoryData();

  const listRef = useRef<FlatList<UnifiedItem>>(null);
  useScrollToTop('Log', listRef);

  useEffect(() => {
    if (preset) applyPreset(preset);
  }, [preset, applyPreset]);

  const storeUpdateEpisodeLog = useAppStore(s => s.updateEpisodeLog);

  // Episode log being edited (null = sheet closed)
  const [editWatchedEntry, setEditWatchedEntry] = useState<WatchedEpisode | null>(null);

  useEffect(() => {
    if (onBackRef) {
      onBackRef(() => {
        if (tvLevel === 'episodes') {
          drillBack();
          return true;
        }
        return false;
      });
    }
    return () => { onBackRef?.(null); };
  }, [tvLevel, onBackRef, drillBack]);

  const query = searchQuery.trim().toLowerCase();
  const hasFilters = !!filterGenre || filterMediaType !== 'all' || rewatchesOnly;

  const clearFilters = () => {
    setFilterGenre(null);
    setFilterMediaType('all');
    setRewatchesOnly(false);
  };

  /** Why the list is empty, most specific reason first, with a way out of it. */
  const emptyState: React.ComponentProps<typeof EmptyState> = query
    ? {
      icon: 'search-outline',
      title: 'No results',
      message: `Nothing in your ${showFavoritesOnly ? 'favorites' : 'log'} matches "${searchQuery.trim()}".`,
      actionLabel: 'Clear search',
      onAction: () => setSearchQuery(''),
    }
    : hasFilters
      ? {
        icon: 'filter-outline',
        title: 'Nothing matches these filters',
        message: 'Try another type or genre.',
        actionLabel: 'Clear filters',
        onAction: clearFilters,
      }
      : showFavoritesOnly
        ? {
          icon: 'star-outline',
          title: 'No favorites in your log yet',
          message: 'Star movies and episodes you have logged to collect them here.',
          actionLabel: 'Show everything',
          onAction: () => setShowFavoritesOnly(false),
        }
        : {
          icon: 'albums-outline',
          title: 'Nothing logged yet',
          message: 'Movies and episodes you log will appear here, newest first.',
          actionLabel: onNavigateToExplore ? 'Browse Explore' : undefined,
          actionIcon: 'compass-outline',
          onAction: onNavigateToExplore,
        };

  const renderUnifiedItem = useCallback(({ item }: { item: UnifiedItem }) => {
    if (item.type === 'movie') {
      return (
        <HistoryMovieRow
          item={item.data}
          onSelectMovie={onSelectMovie}
          onRemoveMovie={handleRemoveMovie}
          favoriteMovieIds={favoriteMovieIds}
          isLoading={deletingIds.has(item.data.logId)}
        />
      );
    }
    return (
      <HistoryShowCard
        item={item.data}
        drillIntoShow={drillIntoShow}
      />
    );
  }, [onSelectMovie, handleRemoveMovie, favoriteMovieIds, deletingIds, drillIntoShow]);

  const openEpisodeEdit = useCallback((item: WatchedEpisode) => {
    setEditWatchedEntry(item);
  }, []);

  const closeEpisodeEdit = useCallback(() => setEditWatchedEntry(null), []);

  const handleConfirmEpisodeEdit = useCallback(async (form: LogFormData) => {
    if (!editWatchedEntry) return false;
    const updated = applyForm(editWatchedEntry, form);
    const ok = await storeUpdateEpisodeLog(updated);
    if (!ok) return false;
    closeEpisodeEdit();
    setSnackbar({ message: `Updated S${updated.seasonNumber}E${updated.episodeNumber}` });
    return true;
  }, [editWatchedEntry, storeUpdateEpisodeLog, closeEpisodeEdit, setSnackbar]);

  const editSheet = (
    <LogEntrySheet
      visible={!!editWatchedEntry}
      mode="edit"
      entry={editWatchedEntry}
      subject={editWatchedEntry ? {
        title: `${editWatchedEntry.seriesName || 'Unknown show'} · S${editWatchedEntry.seasonNumber}E${editWatchedEntry.episodeNumber}`,
        subtitle: editWatchedEntry.episodeName,
        imagePath: editWatchedEntry.stillPath ?? null,
        kind: 'episode',
      } : null}
      onClose={closeEpisodeEdit}
      onSubmit={handleConfirmEpisodeEdit}
      rewatchLocked={!!editWatchedEntry && isLaterWatch(editWatchedEntry, episodes.filter(e => e.episodeId === editWatchedEntry.episodeId))}
      onDelete={editWatchedEntry ? () => {
        const logId = editWatchedEntry.logId;
        closeEpisodeEdit();
        handleRemoveEpisode(logId);
      } : undefined}
    />
  );

  const renderBreadcrumb = () => {
    if (tvLevel === 'shows' || !selectedShow) return null;

    return (
      <View style={tvStyles.breadcrumb}>
        <TouchableOpacity onPress={drillBack} style={tvStyles.breadcrumbBack} activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY} accessibilityRole="button" accessibilityLabel="Go back to shows list">
          <Ionicons name="chevron-back" size={18} color={COLORS.primary} />
        </TouchableOpacity>

        <View style={tvStyles.breadcrumbContent}>
          <Text style={tvStyles.breadcrumbTitle} numberOfLines={1}>{selectedShow.seriesName}</Text>
          <Text style={tvStyles.breadcrumbSub}>
            {selectedShow.uniqueEpisodeCount} episode{selectedShow.uniqueEpisodeCount !== 1 ? 's' : ''}{showFavoritesOnly ? ' favorited' : ' watched'}{selectedShow.rewatchCount > 0 ? ` · ${selectedShow.rewatchCount} rewatch${selectedShow.rewatchCount !== 1 ? 'es' : ''}` : ''}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => onSelectShow?.(selectedShow.seriesId)}
          style={tvStyles.infoButton}
          activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
          accessibilityRole="button"
          accessibilityLabel={`View details for ${selectedShow.seriesName}`}
        >
          <Ionicons name="information-circle-outline" size={22} color={COLORS.primary} />
        </TouchableOpacity>
      </View>
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.safeArea}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>Watch Log</Text>
          </View>
          <HistorySkeleton />
        </View>
      </SafeAreaView>
    );
  }

  if (tvLevel === 'episodes') {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.safeArea}>
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{showFavoritesOnly ? 'Favorites' : 'Watch Log'}</Text>
          </View>
          {renderBreadcrumb()}
          <FlatList
            data={selectedShowEpisodes}
            renderItem={({ item }) => (
              <HistoryEpisodeRow
                item={item}
                onRemoveEpisode={handleRemoveEpisode}
                openEpisodeEdit={openEpisodeEdit}
                favoriteEpisodeIds={favoriteEpisodeIds}
                isLoading={deletingIds.has(item.logId)}
              />
            )}
            keyExtractor={item => item.logId}
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardDismissMode="on-drag"
          />
        </View>
        {editSheet}
        <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.safeArea}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{showFavoritesOnly ? 'Favorites' : 'Watch Log'}</Text>
          {!showFavoritesOnly && totalCount > 0 && (
            <View style={styles.countBadge}>
              <Text style={styles.countText}>{totalCount}</Text>
            </View>
          )}
          <View style={{ flex: 1 }} />
          <TouchableOpacity
            onPress={() => {
              Haptics.selectionAsync();
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setShowFavoritesOnly(!showFavoritesOnly);
            }}
            style={[styles.favFilterBtn, showFavoritesOnly && styles.favFilterBtnActive]}
            activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
            accessibilityRole="button"
            accessibilityLabel={showFavoritesOnly ? "Show all items" : "Show favorites only"}
            accessibilityState={{ selected: showFavoritesOnly }}
          >
            <Ionicons
              name={showFavoritesOnly ? 'star' : 'star-outline'}
              size={18}
              color={showFavoritesOnly ? COLORS.primary : COLORS.text.muted}
            />
          </TouchableOpacity>
        </View>


        <SearchField
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search your log..."
          accessibilityLabel="Search watch log"
        />

        {/* Filters: type → sort → genre */}
        {!query && (totalCount > 0 || hasFilters || showFavoritesOnly) && (
          <View style={styles.filterContainer}>
            <Segmented
              style={styles.segmented}
              value={filterMediaType}
              onChange={(type: HistoryMediaType) => {
                LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                setFilterMediaType(type);
              }}
              options={[
                { value: 'all', label: 'All' },
                { value: 'movie', label: 'Movies' },
                { value: 'show', label: 'Shows' },
              ]}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
              {SORT_OPTIONS.map(opt => (
                <Chip
                  key={opt.value}
                  label={opt.label}
                  icon={opt.icon}
                  selected={sortBy === opt.value}
                  accessibilityLabel={`Sort by ${opt.label}`}
                  onPress={() => {
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setSortBy(opt.value);
                  }}
                />
              ))}
            </ScrollView>
            {(allAvailableGenres.length > 0 || totalRewatches > 0) && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                {totalRewatches > 0 && (
                  <Chip
                    label={`Rewatches · ${totalRewatches}`}
                    icon="repeat"
                    tone="rewatch"
                    selected={rewatchesOnly}
                    accessibilityLabel={rewatchesOnly ? 'Show all logs' : 'Show rewatches only'}
                    onPress={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setRewatchesOnly(!rewatchesOnly);
                    }}
                  />
                )}
                {allAvailableGenres.length > 0 && (
                  <Chip
                    label="All genres"
                    selected={!filterGenre}
                    onPress={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setFilterGenre(null);
                    }}
                  />
                )}
                {allAvailableGenres.map(genre => (
                  <Chip
                    key={genre}
                    label={genre}
                    selected={filterGenre === genre}
                    onPress={() => {
                      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                      setFilterGenre(filterGenre === genre ? null : genre);
                    }}
                  />
                ))}
              </ScrollView>
            )}
          </View>
        )}

        {unifiedItems.length === 0 ? (
          <EmptyState style={styles.emptyState} {...emptyState} />
        ) : (
          <FlatList
            ref={listRef}
            data={unifiedItems}
            renderItem={renderUnifiedItem}
            ListHeaderComponent={
              onOpenWrapped && !showFavoritesOnly && !query && !filterGenre && filterMediaType === 'all' && !rewatchesOnly
                ? <View style={styles.wrappedBanner}><WrappedEntryCard compact onPress={onOpenWrapped} /></View>
                : null
            }
            keyExtractor={(item) =>
              item.type === 'movie'
                ? item.data.logId
                : `s_${item.data.seriesId}`
            }
            contentContainerStyle={styles.list}
            showsVerticalScrollIndicator={false}
            keyboardDismissMode="on-drag"
            onEndReached={hasMore ? loadMore : undefined}
            onEndReachedThreshold={0.5}
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={9}
            removeClippedSubviews={Platform.OS === 'android'}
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
      </View>
      {editSheet}
      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </SafeAreaView>
  );
};
