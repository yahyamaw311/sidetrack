import React, { useEffect, useState, useRef, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  Animated, RefreshControl, useWindowDimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, SHADOWS, GRADIENTS, TYPE } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { useAppStore } from '../store/appStore';
import { LegalModal } from '../components/LegalModal';
import { ImportBackupSheet } from '../components/ImportBackupSheet';
import { ActionSheet, ActionSheetConfig } from '../components/ui/ActionSheet';
import { Snackbar, SnackbarConfig } from '../components/Snackbar';
import { exportBackup } from '../services/shareBackup';
import { BackupData } from '../services/BackupService';
import { StorageProvider } from '../services/StorageProvider';
import { computeFromData } from '../services/StatsService';
import { tmdbService } from '../services/tmdbService';

interface ProfileScreenProps {
  onOpenWrapped: () => void;
}

const PERSONALITY_ICONS: Record<string, string> = {
  'The Newcomer': 'leaf-outline',
  'The Binger': 'tv-outline',
  'The Critic': 'eye-outline',
  'The Enthusiast': 'sparkles-outline',
  'The Explorer': 'compass-outline',
  'The Reviewer': 'create-outline',
  'The Marathon Runner': 'speedometer-outline',
  'The Cinephile': 'film-outline',
  'The Balanced Viewer': 'scale-outline',
};

// ── Quick Stat Pill ──
const StatPill: React.FC<{ icon: string; label: string; value: string; color: string; grow?: boolean }> = ({ icon, label, value, color, grow }) => {
  const { width } = useWindowDimensions();
  const pillWidth = (width - SPACING.m * 2 - SPACING.s) / 2 - 1;

  return (
    <View style={[statStyles.pill, { width: pillWidth }, grow && { width: undefined, flex: 1 }]} accessibilityRole="text" accessibilityLabel={`${value} ${label}`}>
      <View style={[statStyles.pillIcon, { backgroundColor: color + '1A' }]}>
        <Ionicons name={icon as any} size={16} color={color} />
      </View>
      <View style={statStyles.pillText}>
        <Text style={statStyles.pillValue}>{value}</Text>
        <Text style={statStyles.pillLabel}>{label}</Text>
      </View>
    </View>
  );
};

// ── Wrapped CTA Card ──
const WrappedCard: React.FC<{ onPress: () => void; year: number }> = ({ onPress, year }) => {
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, { toValue: 1, duration: 2000, useNativeDriver: true }),
        Animated.timing(shimmer, { toValue: 0, duration: 2000, useNativeDriver: true }),
      ])
    );
    animation.start();
    return () => animation.stop();
  }, [shimmer]);

  const shimmerOpacity = shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY_CARD} style={wrappedCardStyles.wrap} accessibilityRole="button" accessibilityLabel={`View Sidetrack Wrapped for ${year}`} accessibilityHint="Double tap to see your year in review">
      <LinearGradient
        colors={GRADIENTS.wrapped}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={wrappedCardStyles.gradient}
      >
        <Animated.View style={[wrappedCardStyles.emojiCircle, { opacity: shimmerOpacity }]}>
          <Ionicons name="videocam" size={24} color={COLORS.primary} />
        </Animated.View>
        <View style={wrappedCardStyles.textWrap}>
          <Text style={wrappedCardStyles.title}>Sidetrack Wrapped</Text>
          <Text style={wrappedCardStyles.subtitle}>
            Your {year} year in movies & TV
          </Text>
        </View>
        <View style={wrappedCardStyles.arrow}>
          <Ionicons name="chevron-forward" size={18} color={COLORS.text.secondary} />
        </View>
      </LinearGradient>
    </TouchableOpacity>
  );
};

// ── Menu Row ──
const MenuRow: React.FC<{ icon: string; label: string; sublabel?: string; color?: string; onPress: () => void; destructive?: boolean }> = ({
  icon, label, sublabel, color = COLORS.text.secondary, onPress, destructive,
}) => (
  <TouchableOpacity style={menuStyles.row} onPress={onPress} activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY} accessibilityRole="button" accessibilityLabel={sublabel ? `${label}, ${sublabel}` : label}>
    <View style={[menuStyles.rowIcon, { backgroundColor: (destructive ? COLORS.coral : color) + '1A' }]}>
      <Ionicons name={icon as any} size={17} color={destructive ? COLORS.coral : color} />
    </View>
    <View style={menuStyles.rowTextWrap}>
      <Text style={[menuStyles.rowLabel, destructive && { color: COLORS.coral }]}>{label}</Text>
      {sublabel && <Text style={menuStyles.rowSublabel}>{sublabel}</Text>}
    </View>
    <Ionicons name="chevron-forward" size={16} color={COLORS.text.muted} />
  </TouchableOpacity>
);

