import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppStore } from '../store/appStore';
import { COLORS, FONTS, SPACING } from '../constants/theme';

/** Far enough up to clear the tallest notch. */
const HIDDEN_Y = -140;

export const NetworkBanner = React.memo(() => {
  const isOffline = useAppStore(s => s.isOffline);
  const insets = useSafeAreaInsets();
  const slideAnim = useRef(new Animated.Value(HIDDEN_Y)).current;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: isOffline ? 0 : HIDDEN_Y,
      useNativeDriver: true,
      tension: 40,
      friction: 8,
    }).start();
  }, [isOffline, slideAnim]);

  return (
    <Animated.View 
      style={[
        styles.container, 
        { paddingTop: insets.top + SPACING.s, transform: [{ translateY: slideAnim }] }
      ]}
      pointerEvents="none"
      accessibilityElementsHidden={!isOffline}
      importantForAccessibility={isOffline ? 'yes' : 'no-hide-descendants'}
      aria-hidden={!isOffline}
      accessibilityLiveRegion="polite"
    >
      <View style={styles.content}>
        <Ionicons name="cloud-offline" size={18} color={COLORS.text.inverse} />
        <Text style={styles.text}>You're offline — showing cached data</Text>
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1000,
    paddingHorizontal: SPACING.m,
    paddingBottom: SPACING.s,
    backgroundColor: COLORS.warning,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
  },
  text: {
    color: COLORS.text.inverse,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
  },
});
