import React, { useEffect, useState, useRef, useCallback, Suspense, lazy } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ImageBackground, ActivityIndicator, Animated, RefreshControl, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
const YoutubePlayer: any = lazy(() => import('react-native-youtube-iframe'));
import { COLORS, SPACING, BORDER_RADIUS, GRADIENTS, getRatingColor } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { tmdbService } from '../services/tmdbService';
import { DetailTopBar } from '../components/ui/DetailTopBar';
import { LogEntrySheet } from '../components/LogEntrySheet';
import { ActionSheet, ActionSheetConfig } from '../components/ui/ActionSheet';
import { SeasonBrowser } from '../components/SeasonBrowser';
import { Snackbar } from '../components/Snackbar';
import { EpisodeDetailSkeleton } from '../components/episode/EpisodeDetailSkeleton';
import { CreditList } from '../components/CreditList';
import { useEpisodeDetail } from '../hooks/useEpisodeDetail';
import { Episode, SeasonSummary, WatchedEpisode } from '../types';
import { TitleDiary, WatchActions } from '../components/diary/TitleDiary';
import { isLaterWatch } from '../services/logEntries';
import { EpisodeRef } from '../services/progress';
import { formatShowYears, joinMeta } from '../utils/format';
import { styles } from './EpisodeDetail.styles';

interface EpisodeDetailProps {
  route?: { params: { tvId: number } };
  onBack?: () => void;
}

