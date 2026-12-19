import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, LayoutAnimation, FlatList, RefreshControlProps } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, LETTER_SPACING, getRatingColor } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { tmdbService } from '../services/tmdbService';
import { DetailCache } from '../services/DetailCache';
import { EpisodeRef } from '../services/progress';
import { unwatchedAired } from '../services/seasonLogs';
import { Episode, SeasonSummary } from '../types';
import { FadeImage } from './FadeImage';
import { useAppStore } from '../store/appStore';
import { formatAirDate, formatRuntime, joinMeta } from '../utils/format';

/** Keeps a focused row clear of the fixed back button. */
const FOCUS_TOP_OFFSET = 110;

type ImdbRatings = Record<number, { imdbRating: string; imdbVotes: string }>;

type Row =
    | { type: 'TITLE' }
    | { type: 'SEASON'; item: SeasonSummary }
    | { type: 'EPISODE'; item: Episode };

interface SeasonBrowserProps {
    tvId: number;
    displaySeasons: SeasonSummary[];
    selectedEpisodeId: number | null;
    /** episodeId -> times watched (1 + explicit rewatches). */
    episodeWatchCounts: Map<number, number>;
    /** Season number -> distinct episodes watched. */
    watchedBySeason: Map<number, number>;
    /** Open this episode and scroll to it. Pass a new object to do it again. */
    focus: EpisodeRef | null;
    onSelectEpisode: (ep: Episode) => void;
    /** The log button of an episode was pressed; the screen decides what to offer. */
    onEpisodeLogPress: (ep: Episode) => void;
    /** Offer to log these (aired, unwatched) episodes of a season in one go. */
    onMarkSeason: (season: SeasonSummary, unwatched: Episode[]) => void;
    /** Extra content for an expanded episode (e.g. its watch actions + diary). */
    renderEpisodeExtras?: (ep: Episode) => React.ReactNode;
    ListHeaderComponent?: React.ReactElement;
    refreshControl?: React.ReactElement<RefreshControlProps>;
}

