import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, BackHandler, Animated, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { COLORS, FONTS, SPACING, BORDER_RADIUS, GRADIENTS } from '../constants/theme';
import { CONFIG, getWrappedUnlockDate } from '../constants/config';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { EpisodeDetail } from '../screens/EpisodeDetail';
import { MovieDetail } from '../screens/MovieDetail';
import { DiscoveryScreen } from '../screens/DiscoveryScreen';
import { WatchlistScreen } from '../screens/WatchlistScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { WrappedScreen } from '../screens/WrappedScreen';
import { SearchResult } from '../types';
import { NetworkBanner } from '../components/NetworkBanner';

type TabRoute = 'Explore' | 'Watchlist' | 'Log' | 'You';

export const MainNavigation = () => {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabRoute>('Explore');
  const [selectedShow, setSelectedShow] = useState<SearchResult | null>(null);
  const [visibleDetail, setVisibleDetail] = useState<SearchResult | null>(null);
  const [historyKey] = useState(0);
  const [showWrapped, setShowWrapped] = useState(false);
  const [wrappedLocked, setWrappedLocked] = useState(false);
  const [wrappedYear, setWrappedYear] = useState(new Date().getFullYear());
  const [mountedTabs, setMountedTabs] = useState<Set<TabRoute>>(new Set(['Explore']));
  const isAnimating = useRef(false);

  // Detail transition animation
  const detailAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    return () => detailAnim.stopAnimation();
  }, [detailAnim]);

  // Navigation history stack for back button
  const navHistory = useRef<Array<{ tab: TabRoute; show: SearchResult | null }>>([]);

  // Ref for the HistoryScreen back handler
  const historyBackRef = useRef<(() => boolean) | null>(null);
  // Ref for the DiscoveryScreen back handler
  const discoveryBackRef = useRef<(() => boolean) | null>(null);
  // Stable registration callbacks (inline lambdas re-ran child effects every render)
  const registerHistoryBack = useCallback((fn: (() => boolean) | null) => { historyBackRef.current = fn; }, []);
  const registerDiscoveryBack = useCallback((fn: (() => boolean) | null) => { discoveryBackRef.current = fn; }, []);

  const animateDetailIn = useCallback((show: SearchResult) => {
    setSelectedShow(show);
    setVisibleDetail(show);
    isAnimating.current = true;
    detailAnim.setValue(0);
    // Defer animation to next frame so the component mounts first
    requestAnimationFrame(() => {
      Animated.spring(detailAnim, {
        toValue: 1,
        damping: 26,
        stiffness: 320,
        mass: 0.7,
        overshootClamping: false,
        restDisplacementThreshold: 0.01,
        restSpeedThreshold: 0.01,
        useNativeDriver: true,
      }).start(() => { isAnimating.current = false; });
    });
  }, [detailAnim]);

  const animateDetailOut = useCallback((callback?: () => void) => {
    if (isAnimating.current) return;
    isAnimating.current = true;
    // Use a critically-damped spring so close feels organic, not clipped
    Animated.spring(detailAnim, {
      toValue: 0,
      damping: 32,
      stiffness: 380,
      mass: 0.6,
      overshootClamping: true,
      restDisplacementThreshold: 0.01,
      restSpeedThreshold: 0.01,
      useNativeDriver: true,
    }).start(() => {
      setVisibleDetail(null);
      setSelectedShow(null);
      isAnimating.current = false;
      callback?.();
    });
  }, [detailAnim]);

  const handleOpenWrapped = () => {
    const now = new Date();
    const unlockThisYear = getWrappedUnlockDate(now.getFullYear());
    if (now >= unlockThisYear) {
      // Past Dec 15 — show this year's Wrapped
      setWrappedYear(now.getFullYear());
      setWrappedLocked(false);
      setShowWrapped(true);
    } else {
      // Before Dec 15 — show previous year's Wrapped
      setWrappedYear(now.getFullYear() - 1);
      setWrappedLocked(false);
      setShowWrapped(true);
    }
  };

  const pushHistory = useCallback(() => {
    navHistory.current.push({ tab: activeTab, show: selectedShow });
  }, [activeTab, selectedShow]);

  const handleTabChange = (tab: TabRoute) => {

    if (tab === activeTab) {
      // Tapping the active tab: reset its internal state; keep the tactile touch light
      Haptics.selectionAsync();
      navHistory.current = [];
      if (visibleDetail) {
        animateDetailOut();
      }
      if (tab === 'Explore') {
        discoveryBackRef.current?.();
      } else if (tab === 'Log') {
        historyBackRef.current?.();
      }
      return;
    }

    // Light haptic on a real tab switch for a tactile confirmation
    Haptics.selectionAsync();

    // Lazy-mount the tab on first visit
    setMountedTabs(prev => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
    if (visibleDetail) {
      animateDetailOut(() => {
        setActiveTab(tab);
        setSelectedShow(null);
      });
      return;
    }
    setActiveTab(tab);
    setSelectedShow(null);
  };

  const handleSelectShow = (show: SearchResult) => {
    if (show.media_type === 'person') return;
    pushHistory();
    animateDetailIn(show);
  };

  const handleSelectFromWatchlist = (id: number, type: 'tv' | 'movie') => {
    pushHistory();
    const show: SearchResult = {
      id,
      media_type: type,
      name: type === 'tv' ? '' : undefined,
      title: type === 'movie' ? '' : undefined,
      poster_path: null,
      backdrop_path: null,
      overview: '',
      vote_average: 0,
    };
    animateDetailIn(show);
  };

  const handleSelectFromHistory = (id: number) => {
    pushHistory();
    animateDetailIn({
      id,
      media_type: 'movie',
      title: '',
      poster_path: null,
      backdrop_path: null,
      overview: '',
      vote_average: 0,
    });
  };

  const handleSelectShowFromHistory = (id: number) => {
    pushHistory();
    animateDetailIn({
      id,
      media_type: 'tv',
      name: '',
      poster_path: null,
      backdrop_path: null,
      overview: '',
      vote_average: 0,
    });
  };

  const handleBack = () => {
    const prev = navHistory.current.pop();
    animateDetailOut(() => {
      if (prev) {
        setActiveTab(prev.tab);
        if (prev.show) {
          // Going back to another detail — animate it in immediately (requestAnimationFrame is already inside animateDetailIn)
          animateDetailIn(prev.show!);
        }
      }
    });
  };

  // Android back button handler
  useEffect(() => {
    const onBackPress = () => {
      // 1. Close Wrapped overlay first
      if (showWrapped) {
        setShowWrapped(false);
        return true;
      }

      // 2. Let child screens handle their own internal back (drill-down, search, etc.)
      if (activeTab === 'Log' && historyBackRef.current?.()) {
        return true;
      }
      if (activeTab === 'Explore' && !selectedShow && discoveryBackRef.current?.()) {
        return true;
      }

      // 3. Pop from navigation history with animation
      if (navHistory.current.length > 0) {
        const prev = navHistory.current.pop()!;
        animateDetailOut(() => {
          setActiveTab(prev.tab);
          if (prev.show) {
            animateDetailIn(prev.show!);
          }
        });
        return true;
      }

      // 4. If we're on a detail view, animate out
      if (visibleDetail) {
        animateDetailOut();
        return true;
      }

      // 5. If on a non-Explore tab, go back to Explore
      if (activeTab !== 'Explore') {
        setActiveTab('Explore');
        return true;
      }

      // 6. Let the system handle it (exit app)
      return false;
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [showWrapped, activeTab, selectedShow, visibleDetail, animateDetailOut, animateDetailIn]);

  // ── Compute countdown for locked screen ──
  const getCountdownText = () => {
    const now = new Date();
    const unlockDate = getWrappedUnlockDate(now.getFullYear());
    const diff = unlockDate.getTime() - now.getTime();
    const days = Math.ceil(diff / (1000 * 60 * 60 * 24));
    if (days <= 0) return 'Available now!';
    if (days === 1) return '1 day to go';
    return `${days} days to go`;
  };

  return (
    <View style={styles.container}>
      <NetworkBanner />
      {/* Tab screens — lazy mounted, each wrapped in its own ErrorBoundary */}
      <View style={[styles.tabScreen, activeTab !== 'Explore' && styles.tabScreenHidden]}>
        <ErrorBoundary fallbackLabel="Explore">
          <DiscoveryScreen onSelectShow={handleSelectShow} onBackRef={registerDiscoveryBack} />
        </ErrorBoundary>
      </View>
      {mountedTabs.has('Watchlist') && (
        <View style={[styles.tabScreen, activeTab !== 'Watchlist' && styles.tabScreenHidden]}>
          <ErrorBoundary fallbackLabel="Watchlist">
            <WatchlistScreen onSelectShow={handleSelectFromWatchlist} onNavigateToExplore={() => handleTabChange('Explore')} />
          </ErrorBoundary>
        </View>
      )}
      {mountedTabs.has('Log') && (
        <View style={[styles.tabScreen, activeTab !== 'Log' && styles.tabScreenHidden]}>
          <ErrorBoundary fallbackLabel="Watch Log">
            <HistoryScreen key={historyKey} onSelectMovie={handleSelectFromHistory} onSelectShow={handleSelectShowFromHistory} onOpenWrapped={handleOpenWrapped} onBackRef={registerHistoryBack} />
          </ErrorBoundary>
        </View>
      )}
      {mountedTabs.has('You') && (
        <View style={[styles.tabScreen, activeTab !== 'You' && styles.tabScreenHidden]}>
          <ErrorBoundary fallbackLabel="Profile">
            <ProfileScreen onOpenWrapped={handleOpenWrapped} />
          </ErrorBoundary>
        </View>
      )}

      {/* Detail overlay — animated slide-up */}
      {visibleDetail && (
        <Animated.View
          style={[
            styles.detailOverlay,
            {
              opacity: detailAnim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.8, 1] }),
              transform: [{
                translateY: detailAnim.interpolate({ inputRange: [0, 1], outputRange: [screenHeight * 0.15, 0] }),
              }, {
                scale: detailAnim.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1] }),
              }],
            },
          ]}
        >
          <ErrorBoundary fallbackLabel={visibleDetail.media_type === 'movie' ? 'Movie Detail' : 'Show Detail'}>
            {visibleDetail.media_type === 'movie'
              ? <MovieDetail route={{ params: { movieId: visibleDetail.id } }} onBack={handleBack} />
              : <EpisodeDetail route={{ params: { tvId: visibleDetail.id, seasonNumber: undefined, episodeNumber: undefined } }} onBack={handleBack} />
            }
          </ErrorBoundary>
        </Animated.View>
      )}

      <View style={[styles.navBar, { paddingBottom: Math.max(insets.bottom, SPACING.xs) }]}>
        <View style={styles.navInner}>
          <TabButton
            icon="compass-outline"
            activeIcon="compass"
            label="Explore"
            isActive={activeTab === 'Explore'}
            onPress={() => handleTabChange('Explore')}
          />

          <TabButton
            icon="bookmark-outline"
            activeIcon="bookmark"
            label="Watchlist"
            isActive={activeTab === 'Watchlist'}
            onPress={() => handleTabChange('Watchlist')}
          />

          <TabButton
            icon="journal-outline"
            activeIcon="journal"
            label="Log"
            isActive={activeTab === 'Log'}
            onPress={() => handleTabChange('Log')}
          />

          <TabButton
            icon="person-outline"
            activeIcon="person"
            label="You"
            isActive={activeTab === 'You'}
            onPress={() => handleTabChange('You')}
          />
        </View>
      </View>

      {/* Wrapped Overlay */}
      {showWrapped && (
        wrappedLocked ? (
          <View style={wrappedOverlayStyles.container}>
            <LinearGradient
              colors={GRADIENTS.wrapped}
              style={StyleSheet.absoluteFill}
            />
            <TouchableOpacity
              style={[wrappedOverlayStyles.closeButton, { top: insets.top + SPACING.s }]}
              onPress={() => setShowWrapped(false)}
              activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
              accessibilityRole="button"
              accessibilityLabel="Close Wrapped"
            >
              <Ionicons name="close" size={24} color={COLORS.text.primary} />
            </TouchableOpacity>
            <View style={wrappedOverlayStyles.content}>
              <Ionicons name="lock-closed" size={48} color={COLORS.text.muted} />
              <Text style={wrappedOverlayStyles.lockTitle}>Not Yet!</Text>
              <Text style={wrappedOverlayStyles.lockSubtitle}>
                Your Sidetrack Wrapped will be available on December 15th so we can gather more data on your watching habits.
              </Text>
              <View style={wrappedOverlayStyles.countdownBox}>
                <Text style={wrappedOverlayStyles.countdownValue}>{getCountdownText()}</Text>
                <Text style={wrappedOverlayStyles.countdownLabel}>until your Wrapped is ready</Text>
              </View>
              <Text style={wrappedOverlayStyles.encourageText}>
                Keep logging movies & shows — the more you watch, the better your Wrapped will be!
              </Text>
            </View>
          </View>
        ) : (
          <WrappedScreen year={wrappedYear} onClose={() => setShowWrapped(false)} />
        )
      )}
    </View>
  );
};

