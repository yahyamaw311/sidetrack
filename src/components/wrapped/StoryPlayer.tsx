/**
 * Full-screen story player for Wrapped.
 *
 * Tap right / left half → next / previous slide. Swipe left / right does the same,
 * press and hold pauses, pull down closes. Segmented bars fill over each
 * slide's duration. Auto-advance pauses while the app is in the background
 * and is off entirely with a screen reader (Previous/Next buttons appear).
 * On web, ←/→/Space/Esc work too.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, AppState, Easing, PanResponder, Platform, StyleSheet, Text, TouchableOpacity, View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { FONTS, SPACING } from '../../constants/theme';
import { AuroraBackground, Palette } from './AuroraBackground';
import { useReduceMotion } from './motion';

export interface StorySlide {
  key: string;
  /** Spoken summary for screen readers. */
  label: string;
  palette: Palette;
  /** ms before auto-advancing; null = stay until the user moves on. */
  duration: number | null;
  render: () => React.ReactNode;
}

interface StoryControls {
  index: number;
  count: number;
  goTo: (i: number) => void;
  next: () => void;
  prev: () => void;
}

const StoryContext = createContext<StoryControls>({ index: 0, count: 0, goTo: () => {}, next: () => {}, prev: () => {} });
export const useStory = () => useContext(StoryContext);

const HOLD_MS = 200;
const SWIPE_PX = 60;
const CLOSE_PX = 120;

