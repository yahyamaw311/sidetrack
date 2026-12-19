import React, { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, BackHandler, Animated, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';

import { COLORS, FONTS, SPACING, BORDER_RADIUS } from '../constants/theme';
import { CONFIG } from '../constants/config';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { EpisodeDetail } from '../screens/EpisodeDetail';
import { MovieDetail } from '../screens/MovieDetail';
import { DiscoveryScreen } from '../screens/DiscoveryScreen';
import { WatchlistScreen } from '../screens/WatchlistScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { WrappedScreen } from '../screens/WrappedScreen';
import { HistoryPreset } from '../hooks/useHistoryData';
import { scrollTabToTop } from '../hooks/useScrollToTop';
import { SearchResult } from '../types';
import { NetworkBanner } from '../components/NetworkBanner';

type TabRoute = 'Explore' | 'Watchlist' | 'Log' | 'You';
type TitleRef = { id: number; type: 'tv' | 'movie' };

export const MainNavigation = () => {
  const { height: screenHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<TabRoute>('Explore');
  const [mountedTabs, setMountedTabs] = useState<Set<TabRoute>>(new Set(['Explore']));
  /** The title shown on top of the tabs, or null. It belongs to the active tab. */
  const [detail, setDetail] = useState<TitleRef | null>(null);
  const [showWrapped, setShowWrapped] = useState(false);

  // Detail transition animation: 0 = hidden, 1 = shown
  const detailAnim = useRef(new Animated.Value(0)).current;
  const isClosing = useRef(false);

  useEffect(() => {
    return () => detailAnim.stopAnimation();
  }, [detailAnim]);

  // Screens with their own internal "back" (drill-down, search) register it here.
  const historyBackRef = useRef<(() => boolean) | null>(null);
  const discoveryBackRef = useRef<(() => boolean) | null>(null);
  // Stable registration callbacks (inline lambdas re-ran child effects every render)
  const registerHistoryBack = useCallback((fn: (() => boolean) | null) => { historyBackRef.current = fn; }, []);
  const registerDiscoveryBack = useCallback((fn: (() => boolean) | null) => { discoveryBackRef.current = fn; }, []);

  const openDetail = useCallback((id: number, type: 'tv' | 'movie') => {
    isClosing.current = false;
    detailAnim.stopAnimation();
    detailAnim.setValue(0);
    setDetail({ id, type });
    // Defer animation to next frame so the component mounts first
    requestAnimationFrame(() => {
      if (isClosing.current) return;
      Animated.spring(detailAnim, {
        toValue: 1,
        damping: 26,
        stiffness: 320,
        mass: 0.7,
        overshootClamping: false,
        restDisplacementThreshold: 0.01,
        restSpeedThreshold: 0.01,
        useNativeDriver: true,
      }).start();
    });
  }, [detailAnim]);

  /** Safe at any moment, including while the detail is still opening. */
  const closeDetail = useCallback(() => {
    if (isClosing.current) return;
    isClosing.current = true;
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
    }).start(({ finished }) => {
      if (!finished) return; // another title was opened meanwhile
      isClosing.current = false;
      setDetail(null);
    });
  }, [detailAnim]);

  // Wrapped picks its own year (the current one if it has logs).
  const handleOpenWrapped = useCallback(() => setShowWrapped(true), []);
  const handleCloseWrapped = useCallback(() => setShowWrapped(false), []);

  const handleTabChange = useCallback((tab: TabRoute) => {
    Haptics.selectionAsync();
    if (detail) closeDetail();

    if (tab === activeTab) {
      // Tapping the active tab: close the title on top, else go back inside the tab, else scroll to the top
      if (detail) return;
      const wentBack = (tab === 'Explore' && discoveryBackRef.current?.()) || (tab === 'Log' && historyBackRef.current?.());
      if (!wentBack) scrollTabToTop(tab);
      return;
    }

    // Lazy-mount the tab on first visit
    setMountedTabs(prev => (prev.has(tab) ? prev : new Set(prev).add(tab)));
    setActiveTab(tab);
  }, [activeTab, detail, closeDetail]);

  const [logPreset, setLogPreset] = useState<HistoryPreset | null>(null);
  const openLog = useCallback((preset: HistoryPreset) => {
    setLogPreset({ ...preset });
    handleTabChange('Log');
  }, [handleTabChange]);
  const goToWatchlist = useCallback(() => handleTabChange('Watchlist'), [handleTabChange]);
  const goToExplore = useCallback(() => handleTabChange('Explore'), [handleTabChange]);

  const handleSelectShow = useCallback((show: SearchResult) => {
    if (show.media_type !== 'person') openDetail(show.id, show.media_type);
  }, [openDetail]);
  const handleSelectMovieId = useCallback((id: number) => openDetail(id, 'movie'), [openDetail]);
  const handleSelectShowId = useCallback((id: number) => openDetail(id, 'tv'), [openDetail]);

  // Android back button: always undo whatever is on top first
  useEffect(() => {
    const onBackPress = () => {
      if (showWrapped) {
        setShowWrapped(false);
        return true;
      }
      if (detail) {
        closeDetail();
        return true;
      }
      if (activeTab === 'Log' && historyBackRef.current?.()) return true;
      if (activeTab === 'Explore' && discoveryBackRef.current?.()) return true;
      if (activeTab !== 'Explore') {
        setActiveTab('Explore');
        return true;
      }
      return false; // let the system handle it (exit app)
    };

    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [showWrapped, activeTab, detail, closeDetail]);

  /** Visible tab or not; tabs under an open title are also hidden from screen readers. */
  const tabProps = (tab: TabRoute) => ({
    style: [styles.tabScreen, activeTab !== tab && styles.tabScreenHidden],
    accessibilityElementsHidden: !!detail || showWrapped,
    importantForAccessibility: (detail || showWrapped ? 'no-hide-descendants' : 'auto') as 'no-hide-descendants' | 'auto',
  });

  return (
    <View style={styles.container}>
      <NetworkBanner />
      {/* Tab screens — lazy mounted, each wrapped in its own ErrorBoundary */}
      <View {...tabProps('Explore')}>
        <ErrorBoundary fallbackLabel="Explore">
          <DiscoveryScreen onSelectShow={handleSelectShow} onBackRef={registerDiscoveryBack} />
        </ErrorBoundary>
      </View>
      {mountedTabs.has('Watchlist') && (
        <View {...tabProps('Watchlist')}>
          <ErrorBoundary fallbackLabel="Watchlist">
            <WatchlistScreen onSelectShow={openDetail} onNavigateToExplore={goToExplore} />
          </ErrorBoundary>
        </View>
      )}
      {mountedTabs.has('Log') && (
        <View {...tabProps('Log')}>
          <ErrorBoundary fallbackLabel="Watch Log">
            <HistoryScreen
              onSelectMovie={handleSelectMovieId}
              onSelectShow={handleSelectShowId}
              onOpenWrapped={handleOpenWrapped}
              onNavigateToExplore={goToExplore}
              onBackRef={registerHistoryBack}
              preset={logPreset}
            />
          </ErrorBoundary>
        </View>
      )}
      {mountedTabs.has('You') && (
        <View {...tabProps('You')}>
          <ErrorBoundary fallbackLabel="Profile">
            <ProfileScreen onOpenWrapped={handleOpenWrapped} onOpenLog={openLog} onOpenWatchlist={goToWatchlist} />
          </ErrorBoundary>
        </View>
      )}

      {/* Detail overlay — animated slide-up */}
      {detail && (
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
          <ErrorBoundary key={`${detail.type}_${detail.id}`} fallbackLabel={detail.type === 'movie' ? 'Movie Detail' : 'Show Detail'}>
            {detail.type === 'movie'
              ? <MovieDetail route={{ params: { movieId: detail.id } }} onBack={closeDetail} />
              : <EpisodeDetail route={{ params: { tvId: detail.id } }} onBack={closeDetail} />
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

      {/* Wrapped story overlay */}
      {showWrapped && (
        <View style={wrappedOverlayStyles.container}>
          <ErrorBoundary fallbackLabel="Wrapped">
            <WrappedScreen onClose={handleCloseWrapped} />
          </ErrorBoundary>
        </View>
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
    backgroundColor: COLORS.background,
  },
});