const TabButton = React.memo(({ icon, activeIcon, label, isActive, onPress }: { icon: any, activeIcon: any, label: string, isActive: boolean, onPress: () => void }) => {
  const scale = useRef(new Animated.Value(isActive ? 1 : 0.94)).current;
  const indicatorAnim = useRef(new Animated.Value(isActive ? 1 : 0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: isActive ? 1 : 0.94,
        damping: 18,
        stiffness: 260,
        mass: 0.5,
        useNativeDriver: true,
      }),
      Animated.spring(indicatorAnim, {
        toValue: isActive ? 1 : 0,
        damping: 20,
        stiffness: 280,
        mass: 0.5,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isActive, scale, indicatorAnim]);

  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.tabButton}
      activeOpacity={CONFIG.LAYOUT.ACTIVE_OPACITY}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isActive }}
    >
      <Animated.View style={[styles.activeIndicatorLine, { transform: [{ scaleX: indicatorAnim }], opacity: indicatorAnim }]} />
      <Animated.View style={{ transform: [{ scale }], alignItems: 'center', gap: SPACING.xs }}>
        <Ionicons name={isActive ? activeIcon : icon} size={21} color={isActive ? COLORS.primary : COLORS.text.muted} />
        <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>{label}</Text>
      </Animated.View>
    </TouchableOpacity>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  tabScreen: {
    flex: 1,
  },
  tabScreenHidden: {
    display: 'none' as const,
  },
  detailOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: CONFIG.LAYOUT.OVERLAY_Z_INDEX,
    backgroundColor: COLORS.background,
  },
  navBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: COLORS.overlay.navBar,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLORS.border,
    zIndex: CONFIG.LAYOUT.OVERLAY_Z_INDEX + 10,
    elevation: 20,
  },
  navInner: {
    flexDirection: 'row',
    paddingTop: SPACING.s,
    paddingBottom: SPACING.xs,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    position: 'relative',
    paddingTop: SPACING.s,
    paddingBottom: SPACING.xs,
  },
  activeIndicatorLine: {
    position: 'absolute',
    top: 0,
    width: 24,
    height: 3,
    backgroundColor: COLORS.primary,
    borderRadius: BORDER_RADIUS.xs,
  },
  tabLabel: {
    fontSize: 11,
    fontFamily: FONTS.bodyMedium,
    color: COLORS.text.muted,
    letterSpacing: 0.2,
  },
  tabLabelActive: {
    color: COLORS.primary,
    fontFamily: FONTS.bodySemiBold,
  },
});

