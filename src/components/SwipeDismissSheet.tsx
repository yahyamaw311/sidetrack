import React, { useRef, useEffect } from 'react';
import { View, StyleSheet, Animated, PanResponder, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { COLORS, SPACING, BORDER_RADIUS } from '../constants/theme';

interface SwipeDismissSheetProps {
  children: React.ReactNode;
  onDismiss: () => void;
  // Animate the whole sheet up from the bottom when it first appears.
  animateIn?: boolean;
  showHandle?: boolean;
}

const DISMISS_FRACTION = 0.28;   // drag more than ~28% of the screen height → dismiss
const DISMISS_VELOCITY = 1.0;    // flick velocity (px/ms) also dismisses

/**
 * A full-height sheet that can be swiped down from the handle (or anywhere in the
 * handle row) to dismiss. Sits on COLORS.background so it looks like an opaque screen.
 */
export const SwipeDismissSheet: React.FC<SwipeDismissSheetProps> = ({
  children,
  onDismiss,
  animateIn = true,
  showHandle = true,
}) => {
  const { height } = useWindowDimensions();
  // Sheets open in a full-screen Modal: without this the header sits under the notch.
  const insets = useSafeAreaInsets();
  const translateY = useRef(new Animated.Value(animateIn ? height : 0)).current;

  useEffect(() => {
    if (animateIn) {
      Animated.spring(translateY, {
        toValue: 0,
        damping: 26,
        stiffness: 320,
        mass: 0.7,
        useNativeDriver: true,
      }).start();
    }
  }, [animateIn, translateY]);

  // The pan responder is created once and would keep the first render's values.
  const latest = useRef({ onDismiss, height });
  latest.current = { onDismiss, height };

  const animateOut = (velocity = 0) => {
    Animated.spring(translateY, {
      toValue: latest.current.height,
      velocity,
      damping: 30,
      stiffness: 300,
      mass: 0.6,
      overshootClamping: true,
      restDisplacementThreshold: 0.1,
      restSpeedThreshold: 0.1,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) latest.current.onDismiss();
    });
  };

  const snapBack = (velocity = 0) => {
    Animated.spring(translateY, {
      toValue: 0,
      velocity,
      damping: 24,
      stiffness: 340,
      mass: 0.6,
      useNativeDriver: true,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderGrant: () => translateY.stopAnimation(),
      onPanResponderMove: (_, g) => {
        if (g.dy >= 0) {
          translateY.setValue(g.dy);
        } else {
          // Rubber-band when pulled up past rest
          const over = -g.dy;
          translateY.setValue(-Math.min(30, over * 0.25));
        }
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > latest.current.height * DISMISS_FRACTION || g.vy >= DISMISS_VELOCITY) {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          animateOut(g.vy);
        } else {
          snapBack(g.vy);
        }
      },
      onPanResponderTerminate: () => snapBack(),
    })
  ).current;

  return (
    <Animated.View style={[styles.sheet, { marginTop: insets.top, transform: [{ translateY }] }]}>
      {showHandle && (
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>
      )}
      {children}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  sheet: {
    flex: 1,
    backgroundColor: COLORS.background,
    borderTopLeftRadius: BORDER_RADIUS.l,
    borderTopRightRadius: BORDER_RADIUS.l,
    overflow: 'hidden',
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: SPACING.s,
    paddingBottom: SPACING.xs,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: BORDER_RADIUS.xs,
    backgroundColor: COLORS.border,
  },
});
