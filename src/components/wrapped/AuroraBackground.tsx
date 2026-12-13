/**
 * Living mesh-gradient background for Wrapped slides.
 *
 * - A dark base gradient plus three soft radial glows that drift on a slow loop.
 * - When the palette changes, the new layer crossfades in over the old one.
 * - `parallax` (the horizontal drag distance) pushes each glow by a different
 *   depth factor so the background moves with your finger.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { GlowBlob, useLoop, useReduceMotion } from './motion';

export type Palette = [string, string, string];

interface Layer { id: number; palette: Palette }

let layerSeq = 0;

export const AuroraBackground: React.FC<{ palette: Palette; parallax?: Animated.Value }> = ({ palette, parallax }) => {
  const [layers, setLayers] = useState<Layer[]>(() => [{ id: ++layerSeq, palette }]);
  const key = palette.join();
  const lastKey = useRef(key);

  useEffect(() => {
    if (lastKey.current === key) return;
    lastKey.current = key;
    setLayers(prev => [...prev.slice(-1), { id: ++layerSeq, palette }]);
  }, [key, palette]);

  const settle = (id: number) => setLayers(prev => (prev[prev.length - 1]?.id === id ? prev.slice(-1) : prev));

  return (
    <>
      {layers.map((l, i) => (
        <AuroraLayer key={l.id} palette={l.palette} fadeIn={i > 0} onShown={() => settle(l.id)} parallax={parallax} />
      ))}
    </>
  );
};

const AuroraLayer: React.FC<{
  palette: Palette;
  fadeIn: boolean;
  onShown: () => void;
  parallax?: Animated.Value;
}> = ({ palette, fadeIn, onShown, parallax }) => {
  const { width, height } = useWindowDimensions();
  const reduce = useReduceMotion();
  const opacity = useRef(new Animated.Value(fadeIn && !reduce ? 0 : 1)).current;
  const drift = useLoop(16000);
  const drift2 = useLoop(11000);

  useEffect(() => {
    if (!fadeIn || reduce) { onShown(); return; }
    const a = Animated.timing(opacity, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true });
    a.start(({ finished }) => finished && onShown());
    return () => a.stop();
    // onShown is recreated by the parent each render; run once per layer.
  }, []);

  const still = useRef(new Animated.Value(0)).current;
  const drag = parallax ?? still;
  const size = Math.max(width, height) * 1.05;
  const px = (depth: number) =>
    drag.interpolate({ inputRange: [-width, width], outputRange: [-width * depth, width * depth], extrapolate: 'clamp' });
  const lerp = (v: Animated.Value, a: number, b: number) => v.interpolate({ inputRange: [0, 1], outputRange: [a, b] });

  const [base, mid, glow] = palette;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity, overflow: 'hidden' }]}>
      <LinearGradient colors={[base, '#050508']} start={{ x: 0.2, y: 0 }} end={{ x: 0.8, y: 1 }} style={StyleSheet.absoluteFill} />
      <Animated.View
        style={[styles.blob, {
          left: -size * 0.35, top: -size * 0.3,
          transform: [
            { translateX: Animated.add(lerp(drift, -30, 60), px(0.12)) },
            { translateY: lerp(drift2, -20, 50) },
            { scale: lerp(drift, 0.95, 1.12) },
          ],
        }]}
      >
        <GlowBlob color={mid} size={size} opacity={0.95} />
      </Animated.View>
      <Animated.View
        style={[styles.blob, {
          left: width - size * 0.55, top: height * 0.35,
          transform: [
            { translateX: Animated.add(lerp(drift2, 40, -50), px(0.22)) },
            { translateY: lerp(drift, 30, -60) },
            { scale: lerp(drift2, 1.08, 0.9) },
          ],
        }]}
      >
        <GlowBlob color={glow} size={size * 0.9} opacity={0.7} />
      </Animated.View>
      <Animated.View
        style={[styles.blob, {
          left: -size * 0.3, top: height - size * 0.45,
          transform: [
            { translateX: Animated.add(lerp(drift, 20, -40), px(0.32)) },
            { translateY: lerp(drift2, 0, -40) },
          ],
        }]}
      >
        <GlowBlob color={mid} size={size * 0.8} opacity={0.6} />
      </Animated.View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  blob: { position: 'absolute' },
});