// ── Wrapped Overlay Styles ──
const wrappedOverlayStyles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
    justifyContent: 'center',
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    right: SPACING.m,
    width: 40,
    height: 40,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.overlay.light,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: SPACING.xl,
    gap: SPACING.m,
  },
  lockEmoji: {
    fontSize: 72,
    marginBottom: SPACING.s,
  },
  lockTitle: {
    color: COLORS.text.primary,
    fontFamily: FONTS.display,
    fontSize: 32,
  },
  lockSubtitle: {
    color: COLORS.text.secondary,
    fontFamily: FONTS.body,
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  countdownBox: {
    backgroundColor: COLORS.white.alpha06,
    borderRadius: BORDER_RADIUS.m,
    paddingHorizontal: SPACING.l,
    paddingVertical: SPACING.m,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.white.alpha06,
    marginTop: SPACING.s,
  },
  countdownValue: {
    color: COLORS.primary,
    fontFamily: FONTS.display,
    fontSize: 24,
  },
  countdownLabel: {
    color: COLORS.text.muted,
    fontFamily: FONTS.body,
    fontSize: 12,
    marginTop: SPACING.xs,
  },
  encourageText: {
    color: COLORS.text.muted,
    fontFamily: FONTS.body,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: SPACING.s,
  },
});
