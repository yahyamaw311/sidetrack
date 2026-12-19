import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { BORDER_RADIUS, COLORS, SPACING } from '../../constants/theme';

/** Back (and share) buttons that stay put while a title page scrolls under them. */
export const DetailTopBar: React.FC<{ onBack?: () => void; onShare?: () => void }> = ({ onBack, onShare }) => (
  <SafeAreaView style={styles.bar} edges={['top']} pointerEvents="box-none">
    {onBack && (
      <TouchableOpacity onPress={onBack} style={styles.button} accessibilityRole="button" accessibilityLabel="Go back">
        <Ionicons name="chevron-back" size={22} color={COLORS.text.primary} />
      </TouchableOpacity>
    )}
    {onShare && (
      <TouchableOpacity onPress={onShare} style={[styles.button, styles.right]} accessibilityRole="button" accessibilityLabel="Share">
        <Ionicons name="share-outline" size={20} color={COLORS.text.primary} />
      </TouchableOpacity>
    )}
  </SafeAreaView>
);

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
    flexDirection: 'row',
  },
  button: {
    margin: SPACING.m,
    width: 44,
    height: 44,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.overlay.light,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  right: {
    marginLeft: 'auto',
  },
});
