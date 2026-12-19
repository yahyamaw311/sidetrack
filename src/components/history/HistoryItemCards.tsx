import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, SPACING } from '../../constants/theme';
import { SwipeableRow } from '../SwipeableRow';
import { FadeImage } from '../FadeImage';
import { tmdbService } from '../../services/tmdbService';
import { WatchedMovie, WatchedEpisode } from '../../types';
import { ShowGroup } from '../../hooks/useHistoryData';
import { tvStyles } from '../../screens/HistoryScreen.styles';
import { RewatchBadge } from '../ui/primitives';
import { formatRuntime, formatShortDate, joinMeta, yearOf } from '../../utils/format';

const renderHalfStars = (rating: number) => {
  const stars = [];
  for (let i = 1; i <= 5; i++) {
    if (rating >= i) {
      stars.push(<Ionicons key={i} name="star" size={12} color={COLORS.primary} />);
    } else if (rating >= i - 0.5) {
      stars.push(<Ionicons key={i} name="star-half" size={12} color={COLORS.primary} />);
    } else {
      stars.push(<Ionicons key={i} name="star-outline" size={12} color={COLORS.text.muted} />);
    }
  }
  return stars;
};

interface HistoryMovieRowProps {
  item: WatchedMovie;
  onSelectMovie?: (id: number) => void;
  onRemoveMovie: (logId: string) => unknown;
  favoriteMovieIds: Set<number>;
  isLoading?: boolean;
}

export const HistoryMovieRow = React.memo<HistoryMovieRowProps>(({ item, onSelectMovie, onRemoveMovie, favoriteMovieIds, isLoading }) => (
  <SwipeableRow onDelete={() => onRemoveMovie(item.logId)} isLoading={isLoading} itemLabel={item.title}>
    <TouchableOpacity
      style={tvStyles.showCard}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onSelectMovie?.(item.movieId);
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}${item.rewatch ? ', rewatch' : ''}, rated ${item.rating !== null ? item.rating.toFixed(1) : 'unrated'}, watched ${formatShortDate(item.watchedDate)}`}
      accessibilityHint="Double tap to view details, swipe left to delete"
    >
      {item.posterPath ? (
        <FadeImage
          source={tmdbService.getImageSource(item.posterPath)}
          style={tvStyles.showPoster}
        />
      ) : (
        <View style={[tvStyles.showPoster, tvStyles.posterPlaceholder]}>
          <Ionicons name="film-outline" size={20} color={COLORS.text.muted} />
        </View>
      )}

      <View style={tvStyles.showInfo}>
        <Text style={tvStyles.showName} numberOfLines={1}>{item.title}</Text>
        <Text style={tvStyles.showMeta}>
          {joinMeta(yearOf(item.releaseDate), formatRuntime(item.runtime)) || 'Movie'}
        </Text>
        <View style={tvStyles.showBottomRow}>
          {item.rewatch && <RewatchBadge />}
          {item.rating !== null && (
            <View style={tvStyles.avgRatingWrap}>
              <Ionicons name="star" size={11} color={COLORS.primary} />
              <Text style={tvStyles.avgRatingText}>{item.rating.toFixed(1)}</Text>
            </View>
          )}
          {item.liked && (
            <Ionicons name="heart" size={12} color={COLORS.coral} />
          )}
          {favoriteMovieIds.has(item.movieId) && (
            <Ionicons name="star" size={12} color={COLORS.primary} />
          )}
          <Text style={tvStyles.showDate}>{formatShortDate(item.watchedDate)}</Text>
        </View>
      </View>

      <Ionicons name="chevron-forward" size={16} color={COLORS.text.muted} />
    </TouchableOpacity>
  </SwipeableRow>
));

interface HistoryShowCardProps {
  item: ShowGroup;
  drillIntoShow: (seriesId: number) => void;
}

export const HistoryShowCard = React.memo<HistoryShowCardProps>(({ item, drillIntoShow }) => {
  const ratedEps = item.episodes.filter(ep => ep.rating !== null);
  const avgRating = ratedEps.length > 0
    ? ratedEps.reduce((sum, ep) => sum + (ep.rating || 0), 0) / ratedEps.length
    : 0;
  const totalEps = item.uniqueEpisodeCount;
  const totalSeasons = item.seasons.length;

  return (
    <TouchableOpacity
      style={tvStyles.showCard}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        drillIntoShow(item.seriesId);
      }}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${item.seriesName}, ${totalSeasons} season${totalSeasons !== 1 ? 's' : ''}, ${totalEps} episode${totalEps !== 1 ? 's' : ''}${item.rewatchCount > 0 ? `, ${item.rewatchCount} rewatches` : ''}`}
      accessibilityHint="Double tap to view episodes"
    >
      {item.episodes[0]?.stillPath ? (
        <FadeImage
          source={tmdbService.getImageSource(item.episodes[0].stillPath, 'w300')}
          style={tvStyles.showPoster}
        />
      ) : (
        <View style={[tvStyles.showPoster, tvStyles.posterPlaceholder]}>
          <Ionicons name="tv-outline" size={20} color={COLORS.text.muted} />
        </View>
      )}

      <View style={tvStyles.showInfo}>
        <Text style={tvStyles.showName} numberOfLines={1}>{item.seriesName}</Text>
        <Text style={tvStyles.showMeta}>
          {totalSeasons} season{totalSeasons !== 1 ? 's' : ''} · {totalEps} ep{totalEps !== 1 ? 's' : ''}
          {item.rewatchCount > 0 ? <Text style={{ color: COLORS.rewatch }}> · {item.rewatchCount} rewatch{item.rewatchCount !== 1 ? 'es' : ''}</Text> : null}
        </Text>
        <View style={tvStyles.showBottomRow}>
          {ratedEps.length > 0 && (
            <View style={tvStyles.avgRatingWrap}>
              <Ionicons name="star" size={11} color={COLORS.primary} />
              <Text style={tvStyles.avgRatingText}>{avgRating.toFixed(1)}</Text>
            </View>
          )}
          <Text style={tvStyles.showDate}>{formatShortDate(item.latestDate)}</Text>
        </View>
      </View>

      <Ionicons name="chevron-forward" size={16} color={COLORS.text.muted} />
    </TouchableOpacity>
  );
});

