import React, { Suspense, lazy, useState, useCallback } from 'react';
import { View, Text, ScrollView, TouchableOpacity, ImageBackground, ActivityIndicator, RefreshControl, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
const YoutubePlayer: any = lazy(() => import('react-native-youtube-iframe'));
import { COLORS, GRADIENTS, getRatingColor } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { tmdbService } from '../services/tmdbService';
import { Snackbar } from '../components/Snackbar';
import { DetailTopBar } from '../components/ui/DetailTopBar';
import { LogEntrySheet } from '../components/LogEntrySheet';
import { TitleDiary, WatchActions } from '../components/diary/TitleDiary';
import { isLaterWatch } from '../services/logEntries';
import { WatchedMovie } from '../types';
import { FadeImage } from '../components/FadeImage';
import { CreditList } from '../components/CreditList';
import { useMovieDetail } from '../hooks/useMovieDetail';
import { MovieDetailSkeleton } from '../components/movie/MovieDetailSkeleton';
import { formatRuntime, joinMeta, yearOf } from '../utils/format';
import { styles } from './MovieDetail.styles';

interface MovieDetailProps {
  route?: { params: { movieId: number } };
  onBack?: () => void;
}

export const MovieDetail: React.FC<MovieDetailProps> = ({ route, onBack }) => {
  const { movieId } = route?.params || { movieId: 0 };
  const { width, height } = useWindowDimensions();

  const {
    movie,
    loading,
    refreshing,
    handleRefresh,
    loadError,
    isFavorite,
    isInWatchlist,
    imdbRating,
    imdbVotes,
    trailerKey,
    trailerPlaying,
    setTrailerPlaying,
    sheet,
    openLogSheet,
    closeLogSheet,
    handleSubmitLog,
    removeLog,
    watchCount,
    movieLogs,
    snackbar,
    setSnackbar,
    loadData,
    toggleWatchlist,
    toggleFavorite,
    share,
  } = useMovieDetail(movieId);
  const [overviewExpanded, setOverviewExpanded] = useState(false);

  const handlePlayerStateChange = useCallback((state: string) => {
    if (state === 'ended') setTrailerPlaying(false);
  }, [setTrailerPlaying]);

  if (loading) {
    return <MovieDetailSkeleton onBack={onBack} />;
  }

  if (loadError || !movie) {
    return (
      <View style={styles.container}>
        <View style={styles.centered}>
          <Ionicons name="cloud-offline-outline" size={40} color={COLORS.text.muted} />
          <Text style={styles.loadingText}>Failed to load movie</Text>
          <TouchableOpacity onPress={loadData} style={styles.retryButton} accessibilityRole="button" accessibilityLabel="Retry loading movie">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
        <DetailTopBar onBack={onBack} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={COLORS.primary}
            colors={[COLORS.primary]}
            progressBackgroundColor={COLORS.card}
          />
        }
      >
        {/* Full-bleed backdrop */}
        <ImageBackground
          source={tmdbService.getImageSource(movie.backdrop_path || movie.poster_path, 'w780')}
          style={[styles.backdrop, { height: height * CONFIG.LAYOUT.BACKDROP_HEIGHT_RATIO_HIGH }]}
        >
          <LinearGradient
            colors={GRADIENTS.backdrop}
            locations={[0, 0.6, 1]}
            style={styles.backdropGradient}
          />

          {/* Rating badge on backdrop */}
          <View style={styles.backdropRating}>
            {imdbRating ? (
              <View style={styles.imdbBadge}>
                <Text style={styles.imdbLabel}>IMDb</Text>
                <Text style={[styles.imdbScore, { color: getRatingColor(parseFloat(imdbRating)) }]}>
                  {imdbRating}
                </Text>
                {imdbVotes && <Text style={styles.imdbVotes}>{imdbVotes}</Text>}
              </View>
            ) : movie.vote_average > 0 && (
              <View style={[styles.ratingCircle, { borderColor: getRatingColor(movie.vote_average) }]}>
                <Text style={[styles.ratingCircleText, { color: getRatingColor(movie.vote_average) }]}>
                  {movie.vote_average.toFixed(1)}
                </Text>
              </View>
            )}
          </View>
        </ImageBackground>

        {/* Content */}
        <View style={styles.content}>
          <Text style={styles.title}>{movie.title}</Text>

          {/* Meta line */}
          <View style={styles.metaRow}>
            <Text style={styles.metaText}>
              {joinMeta(
                yearOf(movie.release_date),
                formatRuntime(movie.runtime),
                movie.status !== 'Released' && movie.status,
              )}
            </Text>
          </View>

          {/* Genres */}
          <View style={styles.genreRow}>
            {movie.genres.map(g => (
              <View key={g.id} style={styles.genreTag}>
                <Text style={styles.genreText}>{g.name}</Text>
              </View>
            ))}
          </View>

          {/* Log / Watched + explicit Rewatch */}
          <WatchActions
            watchCount={watchCount}
            onLog={() => openLogSheet('new')}
            onEditLatest={() => openLogSheet('edit')}
            onRewatch={() => openLogSheet('rewatch')}
          />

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

            <TouchableOpacity
              style={[styles.actionButton, isFavorite && styles.actionButtonActive]}
              onPress={toggleFavorite}
              accessibilityRole="button"
              accessibilityLabel={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
            >
              <Ionicons
                name={isFavorite ? "star" : "star-outline"}
                size={18}
                color={isFavorite ? COLORS.primary : COLORS.text.primary}
              />
              <Text style={[styles.actionText, isFavorite && styles.actionTextActive]}>
                {isFavorite ? 'Favorited' : 'Favorite'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Every log of this movie (first watch + explicit rewatches) */}
          <TitleDiary entries={movieLogs} onEdit={e => openLogSheet('edit', e as WatchedMovie)} />

          {/* Divider */}
          <View style={styles.divider} />

          {/* Cast & Crew */}
          {movie.credits && (
            <CreditList cast={movie.credits.cast} crew={movie.credits.crew} />
          )}

          {/* Divider */}
          <View style={styles.divider} />

          {/* Overview */}
          <View style={styles.section}>
            <Text style={styles.sectionLabel}>SYNOPSIS</Text>
            <Text style={styles.overview} numberOfLines={overviewExpanded ? undefined : 4}>{movie.overview || 'No overview available.'}</Text>
            {(movie.overview || '').length > 200 && (
              <TouchableOpacity onPress={() => setOverviewExpanded(!overviewExpanded)} activeOpacity={0.7}>
                <Text style={styles.readMore}>{overviewExpanded ? 'Read less' : 'Read more'}</Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Trailer */}
          {trailerKey && (
            <View style={styles.section}>
              <Text style={styles.sectionLabel}>TRAILER</Text>
              {trailerPlaying ? (
                <View style={styles.trailerContainer}>
                  <Suspense fallback={<View style={[styles.trailerContainer, { justifyContent: 'center', height: width * 0.52 }]}><ActivityIndicator size="large" color={COLORS.primary} /></View>}>
                    <YoutubePlayer
                      height={width * 0.52}
                      play={true}
                      videoId={trailerKey}
                      webViewProps={{ allowsInlineMediaPlayback: true }}
                      onChangeState={handlePlayerStateChange}
                    />
                  </Suspense>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.trailerContainer}
                  onPress={() => setTrailerPlaying(true)}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Play trailer"
                >
                  <FadeImage
                    source={{ uri: `https://img.youtube.com/vi/${trailerKey}/hqdefault.jpg` }}
                    style={styles.trailerThumbnail}
                    showSkeleton={false}
                  />
                  <View style={styles.trailerPlayOverlay}>
                    <View style={styles.trailerPlayButton}>
                      <Ionicons name="play" size={28} color={COLORS.text.primary} style={{ marginLeft: 3 }} />
                    </View>
                  </View>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <DetailTopBar onBack={onBack} onShare={share} />

      {/* Log / Rate Modal */}
      <LogEntrySheet
        visible={!!sheet}
        mode={sheet?.mode ?? 'new'}
        entry={sheet?.entry ?? null}
        watchCount={watchCount}
        subject={{
          title: movie.title,
          subtitle: joinMeta(yearOf(movie.release_date), formatRuntime(movie.runtime)),
          imagePath: movie.poster_path,
          kind: 'movie',
        }}
        onClose={closeLogSheet}
        onSubmit={handleSubmitLog}
        onDelete={sheet?.entry ? () => removeLog(sheet.entry!.logId) : undefined}
        rewatchLocked={!!sheet?.entry && isLaterWatch(sheet.entry, movieLogs)}
      />

      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </View>
  );
};
