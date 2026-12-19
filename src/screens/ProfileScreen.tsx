import React, { useState, useMemo, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  RefreshControl, useWindowDimensions
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, SHADOWS, TYPE } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { builtInTmdbKey, useAppStore } from '../store/appStore';
import { ApiKeyModal } from '../components/ApiKeyModal';
import { LegalModal } from '../components/LegalModal';
import { WrappedEntryCard } from '../components/wrapped/WrappedEntryCard';
import { ImportBackupSheet } from '../components/ImportBackupSheet';
import { ActionSheet, ActionSheetConfig } from '../components/ui/ActionSheet';
import { Snackbar, SnackbarConfig } from '../components/Snackbar';
import { exportBackup } from '../services/shareBackup';
import { BackupData } from '../services/BackupService';
import { StorageProvider } from '../services/StorageProvider';
import { computeFromData } from '../services/StatsService';
import { allTimePersona } from '../services/WrappedService';
import { tmdbService } from '../services/tmdbService';
import { HistoryPreset } from '../hooks/useHistoryData';
import { useScrollToTop } from '../hooks/useScrollToTop';

interface ProfileScreenProps {
  onOpenWrapped: () => void;
  onOpenLog: (preset: HistoryPreset) => void;
  onOpenWatchlist: () => void;
}

// ── Quick Stat Pill ──
const StatPill: React.FC<{ icon: string; label: string; value: string; color: string; onPress?: () => void }> = ({ icon, label, value, color, onPress }) => {
  const { width } = useWindowDimensions();
  const pillWidth = (width - SPACING.m * 2 - SPACING.s) / 2 - 1;

  return (
    <TouchableOpacity
      style={[statStyles.pill, { width: pillWidth }]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`${value} ${label}`}
    >
      <View style={[statStyles.pillIcon, { backgroundColor: color + '1A' }]}>
        <Ionicons name={icon as any} size={16} color={color} />
      </View>
      <View style={statStyles.pillText}>
        <Text style={statStyles.pillValue}>{value}</Text>
        <Text style={statStyles.pillLabel}>{label}</Text>
      </View>
      {onPress && <Ionicons name="chevron-forward" size={14} color={COLORS.text.muted} />}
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
export const ProfileScreen: React.FC<ProfileScreenProps> = ({ onOpenWrapped, onOpenLog, onOpenWatchlist }) => {
  const scrollRef = useRef<ScrollView>(null);
  useScrollToTop('You', scrollRef);
  const [refreshing, setRefreshing] = useState(false);
  const [showLegal, setShowLegal] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [actionSheet, setActionSheet] = useState<ActionSheetConfig | null>(null);
  const [snackbar, setSnackbar] = useState<SnackbarConfig | null>(null);
  const importBackup = useAppStore(s => s.importBackup);
  const usesOwnKey = useAppStore(s => s.tmdbApiKey !== builtInTmdbKey);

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
  // Same rules as Wrapped, over every log you've ever made.
  const persona = useMemo(() => allTimePersona(watchedMovies, watchedEpisodes), [watchedMovies, watchedEpisodes]);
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
          <Text style={styles.headerTitle} accessibilityRole="header">You</Text>
        </View>

        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
          }
        >
          {/* Wrapped — the year in review, front and centre */}
          <View style={styles.wrappedCard}><WrappedEntryCard onPress={onOpenWrapped} /></View>

          {/* Personality Badge — Hero card */}
          {loadError && (
            <View style={styles.loadingStats}>
              <Ionicons name="alert-circle-outline" size={32} color={COLORS.text.muted} />
              <Text style={{ color: COLORS.text.muted, fontFamily: FONTS.body, marginTop: SPACING.s }}>Couldn't load stats</Text>
              <TouchableOpacity onPress={handleRefresh} style={{ marginTop: SPACING.s, paddingHorizontal: SPACING.m, minHeight: 44, justifyContent: 'center' }} accessibilityRole="button">
                <Text style={{ color: COLORS.primary, fontFamily: FONTS.bodySemiBold }}>Retry</Text>
              </TouchableOpacity>
            </View>
          )}
          <View
            style={[styles.personalityCard, { borderColor: persona.palette[2] + '55' }]}
            accessible
            accessibilityLabel={`Your viewer persona: ${persona.title}. ${persona.tagline} ${persona.reason}`}
          >
            <LinearGradient
              colors={[persona.palette[1] + '66', 'transparent']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.personalityGradient}
            />
            <Text style={[styles.personalityOverline, { color: persona.palette[2] }]}>Your viewer persona</Text>
            <View style={[styles.personalityIconWrap, { backgroundColor: persona.palette[2] + '22' }]}>
              <Ionicons name={persona.icon as React.ComponentProps<typeof Ionicons>['name']} size={40} color={persona.palette[2]} />
            </View>
            <Text style={styles.personalityLabel}>{persona.title}</Text>
            <Text style={styles.personalityDesc}>{persona.tagline}</Text>
            <View style={styles.personalityReason}>
              <Ionicons name="sparkles" size={12} color={persona.palette[2]} />
              <Text style={styles.personalityReasonText}>{persona.reason} · all time</Text>
            </View>
          </View>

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
            <StatPill icon="film-outline" label={movieCount === 1 ? 'Movie' : 'Movies'} value={movieCount.toString()} color={COLORS.primary} onPress={() => onOpenLog({ media: 'movie' })} />
            <StatPill icon="tv-outline" label={episodeCount === 1 ? 'Episode' : 'Episodes'} value={episodeCount.toString()} color={COLORS.accent} onPress={() => onOpenLog({ media: 'show' })} />
            <StatPill icon="time-outline" label="Watched" value={formatTime(hoursWatched)} color={COLORS.teal} />
            <StatPill icon="repeat" label={rewatchCount === 1 ? 'Rewatch' : 'Rewatches'} value={rewatchCount.toString()} color={COLORS.rewatch} onPress={() => onOpenLog({ rewatches: true })} />
            <StatPill icon="heart-outline" label={favCount === 1 ? 'Favorite' : 'Favorites'} value={favCount.toString()} color={COLORS.favorite} onPress={() => onOpenLog({ favorites: true })} />
            <StatPill icon="bookmark-outline" label="Watchlist" value={watchlistCount.toString()} color={COLORS.primaryLight} onPress={onOpenWatchlist} />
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
                icon="key-outline"
                label="TMDB key"
                sublabel={usesOwnKey ? 'Using your own key' : 'Using the built-in key'}
                color={COLORS.primary}
                onPress={() => setShowApiKey(true)}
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

      <ApiKeyModal
        editing={{
          visible: showApiKey,
          onClose: (saved) => {
            setShowApiKey(false);
            if (saved) setSnackbar({ message: 'TMDB key updated' });
          },
        }}
      />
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
  wrappedCard: {
    marginBottom: SPACING.m,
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
  personalityOverline: {
    ...TYPE.overline,
    marginBottom: SPACING.m,
  },
  personalityReason: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.m,
    paddingHorizontal: SPACING.ms,
    paddingVertical: SPACING.xs,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.white.alpha06,
  },
  personalityReasonText: {
    ...TYPE.caption,
    color: COLORS.text.secondary,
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