interface HistoryEpisodeRowProps {
  item: WatchedEpisode;
  onRemoveEpisode: (logId: string) => unknown;
  openEpisodeEdit: (item: WatchedEpisode) => void;
  favoriteEpisodeIds: Set<number>;
  isLoading?: boolean;
}

export const HistoryEpisodeRow = React.memo<HistoryEpisodeRowProps>(({ item, onRemoveEpisode, openEpisodeEdit, favoriteEpisodeIds, isLoading }) => {
  return (
    <SwipeableRow onDelete={() => onRemoveEpisode(item.logId)} height={64} isLoading={isLoading} itemLabel={`season ${item.seasonNumber} episode ${item.episodeNumber}`}>
      <TouchableOpacity
        style={tvStyles.episodeRow}
        activeOpacity={0.7}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          openEpisodeEdit(item);
        }}
        accessibilityRole="button"
        accessibilityLabel={`S${item.seasonNumber}E${item.episodeNumber}, ${item.episodeName || `Episode ${item.episodeNumber}`}${item.rewatch ? ', rewatch' : ''}, ${item.rating !== null ? `rated ${item.rating}` : 'not rated'}`}
        accessibilityHint="Double tap to edit, swipe left to delete"
      >
        <View style={tvStyles.epNumberWrap}>
          <Text style={tvStyles.epNumber}>{item.episodeNumber}</Text>
        </View>

        {item.stillPath ? (
          <FadeImage
            source={tmdbService.getImageSource(item.stillPath, 'w300')}
            style={tvStyles.epStill}
          />
        ) : (
          <View style={[tvStyles.epStill, tvStyles.epStillPlaceholder]}>
            <Ionicons name="image-outline" size={16} color={COLORS.text.muted} />
          </View>
        )}

        <View style={tvStyles.epInfo}>
          <Text style={tvStyles.epTitle} numberOfLines={1}>
            S{item.seasonNumber}E{item.episodeNumber} · {item.episodeName || `Episode ${item.episodeNumber}`}
          </Text>
          <View style={tvStyles.epMetaRow}>
            {item.rewatch && <RewatchBadge compact />}
            {item.rating !== null ? (
              <View style={tvStyles.starsRow}>
                {renderHalfStars(item.rating)}
              </View>
            ) : (
              <Text style={tvStyles.epMetaText}>Not rated</Text>
            )}
            <Text style={tvStyles.epDateText}>{formatShortDate(item.watchedDate)}</Text>
          </View>
        </View>

        {item.liked && (
          <Ionicons name="heart" size={14} color={COLORS.coral} style={{ marginLeft: SPACING.xs }} />
        )}
        {favoriteEpisodeIds.has(item.episodeId) && (
          <Ionicons name="star" size={14} color={COLORS.primary} style={{ marginLeft: SPACING.xs }} />
        )}
      </TouchableOpacity>
    </SwipeableRow>
  );
});