// ── Main Screen ──
export const ProfileScreen: React.FC<ProfileScreenProps> = ({ onOpenWrapped }) => {
  const [refreshing, setRefreshing] = useState(false);
  const [showLegal, setShowLegal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [actionSheet, setActionSheet] = useState<ActionSheetConfig | null>(null);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);
  const importBackup = useAppStore(s => s.importBackup);

  // Store slices
  const watchedMovies = useAppStore(s => s.watchedMovies);
  const watchedEpisodes = useAppStore(s => s.watchedEpisodes);
  const favoriteMovieIds = useAppStore(s => s.favoriteMovieIds);
  const favoriteEpisodeIds = useAppStore(s => s.favoriteEpisodeIds);
  const watchlistCount = useAppStore(s => s.watchlist.length);
  const hydrate = useAppStore(s => s.hydrate);

  // One synchronous, memoized computation (was: dynamic import + async effect +
  // ten setState calls on every store change).
  const { stats, statsError } = useMemo(() => {
    try {
      return {
        stats: computeFromData(undefined, {
          movies: watchedMovies,
          episodes: watchedEpisodes,
          favoriteMovieCount: favoriteMovieIds.size,
          favoriteEpisodeCount: favoriteEpisodeIds.size,
        }),
        statsError: false,
      };
    } catch (e) {
      console.warn('[Profile] stats failed', e);
      return { stats: null, statsError: true };
    }
  }, [watchedMovies, watchedEpisodes, favoriteMovieIds, favoriteEpisodeIds]);

  const loadError = statsError;
  const personality = stats?.personalityType ?? null;
  const streak = stats?.longestStreak ?? 0;
  const movieCount = stats?.totalMovies ?? 0;
  const episodeCount = stats?.totalEpisodes ?? 0;
  const hoursWatched = stats?.totalHoursWatched ?? 0;
  const favCount = stats?.totalFavorites ?? 0;
  const rewatchCount = stats?.rewatchCount ?? 0;

  const handleRefresh = async () => {
    setRefreshing(true);
    try { await hydrate(); } finally { setRefreshing(false); }
  };

  const wrappedYear = (() => {
    const now = new Date();
    return now >= new Date(now.getFullYear(), 11, 15) ? now.getFullYear() : now.getFullYear() - 1;
  })();

  const handleClearCache = () => {
    setActionSheet({
      title: 'Clear cache?',
      message: 'Removes cached show and movie pages. Your log, watchlist and favorites are not affected.',
      options: [{
        label: 'Clear cache',
        icon: 'trash-outline',
        tone: 'destructive',
        onPress: async () => {
          try {
            const removed = await StorageProvider.clearApiCaches();
            tmdbService.clearCache();
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setSnackbar({ message: removed > 0 ? `Cleared ${removed} cached page${removed !== 1 ? 's' : ''}` : 'Cache was already empty' });
          } catch {
            setSnackbar({ message: "Couldn't clear the cache", type: 'error' });
          }
        },
      }],
    });
  };

  const handleClearAllData = () => {
    setActionSheet({
      title: 'Delete all data?',
      message: 'Permanently deletes your whole log (including rewatches), watchlist, favorites and settings. Export a backup first if you might want it back.',
      options: [
        { label: 'Export a backup first', icon: 'share-outline', onPress: handleExport },
        {
          label: 'Delete everything',
          icon: 'nuclear-outline',
          tone: 'destructive',
          onPress: async () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            if (await useAppStore.getState().clearAllData()) setSnackbar({ message: 'All data deleted', type: 'info' });
          },
        },
      ],
    });
  };

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { shared, summary } = await exportBackup();
      if (shared) {
        setSnackbar({ message: `Backup exported · ${summary.movieLogs + summary.episodeLogs} logs` });
      }
    } catch {
      setSnackbar({ message: "Couldn't export your backup", type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  const handleImport = async (data: BackupData, mode: 'merge' | 'replace') => {
    // Snapshot first so a wrong import can be undone in one tap.
    const before = await StorageProvider.exportUserData().catch(() => null);
    const ok = await importBackup(data, mode);
    if (ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSnackbar({
        message: mode === 'merge' ? 'Backup merged into your diary' : 'Backup restored',
        duration: 8000,
        action: before ? {
          label: 'Undo',
          onPress: async () => {
            if (await useAppStore.getState().replaceAllData(before.data)) {
              setSnackbar({ message: 'Import undone', type: 'info' });
            }
          },
        } : undefined,
      });
    }
    return ok;
  };

  const formatTime = (totalHours: number) => {
    const totalMin = Math.round(totalHours * 60);
    if (totalMin < 60) return `${totalMin}m`;
    const days = Math.floor(totalMin / 1440);
    const hrs = Math.floor((totalMin % 1440) / 60);
    const mins = totalMin % 60;
    if (days > 0) return `${days}d ${hrs}h`;
    if (mins === 0) return `${hrs}h`;
    return `${hrs}h ${mins}m`;
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>You</Text>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
          }
        >
          {/* Personality Badge — Hero card */}
          {loadError && (
            <View style={styles.loadingStats}>
              <Ionicons name="alert-circle-outline" size={32} color={COLORS.text.muted} />
              <Text style={{ color: COLORS.text.muted, fontFamily: FONTS.body, marginTop: SPACING.s }}>Couldn't load stats</Text>
              <TouchableOpacity onPress={handleRefresh} style={{ marginTop: SPACING.s }}>
                <Text style={{ color: COLORS.primary, fontFamily: FONTS.bodySemiBold }}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}
          {personality && (
            <View style={styles.personalityCard}>
              <LinearGradient
                colors={[COLORS.primarySubtle, 'transparent']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.personalityGradient}
              />
              <View style={styles.personalityIconWrap}>
                <Ionicons name={(PERSONALITY_ICONS as any)[personality.label] || 'person-outline'} size={40} color={COLORS.primary} />
              </View>
              <Text style={styles.personalityLabel}>{personality.label}</Text>
              <Text style={styles.personalityDesc}>{personality.description}</Text>
            </View>
          )}

          {/* Streak Hero */}
          {streak > 0 && (
            <View style={styles.streakHero}>
              <View style={styles.streakIconWrap}>
                <Ionicons name="flame" size={28} color={COLORS.coral} />
              </View>
              <View style={styles.streakTextWrap}>
                <Text style={styles.streakValue}>{streak} day streak</Text>
                <Text style={styles.streakLabel}>Your longest watching streak</Text>
              </View>
            </View>
          )}

          {/* Quick Stats Grid */}
          <View style={styles.statsGrid}>
            <StatPill icon="film-outline" label="Movies" value={movieCount.toString()} color={COLORS.primary} />
            <StatPill icon="tv-outline" label="Episodes" value={episodeCount.toString()} color={COLORS.accent} />
            <StatPill icon="time-outline" label="Watched" value={formatTime(hoursWatched)} color={COLORS.teal} />
            <StatPill icon="repeat" label="Rewatches" value={rewatchCount.toString()} color={COLORS.rewatch} />
            <StatPill icon="heart-outline" label="Favorites" value={favCount.toString()} color={COLORS.favorite} />
            <StatPill icon="bookmark-outline" label="Watchlist" value={watchlistCount.toString()} color={COLORS.primaryLight} />
          </View>

          {/* Wrapped CTA */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionDot, { backgroundColor: COLORS.accent }]} />
              <Text style={styles.sectionTitle}>Year in Review</Text>
            </View>
            <WrappedCard onPress={onOpenWrapped} year={wrappedYear} />
          </View>

          {/* About */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionDot} />
              <Text style={styles.sectionTitle}>About</Text>
            </View>
            <View style={menuStyles.card}>
              <MenuRow
                icon="document-text-outline"
                label="Legal & Privacy"
                sublabel="Terms, privacy policy, data disclosure"
                color={COLORS.text.secondary}
                onPress={() => setShowLegal(true)}
              />
            </View>
          </View>

          {/* Your data */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={[styles.sectionDot, { backgroundColor: COLORS.teal }]} />
              <Text style={styles.sectionTitle}>Your Data</Text>
            </View>
            <View style={menuStyles.card}>
              <MenuRow
                icon={exporting ? 'hourglass-outline' : 'share-outline'}
                label={exporting ? 'Preparing backup…' : 'Export backup'}
                sublabel="Save your whole diary as a JSON file"
                color={COLORS.teal}
                onPress={handleExport}
              />
              <View style={menuStyles.divider} />
              <MenuRow
                icon="download-outline"
                label="Import backup"
                sublabel="Merge or restore from a Sidetrack backup"
                color={COLORS.teal}
                onPress={() => setShowImport(true)}
              />
              <View style={menuStyles.divider} />
              <MenuRow
                icon="trash-outline"
                label="Clear cache"
                sublabel="Remove cached API data"
                color={COLORS.text.secondary}
                onPress={handleClearCache}
              />
              <View style={menuStyles.divider} />
              <MenuRow
                icon="nuclear-outline"
                label="Delete all data"
                sublabel="Log, rewatches, watchlist & favorites"
                onPress={handleClearAllData}
                destructive
              />
            </View>
          </View>

          {/* Bottom spacer for tab bar */}
          <View style={styles.tabBarSpacer} />
        </ScrollView>
      </SafeAreaView>

      <LegalModal visible={showLegal} onClose={() => setShowLegal(false)} />
      <ImportBackupSheet visible={showImport} onClose={() => setShowImport(false)} onImport={handleImport} />
      <ActionSheet config={actionSheet} onClose={() => setActionSheet(null)} />
      <Snackbar config={snackbar} onDismiss={() => setSnackbar(null)} />
    </View>
  );
};

// ── Styles ──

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
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.m,
    paddingVertical: SPACING.s,
  },
  headerTitle: {
    ...TYPE.display,
    color: COLORS.primary,
  },
  scrollContent: {
    paddingHorizontal: SPACING.m,
    paddingTop: SPACING.s,
  },
  loadingStats: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
  },
  personalityCard: {
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.l,
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.l,
    marginBottom: SPACING.m,
    borderWidth: 1,
    borderColor: COLORS.primaryBorder,
    overflow: 'hidden',
    ...SHADOWS.medium,
  },
  personalityGradient: {
    ...StyleSheet.absoluteFillObject,
  },
  personalityIconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primaryMuted,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: SPACING.s,
  },
  personalityLabel: {
    fontFamily: FONTS.display,
    fontSize: 22,
    color: COLORS.text.primary,
    marginBottom: SPACING.xs,
  },
  personalityDesc: {
    fontFamily: FONTS.body,
    fontSize: 14,
    color: COLORS.text.secondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  streakHero: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    padding: SPACING.m,
    marginBottom: SPACING.m,
    borderWidth: 1,
    borderColor: COLORS.coralBorder,
    gap: SPACING.m,
  },
  streakIconWrap: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.s,
    backgroundColor: COLORS.coralMuted,
    justifyContent: 'center',
    alignItems: 'center',
  },
  streakTextWrap: {
    flex: 1,
    gap: SPACING.xxs,
  },
  streakValue: {
    fontFamily: FONTS.display,
    fontSize: 20,
    color: COLORS.text.primary,
  },
  streakLabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.text.muted,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.s,
    marginBottom: SPACING.l,
  },
  tabBarSpacer: {
    height: CONFIG.LAYOUT.TAB_BAR_FULL_HEIGHT,
  },
  section: {
    marginBottom: SPACING.l,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    marginBottom: SPACING.s,
  },
  sectionDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.primary,
  },
  sectionTitle: {
    fontFamily: FONTS.heading,
    fontSize: 15,
    color: COLORS.text.primary,
    letterSpacing: -0.3,
  },
});

