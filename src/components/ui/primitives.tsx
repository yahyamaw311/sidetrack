/**
 * Small, shared UI building blocks so every screen draws chips, badges,
 * empty states and section headers the same way.
 */
import React from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, SPACING, BORDER_RADIUS, TYPE } from '../../constants/theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// ── Chip ────────────────────────────────────────────────────────────────────

interface ChipProps {
  label: string;
  selected?: boolean;
  icon?: IconName;
  onPress: () => void;
  /** Accent colour when selected (defaults to the brand gold). */
  tone?: 'primary' | 'rewatch';
  accessibilityLabel?: string;
}

export const Chip: React.FC<ChipProps> = ({ label, selected, icon, onPress, tone = 'primary', accessibilityLabel }) => {
  const accent = tone === 'rewatch' ? COLORS.rewatch : COLORS.primary;
  const bg = tone === 'rewatch' ? COLORS.rewatchMuted : COLORS.primaryMuted;
  const border = tone === 'rewatch' ? COLORS.rewatchBorder : COLORS.primaryBorder;
  return (
    <TouchableOpacity
      onPress={() => {
        if (!selected) Haptics.selectionAsync();
        onPress();
      }}
      activeOpacity={0.75}
      hitSlop={{ top: 6, bottom: 6 }}
      style={[styles.chip, selected && { backgroundColor: bg, borderColor: border }]}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected: !!selected }}
    >
      {icon && <Ionicons name={icon} size={13} color={selected ? accent : COLORS.text.muted} />}
      <Text style={[styles.chipText, selected && { color: accent }]}>{label}</Text>
    </TouchableOpacity>
  );
};

// ── Segmented control ──────────────────────────────────────────────────────

interface SegmentedProps<T extends string> {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
  style?: StyleProp<ViewStyle>;
}

export function Segmented<T extends string>({ options, value, onChange, style }: SegmentedProps<T>) {
  return (
    <View style={[styles.segmented, style]} accessibilityRole="tablist">
      {options.map(o => {
        const active = o.value === value;
        return (
          <TouchableOpacity
            key={o.value}
            onPress={() => {
              if (!active) Haptics.selectionAsync();
              onChange(o.value);
            }}
            style={[styles.segment, active && styles.segmentActive]}
            activeOpacity={0.8}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// ── Search field ────────────────────────────────────────────────────────────

interface SearchFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  accessibilityLabel: string;
}

/** Filter-as-you-type box for lists that are already on the device. */
export const SearchField: React.FC<SearchFieldProps> = ({ value, onChangeText, placeholder, accessibilityLabel }) => (
  <View style={styles.searchField}>
    <Ionicons name="search" size={16} color={COLORS.text.muted} />
    <TextInput
      style={styles.searchInput}
      placeholder={placeholder}
      placeholderTextColor={COLORS.text.muted}
      value={value}
      onChangeText={onChangeText}
      returnKeyType="search"
      autoCorrect={false}
      accessibilityLabel={accessibilityLabel}
    />
    {value.length > 0 && (
      <TouchableOpacity
        onPress={() => onChangeText('')}
        hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
        accessibilityRole="button"
        accessibilityLabel="Clear search"
      >
        <Ionicons name="close-circle" size={17} color={COLORS.text.secondary} />
      </TouchableOpacity>
    )}
  </View>
);

// ── Badges ──────────────────────────────────────────────────────────────────

/** Small "Rewatch" pill shown on any log the user explicitly marked as a rewatch. */
export const RewatchBadge: React.FC<{ compact?: boolean }> = ({ compact }) => (
  <View style={styles.rewatchBadge} accessibilityLabel="Rewatch">
    <Ionicons name="repeat" size={compact ? 10 : 11} color={COLORS.rewatch} />
    {!compact && <Text style={styles.rewatchBadgeText}>Rewatch</Text>}
  </View>
);

/** "2×" counter for titles watched more than once. Renders nothing for 0/1. */
export const WatchCountBadge: React.FC<{ count: number }> = ({ count }) => {
  if (count < 2) return null;
  return (
    <View style={styles.countBadge} accessibilityLabel={`Watched ${count} times`}>
      <Ionicons name="repeat" size={10} color={COLORS.rewatch} />
      <Text style={styles.countBadgeText}>{count}×</Text>
    </View>
  );
};

// ── Empty state ─────────────────────────────────────────────────────────────

interface EmptyStateProps {
  icon: IconName;
  title: string;
  message?: string;
  actionLabel?: string;
  actionIcon?: IconName;
  onAction?: () => void;
  style?: StyleProp<ViewStyle>;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, message, actionLabel, actionIcon, onAction, style }) => (
  <View style={[styles.empty, style]}>
    <View style={styles.emptyIcon}>
      <Ionicons name={icon} size={36} color={COLORS.text.muted} />
    </View>
    <Text style={styles.emptyTitle} accessibilityRole="header">{title}</Text>
    {message ? <Text style={styles.emptyMessage}>{message}</Text> : null}
    {actionLabel && onAction ? (
      <TouchableOpacity style={styles.emptyAction} onPress={onAction} activeOpacity={0.8} accessibilityRole="button">
        {actionIcon && <Ionicons name={actionIcon} size={17} color={COLORS.text.inverse} />}
        <Text style={styles.emptyActionText}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

// ── Section header ──────────────────────────────────────────────────────────

export const SectionHeader: React.FC<{ title: string; right?: React.ReactNode; style?: StyleProp<ViewStyle> }> = ({ title, right, style }) => (
  <View style={[styles.sectionHeader, style]}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    {right}
  </View>
);

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.ms,
    height: 32,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  chipText: { ...TYPE.label, color: COLORS.text.secondary },
  segmented: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.s,
    padding: 3,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    height: 36,
    borderRadius: BORDER_RADIUS.xs,
  },
  segmentActive: { backgroundColor: COLORS.elevated },
  segmentText: { ...TYPE.label, color: COLORS.text.muted },
  segmentTextActive: { color: COLORS.text.primary, fontFamily: TYPE.bodyStrong.fontFamily },
  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    height: 44,
    marginHorizontal: SPACING.m,
    marginBottom: SPACING.s,
    paddingHorizontal: SPACING.ms,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.s,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    paddingVertical: 0,
    color: COLORS.text.primary,
    fontFamily: TYPE.body.fontFamily,
    fontSize: 14,
  },
  rewatchBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.rewatchMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.rewatchBorder,
  },
  rewatchBadgeText: { ...TYPE.caption, fontSize: 10, lineHeight: 12, color: COLORS.rewatch, fontFamily: TYPE.bodyStrong.fontFamily },
  countBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.rewatchMuted,
  },
  countBadgeText: { ...TYPE.caption, fontSize: 10, lineHeight: 12, color: COLORS.rewatch, fontFamily: TYPE.bodyStrong.fontFamily },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xl,
    gap: SPACING.s,
  },
  emptyIcon: {
    width: 76,
    height: 76,
    borderRadius: BORDER_RADIUS.round,
    backgroundColor: COLORS.card,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.s,
  },
  emptyTitle: { ...TYPE.heading, color: COLORS.text.primary, textAlign: 'center' },
  emptyMessage: { ...TYPE.body, fontSize: 14, color: COLORS.text.secondary, textAlign: 'center' },
  emptyAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    marginTop: SPACING.m,
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.l,
    paddingVertical: SPACING.ms,
    borderRadius: BORDER_RADIUS.round,
  },
  emptyActionText: { ...TYPE.bodyStrong, color: COLORS.text.inverse },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.s,
  },
  sectionTitle: { ...TYPE.overline, color: COLORS.text.secondary },
});
