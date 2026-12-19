/**
 * LogEntrySheet — the one sheet used to log, rewatch-log or edit a diary entry
 * for both movies and episodes (replaces WatchedMovieModal + WatchedEpisodeModal).
 *
 * Modes:
 *  - 'new'     first log of a title. "Seen it before" can mark it as a rewatch.
 *  - 'rewatch' an explicit extra watch: always saved as a rewatch, counts again.
 *  - 'edit'    change an existing log (and optionally delete it).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Modal, Switch, KeyboardAvoidingView, Platform, Keyboard,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, TYPE } from '../constants/theme';
import { tmdbService } from '../services/tmdbService';
import { clampToNow, formFromEntry } from '../services/logEntries';
import { LogFormData, LogSheetMode, WatchedEpisode, WatchedMovie } from '../types';
import { SwipeableStars } from './SwipeableStars';
import { DatePickerModal } from './DatePicker';
import { FadeImage } from './FadeImage';
import { SwipeDismissSheet } from './SwipeDismissSheet';
import { formatFullDate } from '../utils/format';

export interface LogSubject {
  title: string;
  subtitle?: string;
  imagePath: string | null;
  kind: 'movie' | 'episode';
}

interface LogEntrySheetProps {
  visible: boolean;
  mode: LogSheetMode;
  subject: LogSubject | null;
  /**
   * The log being edited (edit mode). Pass the stored entry itself — its
   * identity is stable, so parent re-renders never wipe what the user typed.
   */
  entry?: WatchedMovie | WatchedEpisode | null;
  /** How many logs this title already has — drives the rewatch copy. */
  watchCount?: number;
  onClose: () => void;
  /** Resolve true when saved; the sheet keeps its input when it resolves false. */
  onSubmit: (form: LogFormData) => Promise<boolean> | boolean;
  /** Shown in edit mode as "Delete this log". */
  onDelete?: () => void;
  /**
   * Edit mode on a later watch of the title: it can only exist as a rewatch,
   * so the toggle is shown locked on.
   */
  rewatchLocked?: boolean;
}

const TITLES: Record<LogSheetMode, string> = { new: 'I Watched', rewatch: 'Log Rewatch', edit: 'Edit Log' };

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const emptyForm = (rewatch: boolean): LogFormData => ({
  rating: null, liked: false, review: '', tags: '', rewatch, noSpoilers: false, watchedDate: new Date(),
});

/**
 * Unsaved input, kept in memory per title + mode + log, so closing the sheet by
 * accident (back gesture, swipe) never throws away a half-written review.
 * Cleared on save or an explicit Cancel.
 */
const drafts = new Map<string, LogFormData>();

const formSignature = (f: LogFormData) =>
  JSON.stringify({ ...f, watchedDate: f.watchedDate.toDateString() });

/**
 * On Android the back press that hides the keyboard can also reach the
 * Modal's onRequestClose. Treat a back press while the keyboard is up, or
 * within this many ms of it hiding, as "hide the keyboard" only.
 */
const KEYBOARD_BACK_GRACE_MS = 400;