export const EpisodeDetail: React.FC<EpisodeDetailProps> = ({ route, onBack }) => {
  const { tvId } = route?.params || { tvId: 0 };
  const { width, height } = useWindowDimensions();

  const {
    episode,
    show,
    favoriteEpisodeIds,
    isInWatchlist,
    loading,
    refreshing,
    loadError,
    showImdbRating,
    episodeWatchCounts,
    displaySeasons,
    watchedBySeason,
    upNext,
    hasStarted,
    logsForEpisode,
    sheet,
    openLogSheet,
    closeLogSheet,
    handleSubmitLog,
    removeLog,
    snackbar,
    setSnackbar,
    trailerKey,
    loadData,
    selectEpisode,
    toggleWatchlist,
    toggleFavorite,
    markWatched,
    share,
    handleRefresh,
  } = useEpisodeDetail(tvId);

  const [focus, setFocus] = useState<EpisodeRef | null>(null);
  const [actionSheet, setActionSheet] = useState<ActionSheetConfig | null>(null);
  const [trailerExpanded, setTrailerExpanded] = useState(false);
  const [trailerReady, setTrailerReady] = useState(false);
  const [overviewExpanded, setOverviewExpanded] = useState(false);
  const trailerAnim = useRef(new Animated.Value(0)).current;
  const trailerShimmerAnim = useRef(new Animated.Value(0.3)).current;

  // Shimmer pulse for trailer skeleton
  useEffect(() => {
    if (trailerExpanded && !trailerReady) {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(trailerShimmerAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
          Animated.timing(trailerShimmerAnim, { toValue: 0.3, duration: 800, useNativeDriver: true }),
        ])
      );
      loop.start();
      return () => loop.stop();
    }
    return undefined;
  }, [trailerExpanded, trailerReady, trailerShimmerAnim]);

  /** Unwatched → log it. Watched → offer edit / remove of the latest log. */
  const handleEpisodeLogPress = (ep: Episode) => {
    const latest = logsForEpisode(ep.id)[0];
    if (!latest) {
      openLogSheet(ep, 'new');
      return;
    }
    const count = episodeWatchCounts.get(ep.id) ?? 1;
    setActionSheet({
      title: `S${ep.season_number}E${ep.episode_number} · ${ep.name}`,
      message: count > 1 ? `Watched ${count} times` : 'Watched once',
      options: [
        {
          label: 'Log a rewatch',
          description: `Adds watch #${count + 1} — counts again in your log`,
          icon: 'repeat',
          tone: 'rewatch',
          onPress: () => openLogSheet(ep, 'rewatch'),
        },
        { label: 'Edit latest log', icon: 'create-outline', onPress: () => openLogSheet(ep, 'edit', latest) },
        {
          label: count > 1 ? 'Remove latest log' : 'Remove log',
          description: count > 1 ? 'Earlier watches stay in your diary' : undefined,
          icon: 'trash-outline',
          tone: 'destructive',
          onPress: () => { removeLog(latest.logId); },
        },
      ],
    });
  };

  const handleMarkSeason = (season: SeasonSummary, unwatched: Episode[]) => {
    const count = `${unwatched.length} episode${unwatched.length === 1 ? '' : 's'}`;
    setActionSheet({
      title: `Mark ${season.name} as watched?`,
      message: `Logs ${count} without ratings. Episodes you already logged are not changed.`,
      options: [
        { label: 'Watched today', icon: 'today-outline', onPress: () => { markWatched(unwatched, 'now'); } },
        {
          label: 'Watched when they aired',
          description: 'Keeps this year\'s stats and Wrapped accurate',
          icon: 'calendar-outline',
          onPress: () => { markWatched(unwatched, 'aired'); },
        },
      ],
    });
  };

  // Stable render prop: an inline closure re-rendered every SeasonBrowser row.
  const renderEpisodeExtras = useCallback((ep: Episode) => {
    const logs = logsForEpisode(ep.id);
    const isFavorite = favoriteEpisodeIds.has(ep.id);
    return (
      <>
        <WatchActions
          watchCount={logs.length}
          onLog={() => openLogSheet(ep, 'new')}
          onEditLatest={() => openLogSheet(ep, 'edit')}
          onRewatch={() => openLogSheet(ep, 'rewatch')}
        />
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionButton, isFavorite && styles.actionButtonActive]}
            onPress={() => toggleFavorite(ep)}
            accessibilityRole="button"
            accessibilityState={{ selected: isFavorite }}
            accessibilityLabel={isFavorite ? 'Remove episode from favorites' : 'Add episode to favorites'}
          >
            <Ionicons
              name={isFavorite ? 'star' : 'star-outline'}
              size={18}
              color={isFavorite ? COLORS.primary : COLORS.text.primary}
            />
            <Text style={[styles.actionText, isFavorite && styles.actionTextActive]}>
              {isFavorite ? 'Favorite episode' : 'Add to favorites'}
            </Text>
          </TouchableOpacity>
        </View>
        <TitleDiary title="Episode diary" entries={logs} onEdit={e => openLogSheet(ep, 'edit', e as WatchedEpisode)} />
      </>
    );
  }, [logsForEpisode, openLogSheet, favoriteEpisodeIds, toggleFavorite]);

  if (loading) {
    return <EpisodeDetailSkeleton onBack={onBack} />;
  }

  if (loadError || !show) {
    return (
      <View style={styles.container}>
        <View style={styles.centered}>
          <Ionicons name="cloud-offline-outline" size={40} color={COLORS.text.muted} />
          <Text style={styles.loadingText}>Failed to load show</Text>
          <TouchableOpacity onPress={() => loadData()} style={styles.retryButton} accessibilityRole="button" accessibilityLabel="Retry loading show">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
        <DetailTopBar onBack={onBack} />
      </View>
    );
  }

  const scoreText = showImdbRating ?? (show.vote_average > 0 ? show.vote_average.toFixed(1) : null);

  return (
    <View style={styles.container}>
      <SeasonBrowser
        tvId={tvId}
        displaySeasons={displaySeasons}
        selectedEpisodeId={episode?.id ?? null}
        episodeWatchCounts={episodeWatchCounts}
        watchedBySeason={watchedBySeason}
        focus={focus}
        onSelectEpisode={selectEpisode}
        onEpisodeLogPress={handleEpisodeLogPress}
        onMarkSeason={handleMarkSeason}
        renderEpisodeExtras={renderEpisodeExtras}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
            progressBackgroundColor={COLORS.card}
          />
        }
        ListHeaderComponent={
          <>
            {/* Full-bleed backdrop */}
            <ImageBackground
              source={tmdbService.getImageSource(show.backdrop_path || show.poster_path, 'w780')}
              style={[styles.backdrop, { height: height * CONFIG.LAYOUT.BACKDROP_HEIGHT_RATIO_LOW }]}
            >
              <LinearGradient
                colors={GRADIENTS.backdrop}
                locations={[0, 0.6, 1]}
                style={styles.backdropGradient}
              />
            </ImageBackground>

            {/* Content */}
            <View style={styles.content}>
              {/* Title */}
              <Text style={styles.title}>{show.name}</Text>

              {/* Meta line */}
              <View style={styles.metaRow}>
                <Text style={styles.metaText}>
                  {joinMeta(
                    formatShowYears(show.first_air_date, show.last_air_date, show.status),
                    show.number_of_seasons > 0 && `${show.number_of_seasons} ${show.number_of_seasons === 1 ? 'Season' : 'Seasons'}`,
                  )}
                </Text>
                {showImdbRating && (
                  <>
                    <View style={styles.metaDot} />
                    <View style={styles.imdbRow}>
                      <Ionicons name="star" size={12} color={COLORS.imdb} />
                      <Text style={styles.imdbText}>{showImdbRating}</Text>
                    </View>
                  </>
                )}
              </View>

              {/* Genres */}
              <View style={styles.genreRow}>
                {show.genres.slice(0, 3).map(g => (
                  <View key={g.id} style={styles.genreTag}>
                    <Text style={styles.genreText}>{g.name}</Text>
                  </View>
                ))}
              </View>

              {/* Action Buttons */}
              <View style={styles.actionRow}>
                <TouchableOpacity
                  style={[styles.actionButton, isInWatchlist && styles.actionButtonActive]}
                  onPress={toggleWatchlist}
                  accessibilityRole="button"
                  accessibilityLabel={isInWatchlist ? 'Remove from Watchlist' : 'Add to Watchlist'}
                >
                  <Ionicons
                    name={isInWatchlist ? "bookmark" : "bookmark-outline"}
                    size={18}
                    color={isInWatchlist ? COLORS.primary : COLORS.text.primary}
                  />
                  <Text style={[styles.actionText, isInWatchlist && styles.actionTextActive]}>
                    {isInWatchlist ? 'In Watchlist' : 'Watchlist'}
                  </Text>
                </TouchableOpacity>

                {upNext ? (
                  <TouchableOpacity
                    style={styles.actionButton}
                    onPress={() => setFocus({ ...upNext })}
                    accessibilityRole="button"
                    accessibilityLabel={`${hasStarted ? 'Continue with' : 'Start with'} season ${upNext.season} episode ${upNext.episode}`}
                  >
                    <Ionicons name="play" size={16} color={COLORS.teal} />
                    <Text style={styles.actionText}>
                      {hasStarted ? 'Up next' : 'Start'} · S{upNext.season}E{upNext.episode}
                    </Text>
                  </TouchableOpacity>
                ) : hasStarted ? (
                  <View style={[styles.actionButton, styles.caughtUp]}>
                    <Ionicons name="checkmark-circle" size={18} color={COLORS.teal} />
                    <Text style={[styles.actionText, { color: COLORS.teal }]}>All caught up</Text>
                  </View>
                ) : null}

              </View>

              {/* Divider */}
              <View style={styles.divider} />

              {/* Overview */}
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>OVERVIEW</Text>
                <Text style={styles.overview} numberOfLines={overviewExpanded ? undefined : 4}>{show.overview || 'No overview available.'}</Text>
                {(show.overview || '').length > 200 && (
                  <TouchableOpacity onPress={() => setOverviewExpanded(!overviewExpanded)} activeOpacity={0.7}>
                    <Text style={styles.readMore}>{overviewExpanded ? 'Read less' : 'Read more'}</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* Credits */}
              {show.credits ? (
                <CreditList 
                  cast={show.credits.cast} 
                  crew={show.credits.crew}
                />
              ) : null}

              {/* Show Info */}
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>ABOUT THE SHOW</Text>
                <View style={styles.showInfoRow}>
                  <View style={styles.showInfoItem}>
                    <Text style={styles.showInfoValue}>{show.number_of_seasons}</Text>
                    <Text style={styles.showInfoLabel}>Seasons</Text>
                  </View>
                  <View style={styles.showInfoDivider} />
                  <View style={styles.showInfoItem}>
                    <Text style={[styles.showInfoValue, scoreText ? { color: getRatingColor(Number(scoreText)) } : null]}>
                      {scoreText ?? '–'}
                    </Text>
                    <Text style={styles.showInfoLabel}>{showImdbRating ? 'IMDb' : 'Rating'}</Text>
                  </View>
                  <View style={styles.showInfoDivider} />
                  {trailerKey ? (
                    <TouchableOpacity style={styles.showInfoItem} onPress={() => {
                      const toValue = trailerExpanded ? 0 : 1;
                      if (trailerExpanded) setTrailerReady(false);
                      setTrailerExpanded(!trailerExpanded);
                      Animated.spring(trailerAnim, {
                        toValue,
                        damping: 18,
                        stiffness: 140,
                        useNativeDriver: false,
                      }).start();
                    }} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={trailerExpanded ? 'Close trailer' : 'Play trailer'}>
                      <Ionicons name="logo-youtube" size={24} color={COLORS.youtube} />
                      <Text style={styles.showInfoLabel}>{trailerExpanded ? 'Close' : 'Trailer'}</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.showInfoItem}>
                      <View style={[styles.statusDot, show.status === 'Ended' && styles.statusEnded]} />
                      <Text style={styles.showInfoLabel}>{show.status}</Text>
                    </View>
                  )}
                </View>

                {/* Animated Trailer Player */}
                <Animated.View style={{
                  height: trailerAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, width * 0.52],
                  }),
                  opacity: trailerAnim,
                  overflow: 'hidden',
                  borderRadius: BORDER_RADIUS.m,
                  marginTop: trailerAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0, SPACING.m],
                  }),
                }}>
                  {/* Shimmer skeleton while loading */}
                  {trailerExpanded && !trailerReady && (
                    <Animated.View style={{
                      ...StyleSheet.absoluteFillObject,
                      backgroundColor: COLORS.card,
                      opacity: trailerShimmerAnim,
                      borderRadius: BORDER_RADIUS.m,
                      justifyContent: 'center',
                      alignItems: 'center',
                      zIndex: 2,
                    }}>
                      <Ionicons name="logo-youtube" size={40} color={COLORS.text.muted} />
                    </Animated.View>
                  )}
                  {trailerExpanded && (
                    <Suspense fallback={<View style={{ justifyContent: 'center', height: width * 0.52 }}><ActivityIndicator size="large" color={COLORS.primary} /></View>}>
                      <YoutubePlayer
                        height={width * 0.52}
                        videoId={trailerKey}
                        play={trailerExpanded}
                        onReady={() => setTrailerReady(true)}
                        webViewProps={{ allowsInlineMediaPlayback: true }}
                      />
                    </Suspense>
                  )}
                </Animated.View>
              </View>

              {/* Divider */}
              <View style={styles.divider} />
            </View>
          </>
        }
      />

      <DetailTopBar onBack={onBack} onShare={share} />

      {/* Watched Episode Modal */}
      <LogEntrySheet
        visible={!!sheet}
        mode={sheet?.mode ?? 'new'}
        entry={sheet?.entry ?? null}
        watchCount={sheet ? (episodeWatchCounts.get(sheet.episode.id) ?? 0) : 0}
        subject={sheet ? {
          title: `${show.name} · S${sheet.episode.season_number}E${sheet.episode.episode_number}`,
          subtitle: sheet.episode.name,
          imagePath: sheet.episode.still_path,
          kind: 'episode',
        } : null}
        onClose={closeLogSheet}
        onSubmit={handleSubmitLog}
        onDelete={sheet?.entry ? () => removeLog(sheet.entry!.logId) : undefined}
        rewatchLocked={!!sheet?.entry && isLaterWatch(sheet.entry, logsForEpisode(sheet.episode.id))}
      />
      <ActionSheet config={actionSheet} onClose={() => setActionSheet(null)} />
      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </View>
  );
};