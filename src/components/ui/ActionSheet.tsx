/**
 * Cross-platform bottom action sheet. Replaces Alert.alert option menus, which
 * render nothing on react-native-web and look out of place on iOS/Android.
 */
import React, { useEffect, useRef } from 'react';
import { Modal, View, Text, StyleSheet, TouchableOpacity, Animated, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { COLORS, SPACING, BORDER_RADIUS, TYPE, MOTION } from '../../constants/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface ActionSheetOption {
  label: string;
  description?: string;
  icon?: IconName;
  tone?: 'default' | 'rewatch' | 'destructive';
  onPress: () => void;
}

export interface ActionSheetConfig {
  title?: string;
  message?: string;
  options: ActionSheetOption[];
}

interface Props {
  config: ActionSheetConfig | null;
  onClose: () => void;
}

const TONE_COLOR = {
  default: COLORS.text.primary,
  rewatch: COLORS.rewatch,
  destructive: COLORS.coral,
};

export const ActionSheet: React.FC<Props> = ({ config, onClose }) => {
  const insets = useSafeAreaInsets();
  const anim = useRef(new Animated.Value(0)).current;
  const visible = !!config;

  useEffect(() => {
    if (!visible) return undefined;
    anim.setValue(0);
    const a = Animated.spring(anim, { toValue: 1, useNativeDriver: true, ...MOTION.spring });
    a.start();
    return () => a.stop();
  }, [visible, anim]);

  if (!config) return null;

  const choose = (opt: ActionSheetOption) => {
    Haptics.selectionAsync();
    onClose();
    // Let the sheet unmount before the action opens another modal.
    setTimeout(opt.onPress, 60);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close menu" accessibilityRole="button" />
      <Animated.View
        style={[
          styles.sheet,
          { paddingBottom: Math.max(insets.bottom, SPACING.m) },
          { transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [320, 0] }) }] },
        ]}
        accessibilityViewIsModal
      >
        <View style={styles.handle} />
        {(config.title || config.message) && (
          <View style={styles.header}>
            {config.title ? <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{config.title}</Text> : null}
            {config.message ? <Text style={styles.message}>{config.message}</Text> : null}
          </View>
        )}
        {config.options.map((opt, i) => {
          const color = TONE_COLOR[opt.tone ?? 'default'];
          return (
            <TouchableOpacity
              key={`${opt.label}-${i}`}
              style={styles.option}
              onPress={() => choose(opt)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={opt.description ? `${opt.label}. ${opt.description}` : opt.label}
            >
              {opt.icon && (
                <View style={[styles.optionIcon, opt.tone === 'rewatch' && { backgroundColor: COLORS.rewatchMuted }, opt.tone === 'destructive' && { backgroundColor: COLORS.coralMuted }]}>
                  <Ionicons name={opt.icon} size={18} color={color} />
                </View>
              )}
              <View style={styles.optionText}>
                <Text style={[styles.optionLabel, { color }]}>{opt.label}</Text>
                {opt.description ? <Text style={styles.optionDesc}>{opt.description}</Text> : null}
              </View>
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity style={styles.cancel} onPress={onClose} activeOpacity={0.7} accessibilityRole="button">
          <Text style={styles.cancelText}>Cancel</Text>
        </TouchableOpacity>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: COLORS.overlay.dark },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    paddingHorizontal: SPACING.m,
    paddingTop: SPACING.s,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.border,
    marginBottom: SPACING.m,
  },
  header: { paddingHorizontal: SPACING.xs, marginBottom: SPACING.s, gap: SPACING.xs },
  title: { ...TYPE.heading, color: COLORS.text.primary },
  message: { ...TYPE.label, color: COLORS.text.secondary },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.ms,
    paddingVertical: SPACING.ms,
    paddingHorizontal: SPACING.xs,
    minHeight: 52,
  },
  optionIcon: {
    width: 36,
    height: 36,
    borderRadius: BORDER_RADIUS.s,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: { flex: 1, gap: 2 },
  optionLabel: { ...TYPE.bodyStrong },
  optionDesc: { ...TYPE.caption, color: COLORS.text.secondary },
  cancel: {
    marginTop: SPACING.s,
    height: 48,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...TYPE.bodyStrong, color: COLORS.text.secondary },
});
