/**
 * Motion primitives for Sidetrack Wrapped, built on React Native's Animated
 * API with the native driver wherever the property allows (transform,
 * opacity), so entrances stay at 60fps while JS is busy.
 *
 * Every primitive honours the OS "reduce motion" setting through
 * MotionContext: values jump to their end state instead of animating.
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleProp, Text, TextStyle, View, ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

export const MotionContext = createContext({ reduceMotion: false });
export const useReduceMotion = () => useContext(MotionContext).reduceMotion;

export const SPRING = { damping: 14, stiffness: 140, mass: 0.9 };
export const SOFT_SPRING = { damping: 20, stiffness: 120, mass: 1 };

/** A 0→1 value that springs in after `delay` ms on mount. */
export const useEntrance = (delay = 0, config: Partial<typeof SPRING> = SPRING) => {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.spring(v, { toValue: 1, useNativeDriver: true, ...SPRING, ...config }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduce, delay]);
  return v;
};

type RiseFrom = 'below' | 'above' | 'left' | 'right' | 'zoom';

/** Fades and springs its children into place. */
export const Rise: React.FC<{
  delay?: number;
  from?: RiseFrom;
  distance?: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}> = ({ delay = 0, from = 'below', distance = 28, style, children }) => {
  const v = useEntrance(delay);
  const transform = useMemo(() => {
    const d = (a: number, b: number) => v.interpolate({ inputRange: [0, 1], outputRange: [a, b] });
    switch (from) {
      case 'above': return [{ translateY: d(-distance, 0) }];
      case 'left': return [{ translateX: d(-distance, 0) }];
      case 'right': return [{ translateX: d(distance, 0) }];
      case 'zoom': return [{ scale: d(0.6, 1) }];
      default: return [{ translateY: d(distance, 0) }];
    }
  }, [v, from, distance]);
  const opacity = v.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1], extrapolate: 'clamp' });
  return <Animated.View style={[style, { opacity, transform }]}>{children}</Animated.View>;
};

/** Kinetic headline: each word rises in on its own beat. */
export const KineticText: React.FC<{
  text: string;
  style: StyleProp<TextStyle>;
  delay?: number;
  stagger?: number;
  center?: boolean;
}> = ({ text, style, delay = 0, stagger = 70, center }) => {
  const words = text.split(' ');
  return (
    <View
      style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: center ? 'center' : 'flex-start' }}
      accessible
      accessibilityLabel={text}
    >
      {words.map((w, i) => (
        <Rise key={`${w}-${i}`} delay={delay + i * stagger} distance={22}>
          <Text style={style}>{w}{i < words.length - 1 ? ' ' : ''}</Text>
        </Rise>
      ))}
    </View>
  );
};

const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

/** Rolls a number up from 0 with an ease-out; calls onDone at the end. */
export const CountUp: React.FC<{
  value: number;
  delay?: number;
  duration?: number;
  decimals?: number;
  format?: (n: number) => string;
  style?: StyleProp<TextStyle>;
  onDone?: () => void;
}> = ({ value, delay = 0, duration = 1400, decimals = 0, format, style, onDone }) => {
  const reduce = useReduceMotion();
  const [shown, setShown] = useState(reduce ? value : 0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    if (reduce || !Number.isFinite(value) || value === 0) {
      setShown(Number.isFinite(value) ? value : 0);
      const t = setTimeout(() => doneRef.current?.(), reduce ? 0 : delay);
      return () => clearTimeout(t);
    }
    let raf = 0;
    let start = 0;
    const tick = (ts: number) => {
      if (!start) start = ts;
      const t = Math.min(1, (ts - start) / duration);
      setShown(value * easeOutCubic(t));
      if (t < 1) raf = requestAnimationFrame(tick);
      else doneRef.current?.();
    };
    const timer = setTimeout(() => { raf = requestAnimationFrame(tick); }, delay);
    return () => { clearTimeout(timer); cancelAnimationFrame(raf); };
  }, [value, delay, duration, reduce]);

  const factor = Math.pow(10, decimals);
  const rounded = Math.round(shown * factor) / factor;
  const text = format ? format(rounded) : rounded.toFixed(decimals);
  return <Text style={style} accessibilityLabel={format ? format(value) : value.toFixed(decimals)}>{text}</Text>;
};