export const StoryPlayer: React.FC<{
  slides: StorySlide[];
  title: string;
  onClose: () => void;
}> = ({ slides, title, onClose }) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();

  const [index, setIndex] = useState(0);
  const [exiting, setExiting] = useState<{ index: number; dir: number } | null>(null);
  const [dir, setDir] = useState(1);
  const [held, setHeld] = useState(false);
  const [appActive, setAppActive] = useState(true);
  const [screenReader, setScreenReader] = useState(false);

  const safeIndex = Math.min(index, Math.max(0, slides.length - 1));
  const slide = slides[safeIndex];

  // ── Pause sources ──
  useEffect(() => {
    const sub = AppState.addEventListener('change', s => setAppActive(s === 'active'));
    // react-native-web can't detect screen readers (it reports one as always
    // on), so only trust this on native; web gets keyboard + visible arrows.
    if (Platform.OS !== 'web') AccessibilityInfo.isScreenReaderEnabled().then(setScreenReader).catch(() => {});
    const sr = AccessibilityInfo.addEventListener('screenReaderChanged', v => { if (Platform.OS !== 'web') setScreenReader(v); });
    return () => { sub.remove(); sr.remove(); };
  }, []);

  // ── Navigation ──
  const indexRef = useRef(safeIndex);
  indexRef.current = safeIndex;
  const goTo = useCallback((target: number) => {
    const cur = indexRef.current;
    const nextIndex = Math.max(0, Math.min(slides.length - 1, target));
    if (nextIndex === cur) return;
    const d = nextIndex > cur ? 1 : -1;
    indexRef.current = nextIndex;
    setDir(d);
    setExiting({ index: cur, dir: d });
    setIndex(nextIndex);
    Haptics.selectionAsync().catch(() => {});
  }, [slides.length]);
  const next = useCallback(() => goTo(safeIndex + 1), [goTo, safeIndex]);
  const prev = useCallback(() => goTo(safeIndex - 1), [goTo, safeIndex]);

  // ── Progress of the current segment ──
  const progress = useRef(new Animated.Value(0)).current;
  const progressAt = useRef(0);
  const paused = held || !appActive || screenReader || slide?.duration == null;

  useEffect(() => { progress.setValue(0); progressAt.current = 0; }, [safeIndex, progress]);

  const slideKey = slide?.key;
  const slideDuration = slide?.duration ?? null;
  useEffect(() => {
    if (slideDuration == null) { progress.setValue(slideKey ? 1 : 0); return; }
    if (paused) return;
    const remaining = slideDuration * (1 - progressAt.current);
    const anim = Animated.timing(progress, { toValue: 1, duration: Math.max(0, remaining), easing: Easing.linear, useNativeDriver: true });
    const forIndex = safeIndex;
    anim.start(({ finished }) => { if (finished) goTo(forIndex + 1); });
    return () => {
      anim.stop();
      // On the native driver this callback is async: ignore it if we've moved on.
      progress.stopAnimation(v => { if (indexRef.current === forIndex) progressAt.current = v; });
    };
  }, [paused, safeIndex, slideKey, slideDuration, progress, goTo]);

  // ── Gestures ──
  const parallax = useRef(new Animated.Value(0)).current;
  const pull = useRef(new Animated.Value(0)).current;
  const handlers = useRef({ next, prev, onClose, width });
  handlers.current = { next, prev, onClose, width };
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heldRef = useRef(false);

  const springBack = () => {
    Animated.parallel([
      Animated.spring(parallax, { toValue: 0, useNativeDriver: true, damping: 18, stiffness: 160 }),
      Animated.spring(pull, { toValue: 0, useNativeDriver: true, damping: 18, stiffness: 200 }),
    ]).start();
  };

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 12 || Math.abs(g.dy) > 12,
    onPanResponderGrant: () => {
      heldRef.current = false;
      holdTimer.current = setTimeout(() => { heldRef.current = true; setHeld(true); }, HOLD_MS);
    },
    onPanResponderMove: (_, g) => {
      if (Math.abs(g.dx) > 8 || Math.abs(g.dy) > 8) {
        if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
      }
      if (Math.abs(g.dx) > Math.abs(g.dy)) parallax.setValue(g.dx);
      else if (g.dy > 0) pull.setValue(g.dy);
    },
    onPanResponderRelease: (e, g) => {
      if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
      const wasHeld = heldRef.current;
      heldRef.current = false;
      setHeld(false);
      springBack();
      const h = handlers.current;
      if (Math.abs(g.dx) > SWIPE_PX && Math.abs(g.dx) > Math.abs(g.dy)) {
        if (g.dx < 0) h.next(); else h.prev();
        return;
      }
      if (g.dy > CLOSE_PX && g.dy > Math.abs(g.dx)) { h.onClose(); return; }
      if (wasHeld) return;
      if (Math.abs(g.dx) < 10 && Math.abs(g.dy) < 10) {
        if (e.nativeEvent.pageX < h.width * 0.3) h.prev(); else h.next();
      }
    },
    onPanResponderTerminate: () => {
      if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
      heldRef.current = false;
      setHeld(false);
      springBack();
    },
  }), [parallax, pull]);

  useEffect(() => () => { if (holdTimer.current) clearTimeout(holdTimer.current); }, []);

  // ── Web keyboard ──
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') handlers.current.next();
      else if (e.key === 'ArrowLeft') handlers.current.prev();
      else if (e.key === 'Escape') handlers.current.onClose();
      else if (e.key === ' ') { e.preventDefault(); setHeld(h => !h); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Announce slide changes for screen readers.
  const slideLabel = slide?.label;
  useEffect(() => {
    if (screenReader && slideLabel) AccessibilityInfo.announceForAccessibility(slideLabel);
  }, [screenReader, slideLabel]);

  // Chrome fades while holding, like a paused story.
  const chrome = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.timing(chrome, { toValue: held ? 0 : 1, duration: 180, useNativeDriver: true }).start();
  }, [held, chrome]);

  const controls = useMemo(
    () => ({ index: safeIndex, count: slides.length, goTo, next, prev }),
    [safeIndex, slides.length, goTo, next, prev],
  );

  if (!slide) return null;

  const stageStyle = {
    transform: [
      { translateY: pull.interpolate({ inputRange: [0, 400], outputRange: [0, 200], extrapolate: 'clamp' }) },
      { scale: pull.interpolate({ inputRange: [0, 400], outputRange: [1, 0.9], extrapolate: 'clamp' }) },
    ],
    borderRadius: 0,
  };

  return (
    <StoryContext.Provider value={controls}>
      <View style={styles.root}>
        <Animated.View style={[styles.root, stageStyle]} {...pan.panHandlers}>
          <AuroraBackground palette={slide.palette} parallax={parallax} />

          {exiting && slides[exiting.index] && exiting.index !== safeIndex && (
            <SlideFrame
              key={`${slides[exiting.index].key}-out`}
              mode="exit"
              dir={exiting.dir}
              reduceMotion={reduceMotion}
              topInset={insets.top}
              bottomInset={insets.bottom}
              onDone={() => setExiting(e => (e && e.index === exiting.index ? null : e))}
            >
              {slides[exiting.index].render()}
            </SlideFrame>
          )}
          <SlideFrame
            key={slide.key}
            mode="enter"
            dir={dir}
            reduceMotion={reduceMotion}
            topInset={insets.top}
            bottomInset={insets.bottom}
            parallax={parallax}
          >
            {slide.render()}
          </SlideFrame>
        </Animated.View>

        {/* Chrome: progress + title + close */}
        <Animated.View style={[styles.chrome, { paddingTop: insets.top + SPACING.s, opacity: chrome }]} pointerEvents="box-none">
          <View style={styles.segments} pointerEvents="none">
            {slides.map((s, i) => (
              <View key={s.key} style={styles.segment}>
                <Animated.View
                  style={[
                    styles.segmentFill,
                    {
                      transform: [{
                        scaleX: i < safeIndex ? 1 : i > safeIndex ? 0 : progress,
                      }],
                    },
                  ]}
                />
              </View>
            ))}
          </View>
          <View style={styles.titleRow} pointerEvents="box-none">
            <View style={styles.brand} pointerEvents="none">
              <View style={styles.brandDot} />
              <Text style={styles.brandText}>{title}</Text>
              {held && <Text style={styles.pausedText}>Paused</Text>}
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={12}
              style={styles.close}
              accessibilityRole="button"
              accessibilityLabel="Close Wrapped"
            >
              <Ionicons name="close" size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        </Animated.View>

        {(screenReader || Platform.OS === 'web') && (
          <View style={[styles.a11yNav, { bottom: insets.bottom + SPACING.m }]}>
            <TouchableOpacity onPress={prev} disabled={safeIndex === 0} style={styles.a11yBtn} accessibilityRole="button" accessibilityLabel="Previous slide">
              <Ionicons name="chevron-back" size={22} color="#fff" />
            </TouchableOpacity>
            <Text style={styles.a11yCount}>{safeIndex + 1} / {slides.length}</Text>
            <TouchableOpacity onPress={next} disabled={safeIndex === slides.length - 1} style={styles.a11yBtn} accessibilityRole="button" accessibilityLabel="Next slide">
              <Ionicons name="chevron-forward" size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        )}
      </View>
    </StoryContext.Provider>
  );
};