const statStyles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    paddingVertical: SPACING.s,
    paddingHorizontal: SPACING.m,
    gap: SPACING.s,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  pillIcon: {
    width: 32,
    height: 32,
    borderRadius: BORDER_RADIUS.s,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pillText: {
    flex: 1,
  },
  pillValue: {
    fontFamily: FONTS.display,
    fontSize: 18,
    color: COLORS.text.primary,
  },
  pillLabel: {
    fontFamily: FONTS.body,
    fontSize: 11,
    color: COLORS.text.muted,
    marginTop: SPACING.xxs,
  },
});

const wrappedCardStyles = StyleSheet.create({
  wrap: {
    borderRadius: BORDER_RADIUS.l,
    overflow: 'hidden',
  },
  gradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.l,
    paddingHorizontal: SPACING.m,
    gap: SPACING.m,
    borderRadius: BORDER_RADIUS.l,
  },
  emojiCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.white.alpha08,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emoji: {
    fontSize: 24,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontFamily: FONTS.display,
    fontSize: 17,
    color: COLORS.text.primary,
  },
  subtitle: {
    fontFamily: FONTS.body,
    fontSize: 13,
    color: COLORS.text.secondary,
    marginTop: SPACING.xxs,
  },
  arrow: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.white.alpha06,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

const menuStyles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.m,
    paddingHorizontal: SPACING.m,
    gap: SPACING.s,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: BORDER_RADIUS.s,
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowTextWrap: {
    flex: 1,
  },
  rowLabel: {
    fontFamily: FONTS.bodySemiBold,
    fontSize: 14,
    color: COLORS.text.primary,
  },
  rowSublabel: {
    fontFamily: FONTS.body,
    fontSize: 12,
    color: COLORS.text.muted,
    marginTop: SPACING.xxs,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: COLORS.borderLight,
    marginLeft: SPACING.m + 32 + SPACING.s,
  },
});