const SeasonBrowserComponent: React.FC<SeasonBrowserProps> = ({
    tvId,
    displaySeasons,
    selectedEpisodeId,
    episodeWatchCounts,
    watchedBySeason,
    focus,
    onSelectEpisode,
    onEpisodeLogPress,
    onMarkSeason,
    renderEpisodeExtras,
    ListHeaderComponent,
    refreshControl,
}) => {
    const isOffline = useAppStore(s => s.isOffline);
    const [expandedSeason, setExpandedSeason] = useState<number | null>(null);
    const [expandedEpisodeId, setExpandedEpisodeId] = useState<number | null>(null);

    // Keyed by season, so switching quickly between seasons can't mix up responses.
    const { data: episodes, isFetching, isError, refetch } = useQuery({
        queryKey: ['tv', tvId, 'season', expandedSeason],
        queryFn: async () => {
            let data = null;
            if (!useAppStore.getState().isOffline) {
                data = await tmdbService.getSeasonDetails(tvId, expandedSeason!);
            }
            if (data) DetailCache.cacheSeasonDetail(tvId, expandedSeason!, data);
            else data = await DetailCache.getCachedSeasonDetail(tvId, expandedSeason!);
            if (!data) throw new Error('Season unavailable');
            return data.episodes ?? [];
        },
        enabled: expandedSeason !== null,
        retry: false,
    });

    // Optional extra: rows show the TMDB score until (and unless) these arrive.
    const { data: imdbRatings } = useQuery({
        queryKey: ['imdbSeason', tvId, expandedSeason],
        queryFn: async () => {
            const ratings: ImdbRatings = {};
            await Promise.all(episodes!.map(async (ep) => {
                const result = await tmdbService.getIMDbEpisodeRating(tvId, ep.season_number, ep.episode_number);
                if (result) ratings[ep.episode_number] = result;
            }));
            return ratings;
        },
        enabled: expandedSeason !== null && !!episodes?.length,
    });

    const toggleSeason = useCallback((seasonNumber: number) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedEpisodeId(null);
        setExpandedSeason(prev => (prev === seasonNumber ? null : seasonNumber));
    }, []);

    const toggleEpisodeExpand = useCallback((ep: Episode) => {
        LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
        setExpandedEpisodeId(prev => (prev === ep.id ? null : ep.id));
        onSelectEpisode(ep);
    }, [onSelectEpisode]);

    const listData = useMemo(() => {
        const rows: Row[] = [{ type: 'TITLE' }];
        for (const season of displaySeasons) {
            rows.push({ type: 'SEASON', item: season });
            if (season.season_number !== expandedSeason) continue;
            for (const ep of episodes ?? []) rows.push({ type: 'EPISODE', item: ep });
        }
        return rows;
    }, [displaySeasons, expandedSeason, episodes]);

    // ── Jump to an episode: open its season, wait for the episodes, then scroll ──
    const listRef = useRef<FlatList<Row>>(null);
    const pendingFocus = useRef<EpisodeRef | null>(null);
    const scrollRetries = useRef(0);

    useEffect(() => {
        if (!focus) return;
        pendingFocus.current = focus;
        setExpandedSeason(focus.season);
    }, [focus]);

    useEffect(() => {
        const target = pendingFocus.current;
        if (!target || !episodes || expandedSeason !== target.season) return;
        pendingFocus.current = null;
        const ep = episodes.find(e => e.episode_number === target.episode);
        // Some shows number episodes across seasons: then just show the season.
        if (ep) {
            setExpandedEpisodeId(ep.id);
            onSelectEpisode(ep);
        }
        const index = listData.findIndex(row => (ep
            ? row.type === 'EPISODE' && row.item.id === ep.id
            : row.type === 'SEASON' && row.item.season_number === target.season));
        if (index < 0) return;
        scrollRetries.current = 0;
        // After the rows have rendered. Not cancelled on re-render: expanding the row causes one.
        setTimeout(() => {
            listRef.current?.scrollToIndex({ index, viewOffset: FOCUS_TOP_OFFSET, animated: true });
        }, 50);
    }, [focus, episodes, expandedSeason, listData, onSelectEpisode]);

    /** Rows have different heights, so far-away ones must be approached in steps. */
    const handleScrollToIndexFailed = useCallback((info: { index: number; averageItemLength: number }) => {
        if (scrollRetries.current++ > 5) return;
        listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
        setTimeout(() => {
            listRef.current?.scrollToIndex({ index: info.index, viewOffset: FOCUS_TOP_OFFSET, animated: true });
        }, 80);
    }, []);

    const unwatched = useMemo(
        () => unwatchedAired(episodes ?? [], id => episodeWatchCounts.has(id)),
        [episodes, episodeWatchCounts],
    );

    const renderItem = useCallback(({ item }: { item: Row }) => {
        if (item.type === 'TITLE') {
            return <Text style={[styles.sectionLabel, { marginTop: SPACING.m, paddingHorizontal: SPACING.m }]}>SEASONS & EPISODES</Text>;
        }

        if (item.type === 'SEASON') {
            const season = item.item;
            const isExpanded = expandedSeason === season.season_number;
            const isLoading = isExpanded && isFetching && !episodes;
            const failed = isExpanded && isError && !isFetching;
            const watched = Math.min(watchedBySeason.get(season.season_number) ?? 0, season.episode_count);
            const complete = watched > 0 && watched === season.episode_count;
            return (
                <View style={[styles.seasonBlock, { marginHorizontal: SPACING.m }]}>
                    <TouchableOpacity
                        style={styles.seasonHeader}
                        onPress={() => toggleSeason(season.season_number)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`${season.name}, ${season.episode_count} episode${season.episode_count !== 1 ? 's' : ''}${watched > 0 ? `, ${watched} watched` : ''}`}
                        accessibilityHint={isExpanded ? 'Double tap to collapse' : 'Double tap to expand'}
                        accessibilityState={{ expanded: isExpanded }}
                    >
                        <View style={styles.seasonHeaderLeft}>
                            <Text style={styles.seasonTitle}>{season.name}</Text>
                            <Text style={styles.seasonMeta}>
                                {season.episode_count} episode{season.episode_count !== 1 ? 's' : ''}
                                {season.air_date ? ` · ${season.air_date.split('-')[0]}` : ''}
                            </Text>
                        </View>
                        {complete ? (
                            <Ionicons name="checkmark-circle" size={18} color={COLORS.teal} />
                        ) : watched > 0 ? (
                            <Text style={styles.seasonProgress}>{watched}/{season.episode_count}</Text>
                        ) : null}
                        <View style={styles.seasonChevron}>
                            {isLoading ? (
                                <ActivityIndicator size="small" color={COLORS.primary} />
                            ) : (
                                <Ionicons
                                    name={isExpanded ? "chevron-up" : "chevron-down"}
                                    size={18}
                                    color={COLORS.text.muted}
                                />
                            )}
                        </View>
                    </TouchableOpacity>
                    {/* Offline/error banner: shown when we expanded but couldn't load episodes */}
                    {watched > 0 && !complete && (
                        <View style={styles.progressTrack}>
                            <View style={[styles.progressFill, { width: `${(watched / season.episode_count) * 100}%` }]} />
                        </View>
                    )}
                    {isExpanded && unwatched.length > 0 && (
                        <TouchableOpacity
                            style={styles.markSeason}
                            onPress={() => onMarkSeason(season, unwatched)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                            accessibilityLabel={`Mark ${watched > 0 ? 'the rest of ' : ''}${season.name} as watched`}
                        >
                            <Ionicons name="checkmark-done" size={16} color={COLORS.teal} />
                            <Text style={styles.markSeasonText}>
                                {watched > 0 ? `Mark remaining ${unwatched.length} as watched` : 'Mark season as watched'}
                            </Text>
                        </TouchableOpacity>
                    )}
                    {failed && (
                        <View style={styles.offlineBanner} accessibilityLiveRegion="polite">
                            <Ionicons name={isOffline ? 'cloud-offline-outline' : 'alert-circle-outline'} size={14} color={COLORS.text.muted} />
                            <Text style={styles.offlineBannerText}>
                                {isOffline ? "You're offline and this season isn't saved" : "Couldn't load episodes"}
                            </Text>
                            <TouchableOpacity
                                onPress={() => refetch()}
                                hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                                accessibilityRole="button"
                                accessibilityLabel={`Retry loading ${season.name}`}
                            >
                                <Text style={styles.retryText}>Retry</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                    {isExpanded && episodes?.length === 0 && (
                        <View style={styles.offlineBanner}>
                            <Text style={styles.offlineBannerText}>No episodes announced yet</Text>
                        </View>
                    )}
                </View>
            );
        }

        if (item.type === 'EPISODE') {
            const ep = item.item;
            const isSelected = selectedEpisodeId === ep.id;
            const isEpExpanded = expandedEpisodeId === ep.id;
            const epImdb = imdbRatings?.[ep.episode_number];
            const rating = epImdb?.imdbRating ?? (ep.vote_average > 0 ? ep.vote_average.toFixed(1) : null);
            const ratingColor = getRatingColor(Number(rating));
            const votes = epImdb ? epImdb.imdbVotes : ep.vote_count?.toLocaleString('en-US');

            return (
                <View style={[styles.episodeRow, { marginHorizontal: SPACING.m }, isSelected && styles.episodeRowActive]}>
                    <TouchableOpacity
                        style={styles.epTouchArea}
                        onPress={() => toggleEpisodeExpand(ep)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={`Episode ${ep.episode_number}, ${ep.name}`}
                        accessibilityState={{ expanded: isEpExpanded }}
                    >
                        <View style={styles.epTopRow}>
                            <View style={styles.episodeNumberWrap}>
                                <Text style={[styles.episodeNumber, isSelected && styles.episodeNumberActive]}>
                                    {ep.episode_number}
                                </Text>
                            </View>
                            {!isEpExpanded && (
                                ep.still_path ? (
                                    <FadeImage
                                        source={tmdbService.getImageSource(ep.still_path, 'w300')}
                                        style={styles.episodeThumb}
                                    />
                                ) : (
                                    <View style={[styles.episodeThumb, styles.episodeThumbPlaceholder]}>
                                        <Ionicons name="image-outline" size={16} color={COLORS.text.muted} />
                                    </View>
                                )
                            )}
                            <View style={styles.episodeInfo}>
                                <Text style={[styles.episodeTitle, isSelected && styles.episodeTitleActive]} numberOfLines={isEpExpanded ? undefined : 2}>
                                    {ep.name}
                                </Text>
                                {!isEpExpanded && (
                                    <View style={styles.episodeMetaRow}>
                                        {rating && (
                                            <View style={styles.episodeRatingRow}>
                                                <Ionicons name="star" size={10} color={ratingColor} />
                                                <Text style={[styles.episodeMetaText, { color: ratingColor }]}>{rating}</Text>
                                            </View>
                                        )}
                                        <Text style={styles.episodeMetaText}>
                                            {joinMeta(formatAirDate(ep.air_date), formatRuntime(ep.runtime))}
                                        </Text>
                                    </View>
                                )}
                            </View>
                            <Ionicons
                                name={isEpExpanded ? "chevron-up" : "chevron-down"}
                                size={14}
                                color={COLORS.text.muted}
                                style={{ marginLeft: 2 }}
                            />
                        </View>
                    </TouchableOpacity>
                    {(() => {
                        const count = episodeWatchCounts.get(ep.id) ?? 0;
                        const watched = count > 0;
                        return (
                            <TouchableOpacity
                                style={[
                                    styles.epWatchButton,
                                    watched && styles.epWatchButtonDone,
                                    count > 1 && styles.epWatchButtonRewatched,
                                ]}
                                onPress={() => onEpisodeLogPress(ep)}
                                activeOpacity={0.7}
                                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                accessibilityRole="button"
                                accessibilityLabel={watched
                                    ? `Episode ${ep.episode_number} watched${count > 1 ? ` ${count} times` : ''}, double tap for options`
                                    : `Mark episode ${ep.episode_number} as watched`}
                            >
                                {count > 1 ? (
                                    <Text style={styles.epWatchCount}>{count}×</Text>
                                ) : (
                                    <Ionicons
                                        name={watched ? 'checkmark' : 'add'}
                                        size={17}
                                        color={watched ? COLORS.teal : COLORS.text.muted}
                                    />
                                )}
                            </TouchableOpacity>
                        );
                    })()}
                    {isEpExpanded && (
                        <View style={styles.epExpandedWrap}>
                            {ep.still_path && (
                                <FadeImage
                                    source={tmdbService.getImageSource(ep.still_path, 'w780')}
                                    style={styles.epExpandedImage}
                                />
                            )}
                            <View style={styles.epExpandedStats}>
                                {rating && (
                                    <View style={styles.epStatItem}>
                                        <Ionicons name="star" size={14} color={ratingColor} />
                                        <Text style={[styles.epStatValue, { color: ratingColor }]}>{rating}</Text>
                                        {votes ? <Text style={styles.epStatLabel}>({votes})</Text> : null}
                                    </View>
                                )}
                                {ep.runtime ? (
                                    <View style={styles.epStatItem}>
                                        <Ionicons name="time-outline" size={13} color={COLORS.text.muted} />
                                        <Text style={styles.epStatLabel}>{formatRuntime(ep.runtime)}</Text>
                                    </View>
                                ) : null}
                                {ep.air_date ? (
                                    <View style={styles.epStatItem}>
                                        <Ionicons name="calendar-outline" size={13} color={COLORS.text.muted} />
                                        <Text style={styles.epStatLabel}>{formatAirDate(ep.air_date)}</Text>
                                    </View>
                                ) : null}
                            </View>
                            {ep.overview ? <Text style={styles.epExpandedOverview}>{ep.overview}</Text> : null}
                            {renderEpisodeExtras ? <View style={styles.epExtras}>{renderEpisodeExtras(ep)}</View> : null}
                        </View>
                    )}
                </View>
            );
        }

        return null;
    }, [
        expandedSeason, toggleSeason, episodes, isFetching, isError, refetch, isOffline,
        selectedEpisodeId, expandedEpisodeId, toggleEpisodeExpand,
        imdbRatings, episodeWatchCounts, watchedBySeason, unwatched, onMarkSeason, onEpisodeLogPress, renderEpisodeExtras,
    ]);

    return (
        <FlatList
            ref={listRef}
            onScrollToIndexFailed={handleScrollToIndexFailed}
            data={listData}
            keyExtractor={(item) => item.type === 'TITLE' ? 'title' : `${item.type}-${item.item.id}`}
            ListHeaderComponent={ListHeaderComponent}
            refreshControl={refreshControl}
            contentContainerStyle={{ paddingBottom: CONFIG.LAYOUT.TAB_BAR_FULL_HEIGHT }}
            showsVerticalScrollIndicator={false}
            renderItem={renderItem}
        />
    );
};

export const SeasonBrowser = React.memo(SeasonBrowserComponent);

const styles = StyleSheet.create({
    sectionLabel: {
        color: COLORS.text.muted,
        fontFamily: FONTS.mono,
        fontSize: 11,
        letterSpacing: LETTER_SPACING.widest,
        marginBottom: SPACING.s,
    },
    seasonBlock: {
        marginBottom: SPACING.xs,
        borderRadius: BORDER_RADIUS.m,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: COLORS.borderLight,
        backgroundColor: COLORS.card,
    },
    seasonHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: SPACING.m,
        paddingVertical: SPACING.ms,
    },
    seasonHeaderLeft: {
        flex: 1,
        gap: SPACING.xxs,
    },
    seasonTitle: {
        color: COLORS.text.primary,
        fontFamily: FONTS.heading,
        fontSize: 15,
    },
    seasonMeta: {
        color: COLORS.text.muted,
        fontFamily: FONTS.body,
        fontSize: 12,
    },
    seasonProgress: {
        color: COLORS.teal,
        fontFamily: FONTS.mono,
        fontSize: 12,
    },
    markSeason: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACING.s,
        minHeight: 44,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: COLORS.border,
    },
    markSeasonText: {
        color: COLORS.teal,
        fontFamily: FONTS.bodySemiBold,
        fontSize: 13,
    },
    progressTrack: {
        height: 2,
        backgroundColor: COLORS.border,
    },
    progressFill: {
        height: '100%',
        backgroundColor: COLORS.teal,
    },
    seasonChevron: {
        width: 28,
        height: 28,
        justifyContent: 'center',
        alignItems: 'center',
    },
    episodeRow: {
        flexDirection: 'row',
        flexWrap: 'wrap', // the expanded details go on their own line below
        alignItems: 'center',
        paddingHorizontal: SPACING.m,
        paddingVertical: SPACING.ms,
        borderBottomWidth: 1,
        borderBottomColor: COLORS.borderLight,
    },
    episodeRowActive: {
        backgroundColor: COLORS.primaryMuted,
    },
    epTouchArea: {
        flex: 1,
    },
    epTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.s,
    },
    episodeNumberWrap: {
        width: 24,
        alignItems: 'center',
    },
    episodeNumber: {
        color: COLORS.text.muted,
        fontFamily: FONTS.mono,
        fontSize: 13,
    },
    episodeNumberActive: {
        color: COLORS.primary,
        fontFamily: FONTS.heading,
    },
    episodeThumb: {
        width: 80,
        height: 45,
        borderRadius: BORDER_RADIUS.xs,
        backgroundColor: COLORS.surface,
    },
    episodeThumbPlaceholder: {
        justifyContent: 'center',
        alignItems: 'center',
    },
    episodeInfo: {
        flex: 1,
        gap: SPACING.xxs,
    },
    episodeTitle: {
        color: COLORS.text.primary,
        fontFamily: FONTS.bodyMedium,
        fontSize: 13,
    },
    episodeTitleActive: {
        color: COLORS.primary,
        fontFamily: FONTS.heading,
    },
    episodeMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        columnGap: SPACING.s,
        marginTop: SPACING.xxs,
    },
    episodeMetaText: {
        color: COLORS.text.muted,
        fontFamily: FONTS.body,
        fontSize: 11,
    },
    episodeRatingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.xxs,
    },
    epWatchButton: {
        width: 34,
        height: 34,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: COLORS.border,
        justifyContent: 'center',
        alignItems: 'center',
        marginLeft: SPACING.xs,
    },
    epWatchButtonDone: {
        borderColor: COLORS.teal,
        backgroundColor: COLORS.tealMuted,
    },
    epExtras: {
        marginTop: SPACING.m,
    },
    epWatchButtonRewatched: {
        borderColor: COLORS.rewatchBorder,
        backgroundColor: COLORS.rewatchMuted,
    },
    epWatchCount: {
        fontFamily: FONTS.bodySemiBold,
        fontSize: 11,
        color: COLORS.rewatch,
    },
    epExpandedWrap: {
        width: '100%',
        paddingTop: SPACING.m,
    },
    epExpandedImage: {
        width: '100%',
        height: 180,
        borderRadius: BORDER_RADIUS.s,
        backgroundColor: COLORS.card,
        marginBottom: SPACING.m,
    },
    epExpandedStats: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: SPACING.m,
        marginBottom: SPACING.m,
    },
    epStatItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.xs,
    },
    epStatValue: {
        fontFamily: FONTS.heading,
        fontSize: 14,
    },
    epStatLabel: {
        color: COLORS.text.muted,
        fontFamily: FONTS.body,
        fontSize: 12,
    },
    epExpandedOverview: {
        color: COLORS.text.secondary,
        fontFamily: FONTS.body,
        fontSize: 13,
        lineHeight: 20,
        marginBottom: SPACING.m,
    },
    offlineBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.xs,
        paddingHorizontal: SPACING.m,
        paddingVertical: SPACING.s,
        borderTopWidth: 1,
        borderTopColor: COLORS.borderLight,
        backgroundColor: COLORS.surface,
    },
    retryText: {
        color: COLORS.primary,
        fontFamily: FONTS.bodySemiBold,
        fontSize: 13,
    },
    offlineBannerText: {
        flex: 1,
        color: COLORS.text.muted,
        fontFamily: FONTS.body,
        fontSize: 12,
    },
});
