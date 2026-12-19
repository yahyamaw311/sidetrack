/**
 * Entry point to Sidetrack Wrapped: a living gradient card with drifting
 * glows, a light sweep and a teaser of the year's numbers. `compact` is the
 * slim banner used at the top of the Log tab.
 */
import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableWithoutFeedback, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FONTS, SPACING } from '../../constants/theme';
import { useAppStore } from '../../store/appStore';
import { availableWrappedYears, buildWrapped, defaultWrappedYear, formatNumber } from '../../services/WrappedService';
import { GlowBlob, useLoop } from './motion';

export const WrappedEntryCard: React.FC<{ onPress: () => void; compact?: boolean }> = ({ onPress, compact }) => {
  const movies = useAppStore(s => s.watchedMovies);
  const episodes = useAppStore(s => s.watchedEpisodes);
  const teaser = useMemo(() => {
    const years = availableWrappedYears(movies, episodes);
    if (!years.length) return null;
    const d = buildWrapped(defaultWrappedYear(years), movies, episodes);
    return { year: d.year, partial: d.isPartialYear, hours: d.hours, titles: d.uniqueMovies + d.uniqueShows };
  }, [movies, episodes]);

  const drift = useLoop(9000);
  const sweep = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(2200),
      Animated.timing(sweep, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(sweep, { toValue: 0, duration: 0, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [sweep]);

  const squeeze = (to: number) => Animated.spring(press, { toValue: to, useNativeDriver: true, damping: 15, stiffness: 220 }).start();
  const open = () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); onPress(); };

  const year = teaser?.year ?? new Date().getFullYear();
  const title = teaser ? `Your ${year} Wrapped${teaser.partial ? ' so far' : ''}` : 'Sidetrack Wrapped';
  const sub = teaser
    ? `${formatNumber(teaser.hours)} hour${teaser.hours === 1 ? '' : 's'} · ${teaser.titles} title${teaser.titles === 1 ? '' : 's'} · tap to play`
    : 'Log your first watch to start your year in review';
  const h = compact ? 76 : 168;

  return (
    <TouchableWithoutFeedback
      onPress={open}
      onPressIn={() => squeeze(0.97)}
      onPressOut={() => squeeze(1)}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint="Opens your year in review"
    >
      <Animated.View style={[styles.wrap, { height: h, transform: [{ scale: press }] }]}>
        <LinearGradient colors={['#170B3B', '#3B1D8F', '#0E5E4B']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        <Animated.View style={[styles.blob, { left: -60, top: -80, transform: [{ translateX: drift.interpolate({ inputRange: [0, 1], outputRange: [-10, 50] }) }] }]}>
          <GlowBlob color="#C8A555" size={compact ? 180 : 260} opacity={0.75} />
        </Animated.View>
        <Animated.View style={[styles.blob, { right: -70, bottom: -90, transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: [20, -30] }) }] }]}>
          <GlowBlob color="#EF6461" size={compact ? 180 : 260} opacity={0.6} />
        </Animated.View>
        <Animated.View
          pointerEvents="none"
          style={[styles.sweep, { transform: [{ translateX: sweep.interpolate({ inputRange: [0, 1], outputRange: [-160, 520] }) }, { rotate: '20deg' }] }]}
        >
          <LinearGradient colors={['transparent', 'rgba(255,255,255,0.22)', 'transparent']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </Animated.View>

        {compact ? (
          <View style={styles.compactRow}>
            <View style={styles.icon}><Ionicons name="sparkles" size={20} color="#fff" /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.compactTitle} numberOfLines={1}>{title}</Text>
              <Text style={styles.sub} numberOfLines={1}>{sub}</Text>
            </View>
            <Ionicons name="play-circle" size={30} color="#fff" />
          </View>
        ) : (
          <View style={styles.content}>
            <View style={styles.topRow}>
              <Text style={styles.overline}>Year in review</Text>
              <View style={styles.badge}><Text style={styles.badgeText}>{year}</Text></View>
            </View>
            <Text style={styles.title} numberOfLines={2}>{title}</Text>
            <View style={styles.bottomRow}>
              <Text style={styles.sub} numberOfLines={2}>{sub}</Text>
              <View style={styles.play}><Ionicons name="play" size={20} color="#170B3B" /></View>
            </View>
          </View>
        )}
      </Animated.View>
    </TouchableWithoutFeedback>
  );
};

const styles = StyleSheet.create({
  wrap: { borderRadius: 24, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)' },
  blob: { position: 'absolute' },
  sweep: { position: 'absolute', top: -80, bottom: -80, width: 80 },
  content: { flex: 1, padding: SPACING.m, justifyContent: 'space-between' },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  overline: { fontFamily: FONTS.bodySemiBold, fontSize: 11, letterSpacing: 2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.8)' },
  badge: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: 'rgba(255,255,255,0.18)' },
  badgeText: { fontFamily: FONTS.heading, fontSize: 12, color: '#fff' },
  title: { fontFamily: FONTS.display, fontSize: 28, lineHeight: 32, letterSpacing: -0.8, color: '#fff' },
  bottomRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m },
  sub: { flex: 1, fontFamily: FONTS.bodyMedium, fontSize: 13, color: 'rgba(255,255,255,0.8)' },
  play: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  compactRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACING.m, paddingHorizontal: SPACING.m },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  compactTitle: { fontFamily: FONTS.heading, fontSize: 16, color: '#fff' },
});