export const LogEntrySheet: React.FC<LogEntrySheetProps> = ({
  visible, mode, subject, entry, watchCount = 0, onClose, onSubmit, onDelete, rewatchLocked = false,
}) => {
  const [form, setForm] = useState<LogFormData>(() => emptyForm(mode === 'rewatch'));
  const [datePickerVisible, setDatePickerVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);

  const draftKey = [mode, entry?.logId ?? '', subject?.kind ?? '', subject?.title ?? '', subject?.subtitle ?? ''].join('|');
  const formRef = useRef(form);
  formRef.current = form;
  const initialForm = useRef<LogFormData>(form);

  // Reset whenever the sheet opens (or switches target/mode while open),
  // restoring an unsaved draft for the same log if there is one.
  useEffect(() => {
    if (!visible) return;
    const base = emptyForm(mode === 'rewatch');
    let initial = base;
    if (mode === 'edit' && entry) {
      const fromEntry = formFromEntry(entry);
      initial = { ...base, ...fromEntry, watchedDate: clampToNow(fromEntry.watchedDate ?? new Date()) };
    }
    initialForm.current = initial;
    const draft = drafts.get(draftKey);
    setForm(draft ?? initial);
    setDraftRestored(!!draft);
    setSubmitting(false);
  }, [visible, mode, entry, draftKey]);

  // Track the keyboard so a back press can just hide it.
  const keyboardHiddenAt = useRef(0);
  useEffect(() => {
    if (!visible) return;
    const sub = Keyboard.addListener('keyboardDidHide', () => { keyboardHiddenAt.current = Date.now(); });
    return () => sub.remove();
  }, [visible]);

  /** Close without saving; keep what was typed as a draft unless discarding. */
  const close = useCallback((discard: boolean) => {
    Keyboard.dismiss();
    const current = formRef.current;
    if (!discard && formSignature(current) !== formSignature(initialForm.current)) drafts.set(draftKey, current);
    else drafts.delete(draftKey);
    onClose();
  }, [draftKey, onClose]);

  const handleRequestClose = () => {
    if (Keyboard.isVisible() || Date.now() - keyboardHiddenAt.current < KEYBOARD_BACK_GRACE_MS) {
      Keyboard.dismiss();
      return;
    }
    close(false);
  };

  const discardDraft = () => {
    drafts.delete(draftKey);
    setForm(initialForm.current);
    setDraftRestored(false);
  };

  const update = <K extends keyof LogFormData>(key: K, value: LogFormData[K]) =>
    setForm(prev => ({ ...prev, [key]: value }));

  const handleSave = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const saved = await onSubmit({
        ...form,
        rewatch: mode === 'rewatch' || rewatchLocked ? true : form.rewatch,
        watchedDate: clampToNow(form.watchedDate),
      });
      if (saved) drafts.delete(draftKey);
    } finally {
      setSubmitting(false);
    }
  };

  const nextWatchNumber = watchCount + 1;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={handleRequestClose}>
      <View style={styles.overlay}>
        <SwipeDismissSheet onDismiss={() => close(false)} animateIn={visible}>
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {/* Header */}
            <View style={styles.header}>
              <TouchableOpacity onPress={() => close(true)} style={styles.headerSide} hitSlop={{ top: 12, bottom: 12, left: 12 }} accessibilityRole="button" accessibilityLabel="Cancel" accessibilityHint="Closes without saving and discards what you typed">
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <Text style={styles.headerTitle} accessibilityRole="header">{TITLES[mode]}</Text>
              <View style={[styles.headerSide, styles.headerRight]}>
                <TouchableOpacity
                  onPress={handleSave}
                  disabled={submitting}
                  style={[styles.saveButton, mode === 'rewatch' && styles.saveButtonRewatch, submitting && styles.disabled]}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  accessibilityRole="button"
                  accessibilityLabel={mode === 'rewatch' ? 'Save rewatch' : 'Save'}
                  accessibilityState={{ disabled: submitting, busy: submitting }}
                >
                  <Text style={styles.saveText}>{submitting ? 'Saving…' : 'Save'}</Text>
                </TouchableOpacity>
              </View>
            </View>

            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              {/* Subject */}
              {subject && (
                <View style={styles.subject}>
                  {subject.imagePath ? (
                    <FadeImage
                      source={tmdbService.getImageSource(subject.imagePath, 'w300')}
                      style={subject.kind === 'movie' ? styles.poster : styles.still}
                    />
                  ) : (
                    <View style={[subject.kind === 'movie' ? styles.poster : styles.still, styles.thumbPlaceholder]}>
                      <Ionicons name={subject.kind === 'movie' ? 'film-outline' : 'tv-outline'} size={20} color={COLORS.text.muted} />
                    </View>
                  )}
                  <View style={styles.subjectText}>
                    <Text style={styles.subjectTitle} numberOfLines={2}>{subject.title}</Text>
                    {subject.subtitle ? <Text style={styles.subjectSub} numberOfLines={1}>{subject.subtitle}</Text> : null}
                    {watchCount > 0 && (
                      <Text style={styles.subjectCount}>
                        {mode === 'rewatch' ? `Watched ${watchCount}× so far` : `${watchCount} log${watchCount !== 1 ? 's' : ''} in your diary`}
                      </Text>
                    )}
                  </View>
                </View>
              )}

              {draftRestored && (
                <View style={styles.draftNote}>
                  <Ionicons name="document-text-outline" size={16} color={COLORS.text.secondary} />
                  <Text style={styles.draftText}>Restored your unsaved changes</Text>
                  <TouchableOpacity onPress={discardDraft} hitSlop={8} accessibilityRole="button" accessibilityLabel="Discard unsaved changes">
                    <Text style={styles.draftDiscard}>Discard</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Rewatch banner — only in explicit rewatch mode */}
              {mode === 'rewatch' && (
                <View style={styles.rewatchBanner} accessibilityRole="summary">
                  <View style={styles.rewatchIcon}>
                    <Ionicons name="repeat" size={18} color={COLORS.rewatch} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.rewatchTitle}>Your {ordinal(nextWatchNumber)} watch</Text>
                    <Text style={styles.rewatchText}>Saved as a separate rewatch. It counts again in your log and stats.</Text>
                  </View>
                </View>
              )}

              {/* Date */}
              <TouchableOpacity
                style={styles.row}
                onPress={() => setDatePickerVisible(true)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Watched on ${formatFullDate(form.watchedDate, true)}`}
                accessibilityHint="Double tap to change the date"
              >
                <Ionicons name="calendar-outline" size={18} color={COLORS.text.secondary} />
                <Text style={styles.rowLabel}>Watched on</Text>
                <Text style={styles.rowValue}>{formatFullDate(form.watchedDate, true)}</Text>
                <Ionicons name="chevron-forward" size={16} color={COLORS.text.muted} />
              </TouchableOpacity>

              {/* Rating + like */}
              <View style={styles.ratingRow}>
                <View style={styles.starsWrap}>
                  <SwipeableStars value={form.rating} onChange={v => update('rating', v)} />
                  <Text style={styles.caption}>{form.rating !== null ? `${form.rating} / 5` : 'Tap or swipe to rate'}</Text>
                </View>
                <TouchableOpacity
                  style={styles.likeWrap}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    update('liked', !form.liked);
                  }}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={form.liked ? 'Unlike' : 'Like'}
                  accessibilityState={{ selected: form.liked }}
                >
                  <Ionicons name={form.liked ? 'heart' : 'heart-outline'} size={32} color={form.liked ? COLORS.coral : COLORS.text.muted} />
                  <Text style={styles.caption}>{form.liked ? 'Liked' : 'Like'}</Text>
                </TouchableOpacity>
              </View>

              {/* Review */}
              <TextInput
                style={styles.reviewInput}
                placeholder="Write a review…"
                placeholderTextColor={COLORS.text.muted}
                value={form.review}
                onChangeText={v => update('review', v)}
                multiline
                textAlignVertical="top"
                maxLength={2000}
                accessibilityLabel="Review"
              />

              {/* Tags */}
              <View style={styles.tagsWrap}>
                <Ionicons name="pricetag-outline" size={16} color={COLORS.text.muted} />
                <TextInput
                  style={styles.tagsInput}
                  placeholder="Tags, comma separated"
                  placeholderTextColor={COLORS.text.muted}
                  value={form.tags}
                  onChangeText={v => update('tags', v)}
                  maxLength={100}
                  autoCapitalize="none"
                  accessibilityLabel="Tags, comma separated"
                />
              </View>

              {/* Toggles */}
              <View style={styles.toggles}>
                {mode !== 'rewatch' && (
                  <ToggleRow
                    icon="repeat"
                    tint={COLORS.rewatch}
                    label={mode === 'new' ? "I've seen it before" : 'Rewatch'}
                    description={rewatchLocked
                      ? 'A later watch is always a rewatch. Delete this log to stop counting it.'
                      : mode === 'new'
                        ? 'Mark this as a rewatch of a time before you used Sidetrack'
                        : 'Seen it before your first log here'}
                    value={rewatchLocked || form.rewatch}
                    disabled={rewatchLocked}
                    onChange={v => update('rewatch', v)}
                  />
                )}
                <ToggleRow
                  icon="shield-outline"
                  tint={COLORS.teal}
                  label="No spoilers"
                  description="Your review doesn't reveal plot details"
                  value={form.noSpoilers}
                  onChange={v => update('noSpoilers', v)}
                />
              </View>

              {mode === 'edit' && onDelete && (
                <TouchableOpacity style={styles.deleteRow} onPress={onDelete} accessibilityRole="button" accessibilityLabel="Delete this log">
                  <Ionicons name="trash-outline" size={18} color={COLORS.coral} />
                  <Text style={styles.deleteText}>Delete this log</Text>
                </TouchableOpacity>
              )}
            </ScrollView>
          </KeyboardAvoidingView>

          <DatePickerModal
            visible={datePickerVisible}
            date={form.watchedDate}
            onConfirm={d => { update('watchedDate', clampToNow(d)); setDatePickerVisible(false); }}
            onCancel={() => setDatePickerVisible(false)}
          />
        </SwipeDismissSheet>
      </View>
    </Modal>
  );
};

const ToggleRow: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  tint: string;
  label: string;
  description: string;
  value: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}> = ({ icon, tint, label, description, value, disabled, onChange }) => (
  <View style={styles.toggleRow}>
    <View style={[styles.toggleIcon, value && { backgroundColor: tint + '22' }]}>
      <Ionicons name={icon} size={18} color={value ? tint : COLORS.text.muted} />
    </View>
    <View style={styles.flex}>
      <Text style={styles.toggleLabel}>{label}</Text>
      <Text style={styles.toggleDesc}>{description}</Text>
    </View>
    <Switch
      value={value}
      disabled={disabled}
      onValueChange={v => { Haptics.selectionAsync(); onChange(v); }}
      trackColor={{ false: COLORS.border, true: tint }}
      thumbColor={COLORS.text.primary}
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ disabled: !!disabled, checked: value }}
    />
  </View>
);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, backgroundColor: COLORS.overlay.dark },
  disabled: { opacity: 0.5 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.m,
    paddingBottom: SPACING.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  headerSide: { width: 88, justifyContent: 'center' },
  headerRight: { alignItems: 'flex-end' },
  headerTitle: { ...TYPE.heading, flex: 1, textAlign: 'center', color: COLORS.text.primary },
  cancelText: { ...TYPE.body, color: COLORS.text.secondary },
  saveButton: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: SPACING.m,
    height: 34,
    borderRadius: BORDER_RADIUS.round,
    justifyContent: 'center',
  },
  saveButtonRewatch: { backgroundColor: COLORS.rewatch },
  saveText: { ...TYPE.bodyStrong, fontSize: 14, color: COLORS.text.inverse },
  body: { flex: 1 },
  bodyContent: { paddingHorizontal: SPACING.m, paddingBottom: SPACING.xxl, gap: SPACING.s },
  subject: { flexDirection: 'row', alignItems: 'center', gap: SPACING.m, paddingVertical: SPACING.m },
  poster: { width: 52, height: 78, borderRadius: BORDER_RADIUS.xs, backgroundColor: COLORS.card },
  still: { width: 96, height: 54, borderRadius: BORDER_RADIUS.xs, backgroundColor: COLORS.card },
  thumbPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  subjectText: { flex: 1, gap: 2 },
  subjectTitle: { ...TYPE.heading, color: COLORS.text.primary },
  subjectSub: { ...TYPE.label, color: COLORS.text.secondary },
  subjectCount: { ...TYPE.caption, color: COLORS.rewatch, marginTop: 2 },
  draftNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    paddingHorizontal: SPACING.m,
    minHeight: 40,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.card,
  },
  draftText: { ...TYPE.caption, flex: 1, color: COLORS.text.secondary },
  draftDiscard: { ...TYPE.label, color: COLORS.primary },
  rewatchBanner: {
    flexDirection: 'row',
    gap: SPACING.ms,
    padding: SPACING.ms,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.rewatchMuted,
    borderWidth: 1,
    borderColor: COLORS.rewatchBorder,
  },
  rewatchIcon: {
    width: 34,
    height: 34,
    borderRadius: BORDER_RADIUS.s,
    backgroundColor: COLORS.rewatchMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rewatchTitle: { ...TYPE.bodyStrong, color: COLORS.text.primary },
  rewatchText: { ...TYPE.caption, color: COLORS.text.secondary, marginTop: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    paddingHorizontal: SPACING.m,
    minHeight: 52,
  },
  rowLabel: { ...TYPE.label, color: COLORS.text.secondary },
  rowValue: { ...TYPE.label, flex: 1, textAlign: 'right', color: COLORS.text.primary },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    padding: SPACING.m,
  },
  starsWrap: { gap: SPACING.s },
  likeWrap: { alignItems: 'center', gap: SPACING.xs, minWidth: 56 },
  caption: { ...TYPE.caption, color: COLORS.text.secondary },
  reviewInput: {
    ...TYPE.body,
    color: COLORS.text.primary,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    padding: SPACING.m,
    minHeight: 110,
  },
  tagsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    paddingHorizontal: SPACING.m,
    minHeight: 48,
  },
  tagsInput: { ...TYPE.body, flex: 1, color: COLORS.text.primary, paddingVertical: SPACING.s },
  toggles: { backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.m, paddingHorizontal: SPACING.m },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.ms, paddingVertical: SPACING.ms },
  toggleIcon: {
    width: 34,
    height: 34,
    borderRadius: BORDER_RADIUS.s,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleLabel: { ...TYPE.bodyStrong, fontSize: 14, color: COLORS.text.primary },
  toggleDesc: { ...TYPE.caption, color: COLORS.text.secondary },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    marginTop: SPACING.m,
    height: 48,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.coralSubtle,
  },
  deleteText: { fontFamily: FONTS.bodySemiBold, fontSize: 15, color: COLORS.coral },
});