/** Enter: slide + scale in from the travel direction. Exit: drift out the other way and fade. */
const SlideFrame: React.FC<{
  mode: 'enter' | 'exit';
  dir: number;
  reduceMotion: boolean;
  topInset: number;
  bottomInset: number;
  parallax?: Animated.Value;
  onDone?: () => void;
  children: React.ReactNode;
}> = ({ mode, dir, reduceMotion, topInset, bottomInset, parallax, onDone, children }) => {
  const v = useRef(new Animated.Value(mode === 'enter' ? (reduceMotion ? 1 : 0) : 1)).current;
  const still = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (mode === 'enter') {
      if (reduceMotion) return;
      const a = Animated.spring(v, { toValue: 1, useNativeDriver: true, damping: 20, stiffness: 170, mass: 0.8 });
      a.start();
      return () => a.stop();
    }
    const a = Animated.timing(v, { toValue: 2, duration: reduceMotion ? 120 : 320, easing: Easing.in(Easing.quad), useNativeDriver: true });
    a.start(() => onDone?.());
    return () => a.stop();
  }, []);

  const travel = 70 * dir;
  const opacity = v.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0], extrapolate: 'clamp' });
  const translateX = Animated.add(
    v.interpolate({ inputRange: [0, 1, 2], outputRange: reduceMotion ? [0, 0, 0] : [travel, 0, -travel * 0.6], extrapolate: 'clamp' }),
    (parallax ?? still).interpolate({ inputRange: [-400, 400], outputRange: [-60, 60], extrapolate: 'clamp' }),
  );
  const scale = v.interpolate({ inputRange: [0, 1, 2], outputRange: reduceMotion ? [1, 1, 1] : [0.92, 1, 1.06], extrapolate: 'clamp' });

  return (
    <Animated.View
      pointerEvents={mode === 'exit' ? 'none' : 'box-none'}
      style={[
        StyleSheet.absoluteFill,
        { paddingTop: topInset + 64, paddingBottom: bottomInset + SPACING.l, opacity, transform: [{ translateX }, { scale }] },
      ]}
    >
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050508', overflow: 'hidden' },
  chrome: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: SPACING.m, gap: SPACING.s },
  segments: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' },
  segmentFill: { flex: 1, backgroundColor: '#fff', borderRadius: 2, transformOrigin: 'left' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C8A555' },
  brandText: { fontFamily: FONTS.heading, fontSize: 13, color: 'rgba(255,255,255,0.85)', letterSpacing: 0.3 },
  pausedText: { fontFamily: FONTS.bodySemiBold, fontSize: 11, color: 'rgba(255,255,255,0.6)', marginLeft: 4 },
  close: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  a11yNav: {
    position: 'absolute', left: SPACING.l, right: SPACING.l, flexDirection: 'row',
    alignItems: 'center', justifyContent: 'space-between',
  },
  a11yBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.35)' },
  a11yCount: { fontFamily: FONTS.bodySemiBold, color: '#fff' },
});
