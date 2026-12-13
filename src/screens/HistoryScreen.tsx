import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  TextInput,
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

import { useHistoryData, UnifiedItem, HistoryMediaType, HistorySortBy } from '../hooks/useHistoryData';
import { Chip, EmptyState, Segmented } from '../components/ui/primitives';

const SORT_OPTIONS: { value: HistorySortBy; label: string; icon: 'calendar-outline' | 'star-outline' | 'text-outline' }[] = [
  { value: 'date', label: 'Newest', icon: 'calendar-outline' },
  { value: 'rating', label: 'Top rated', icon: 'star-outline' },
  { value: 'title', label: 'A–Z', icon: 'text-outline' },
];
import { useAppStore } from '../store/appStore';
import { HistorySkeleton } from '../components/history/HistorySkeletons';
import {
  HistoryMovieRow,
  HistoryShowCard,
  HistoryEpisodeRow
} from '../components/history/HistoryItemCards';
import { styles, tvStyles } from './HistoryScreen.styles';

interface HistoryScreenProps {
  onSelectMovie?: (id: number) => void;
  onSelectShow?: (id: number) => void;
  onOpenWrapped?: () => void;
  onBackRef?: (fn: (() => boolean) | null) => void;
  refreshRef?: (fn: (() => void) | null) => void;
  onNavigateToExplore?: () => void;
}

export const HistoryScreen: React.FC<HistoryScreenProps> = ({
  onSelectMovie,
  onSelectShow,
  onOpenWrapped,
  onBackRef,
  refreshRef,
  onNavigateToExplore
}) => {
  const {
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
    fetchAndSetHistoryData,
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

  const storeUpdateEpisodeLog = useAppStore(s => s.updateEpisodeLog);

  // Episode log being edited (null = sheet closed)
  const [editWatchedEntry, setEditWatchedEntry] = useState<WatchedEpisode | null>(null);

  const silentRefreshRef = useRef(fetchAndSetHistoryData);
  silentRefreshRef.current = fetchAndSetHistoryData;

  useEffect(() => {
    if (refreshRef) refreshRef(() => { silentRefreshRef.current(); });
    return () => { refreshRef?.(null); };
  }, [refreshRef]);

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


        <View style={styles.searchWrap}>
          <Ionicons name="search" size={16} color={COLORS.text.muted} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search movies & shows..."
            placeholderTextColor={COLORS.text.muted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            returnKeyType="search"
            autoCorrect={false}
            accessibilityLabel="Search watch log"
            accessibilityHint="Type to filter movies and shows"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={16} color={COLORS.text.muted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filters: type → sort → genre */}
        {!searchQuery.trim() && tvLevel === 'shows' && (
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
          <EmptyState
            style={styles.emptyState}
            icon={showFavoritesOnly ? 'star-outline' : query ? 'search-outline' : 'albums-outline'}
            title={showFavoritesOnly ? 'No favorites yet' : query ? 'No results' : (filterGenre || filterMediaType !== 'all' || rewatchesOnly) ? (rewatchesOnly && !filterGenre && filterMediaType === 'all' ? 'No rewatches yet' : 'Nothing matches these filters') : 'Nothing logged yet'}
            message={showFavoritesOnly
              ? 'Star movies and episodes to collect them here.'
              : query
                ? `No movies or shows matching "${searchQuery.trim()}".`
                : (filterGenre || filterMediaType !== 'all' || rewatchesOnly)
                  ? (rewatchesOnly && !filterGenre && filterMediaType === 'all'
                    ? 'Open a movie or episode you have logged and tap Rewatch to count another watch.'
                    : 'Try another type or genre.')
                  : 'Movies and episodes you log will appear here, newest first.'}
            actionLabel={!showFavoritesOnly && !query && !filterGenre && filterMediaType === 'all' && !rewatchesOnly && onNavigateToExplore ? 'Browse Explore' : (filterGenre || filterMediaType !== 'all' || rewatchesOnly) && !query ? 'Clear filters' : undefined}
            actionIcon={(filterGenre || filterMediaType !== 'all' || rewatchesOnly) ? 'close-circle-outline' : 'compass-outline'}
            onAction={(filterGenre || filterMediaType !== 'all' || rewatchesOnly)
              ? () => { setFilterGenre(null); setFilterMediaType('all'); setRewatchesOnly(false); }
              : onNavigateToExplore}
          />
        ) : (
          <FlatList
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