/** A slow, looping 0→1→0 value for ambient motion (float, pulse, drift). */
export const useLoop = (duration: number, enabled = true) => {
  const reduce = useReduceMotion();
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce || !enabled) { v.setValue(0.5); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: duration / 2, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v, duration, reduce, enabled]);
  return v;
};

let blobId = 0;
/** A soft radial glow — the building block of the mesh backgrounds. */
export const GlowBlob: React.FC<{ color: string; size: number; opacity?: number }> = ({ color, size, opacity = 0.9 }) => {
  const id = useMemo(() => `glow${++blobId}`, []);
  return (
    <Svg width={size} height={size} pointerEvents="none">
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="0.45" stopColor={color} stopOpacity={opacity * 0.45} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#${id})`} />
    </Svg>
  );
};

// Deterministic pseudo-random so confetti looks the same on every render.
const rand = (seed: number) => {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
};

/** A one-shot confetti burst from the centre of its box. */
export const Burst: React.FC<{
  colors: string[];
  delay?: number;
  count?: number;
  spread?: number;
  style?: StyleProp<ViewStyle>;
}> = ({ colors, delay = 0, count = 26, spread = 170, style }) => {
  const reduce = useReduceMotion();
  const t = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) return;
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(t, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [t, delay, reduce]);

  const pieces = useMemo(() => Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + rand(i) * 0.6;
    const dist = spread * (0.55 + rand(i + 50) * 0.6);
    return {
      dx: Math.cos(angle) * dist,
      up: Math.sin(angle) * dist - 40,
      fall: Math.sin(angle) * dist + 120 + rand(i + 9) * 80,
      rot: `${Math.round((rand(i + 3) - 0.5) * 720)}deg`,
      w: 6 + rand(i + 7) * 6,
      h: 10 + rand(i + 11) * 8,
      round: rand(i + 13) > 0.6,
      color: colors[i % colors.length],
    };
  }), [count, spread, colors]);

  if (reduce) return null;
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', left: '50%', top: '50%', width: 0, height: 0 }, style]}>
      {pieces.map((p, i) => (
        <Animated.View
          key={i}
          style={{
            position: 'absolute',
            width: p.w,
            height: p.round ? p.w : p.h,
            borderRadius: p.round ? p.w / 2 : 2,
            backgroundColor: p.color,
            opacity: t.interpolate({ inputRange: [0, 0.05, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateX: t.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
              { translateY: t.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, p.up, p.fall] }) },
              { rotate: t.interpolate({ inputRange: [0, 1], outputRange: ['0deg', p.rot] }) },
            ],
          }}
        />
      ))}
    </View>
  );
};

/** Bar that grows from the left edge to `fraction` of its track. */
export const GrowBar: React.FC<{
  fraction: number;
  color: string;
  delay?: number;
  height?: number;
  track?: string;
}> = ({ fraction, color, delay = 0, height = 14, track = 'rgba(255,255,255,0.08)' }) => {
  const v = useEntrance(delay, SOFT_SPRING);
  const [w, setW] = useState(0);
  const f = Math.max(0.04, Math.min(1, Number.isFinite(fraction) ? fraction : 0));
  return (
    <View
      style={{ height, borderRadius: height / 2, backgroundColor: track, overflow: 'hidden' }}
      onLayout={e => setW(e.nativeEvent.layout.width)}
    >
      <Animated.View
        style={{
          width: w * f,
          height,
          borderRadius: height / 2,
          backgroundColor: color,
          transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-w * f, 0], extrapolate: 'clamp' }) }],
        }}
      />
    </View>
  );
};
