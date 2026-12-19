import React, { useCallback, useEffect } from 'react';
import { View, Text, StyleSheet, StatusBar, TouchableOpacity } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { Ionicons } from '@expo/vector-icons';
import {
  SpaceGrotesk_500Medium,
  SpaceGrotesk_600SemiBold,
  SpaceGrotesk_700Bold,
} from '@expo-google-fonts/space-grotesk';
import {
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
} from '@expo-google-fonts/inter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MainNavigation } from './src/navigation/MainNavigation';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { GDPRConsentModal } from './src/components/GDPRConsentModal';
import { ApiKeyModal } from './src/components/ApiKeyModal';
import { NetworkProvider } from './src/contexts/NetworkContext';
import { ErrorNotifierProvider } from './src/contexts/ErrorNotifier';
import { useAppStore } from './src/store/appStore';
import { tmdbService } from './src/services/tmdbService';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, TYPE } from './src/constants/theme';

// Keep the splash screen visible while we load fonts and user data
SplashScreen.preventAutoHideAsync().catch(() => { /* already hidden (fast refresh) */ });

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
      gcTime: 10 * 60 * 1000, // 10 minutes
      refetchOnWindowFocus: false,
      // Our queries fall back to saved copies themselves, so they must also run offline.
      networkMode: 'always',
    },
  },
});

/** Reload what is on screen once the connection is back, or a new API key is saved. */
const useRefetchWhenReachable = () => {
  useEffect(() => useAppStore.subscribe((state, prev) => {
    const backOnline = prev.isOffline && !state.isOffline;
    const keyChanged = prev.hydrated && prev.tmdbApiKey !== state.tmdbApiKey;
    if (!backOnline && !keyChanged) return;
    tmdbService.clearCache();
    queryClient.invalidateQueries();
  }), []);
};

/** Shown instead of a blank screen when local storage can't be read on boot. */
const BootError: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => (
  <View style={styles.bootError} accessibilityRole="alert">
    <View style={styles.bootIcon}>
      <Ionicons name="alert-circle-outline" size={36} color={COLORS.coral} />
    </View>
    <Text style={styles.bootTitle}>Couldn't open your diary</Text>
    <Text style={styles.bootBody}>
      Sidetrack couldn't read its saved data. Nothing has been deleted. Try again, and if it keeps happening restart the app.
    </Text>
    <Text style={styles.bootDetail} numberOfLines={3}>{message}</Text>
    <TouchableOpacity style={styles.bootButton} onPress={onRetry} accessibilityRole="button" accessibilityLabel="Try again">
      <Ionicons name="refresh" size={18} color={COLORS.text.inverse} />
      <Text style={styles.bootButtonText}>Try again</Text>
    </TouchableOpacity>
  </View>
);

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    SpaceGrotesk_500Medium,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
  });

  const hydrated = useAppStore(s => s.hydrated);
  const bootError = useAppStore(s => s.bootError);
  const consentGiven = useAppStore(s => s.consentGiven);
  const boot = useAppStore(s => s.boot);

  useEffect(() => { boot(); }, [boot]);
  useRefetchWhenReachable();

  // Fonts failing to load must not brick the app: fall back to system fonts.
  const fontsReady = fontsLoaded || !!fontError;
  const ready = fontsReady && (hydrated || !!bootError);

  const onLayoutRootView = useCallback(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <NetworkProvider>
        <ErrorNotifierProvider>
          <QueryClientProvider client={queryClient}>
            <View style={styles.container} onLayout={onLayoutRootView}>
              <StatusBar barStyle="light-content" backgroundColor={COLORS.background} translucent={false} />
              {bootError && !hydrated ? (
                <BootError message={bootError} onRetry={boot} />
              ) : (
                <ErrorBoundary>
                  {/* Screens load data as soon as they mount: wait for consent. */}
                  {consentGiven !== null && <MainNavigation />}
                  <GDPRConsentModal />
                  <ApiKeyModal />
                </ErrorBoundary>
              )}
            </View>
          </QueryClientProvider>
        </ErrorNotifierProvider>
      </NetworkProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  bootError: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    gap: SPACING.m,
  },
  bootIcon: {
    width: 72,
    height: 72,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.coralMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bootTitle: { ...TYPE.title, color: COLORS.text.primary, textAlign: 'center' },
  bootBody: { ...TYPE.body, color: COLORS.text.secondary, textAlign: 'center' },
  bootDetail: { ...TYPE.caption, color: COLORS.text.muted, textAlign: 'center' },
  bootButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.l,
    paddingVertical: SPACING.ms,
    borderRadius: BORDER_RADIUS.round,
    marginTop: SPACING.s,
  },
  bootButtonText: { fontFamily: FONTS.bodySemiBold, fontSize: 15, color: COLORS.text.inverse },
});
