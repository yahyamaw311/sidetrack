/**
 * Diary UI for a single title (movie or episode):
 *  - <WatchActions>: the primary log CTA. Unwatched → "Log as Watched".
 *    Watched → "Watched · N×" (edit latest) + an explicit "Rewatch" button.
 *    A rewatch is only ever created from that explicit button.
 *  - <TitleDiary>: every log of the title, oldest watch numbered #1, with
 *    rewatch badges. Tapping a row edits that exact log.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, TYPE } from '../../constants/theme';
import { WatchedEpisode, WatchedMovie } from '../../types';
import { RewatchBadge, SectionHeader } from '../ui/primitives';

type Entry = WatchedMovie | WatchedEpisode;

// ── WatchActions ────────────────────────────────────────────────────────────

interface WatchActionsProps {
  watchCount: number;
  onLog: () => void;
  onEditLatest: () => void;
  onRewatch: () => void;
}

export const WatchActions: React.FC<WatchActionsProps> = ({ watchCount, onLog, onEditLatest, onRewatch }) => {
  if (watchCount === 0) {
    return (
      <TouchableOpacity style={styles.logButton} onPress={onLog} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel="Log as watched">
        <Ionicons name="add-circle-outline" size={20} color={COLORS.text.inverse} />
        <Text style={styles.logButtonText}>Log as Watched</Text>
      </TouchableOpacity>
    );
  }
  return (
    <View style={styles.row}>
      <TouchableOpacity
        style={[styles.half, styles.watched]}
        onPress={onEditLatest}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel={`Watched ${watchCount} time${watchCount !== 1 ? 's' : ''}. Double tap to edit your latest log`}
      >
        <Ionicons name="checkmark-circle" size={19} color={COLORS.teal} />
        <Text style={[styles.halfText, { color: COLORS.teal }]}>
          Watched{watchCount > 1 ? ` · ${watchCount}×` : ''}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.half, styles.rewatch]}
        onPress={onRewatch}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Log a rewatch"
        accessibilityHint="Adds another watch that counts again in your log"
      >
        <Ionicons name="repeat" size={19} color={COLORS.rewatch} />
        <Text style={[styles.halfText, { color: COLORS.rewatch }]}>Rewatch</Text>
      </TouchableOpacity>
    </View>
  );
};

// ── TitleDiary ──────────────────────────────────────────────────────────────

interface TitleDiaryProps {
  /** Logs of one title, in any order. */
  entries: Entry[];
  onEdit: (entry: Entry) => void;
  title?: string;
}

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
};

const Stars: React.FC<{ rating: number }> = ({ rating }) => (
  <View style={styles.stars}>
    {[1, 2, 3, 4, 5].map(i => (
      <Ionicons
        key={i}
        name={rating >= i ? 'star' : rating >= i - 0.5 ? 'star-half' : 'star-outline'}
        size={11}
        color={rating >= i - 0.5 ? COLORS.primary : COLORS.text.muted}
      />
    ))}
  </View>
);

export const TitleDiary: React.FC<TitleDiaryProps> = ({ entries, onEdit, title = 'Your diary' }) => {
  if (entries.length === 0) return null;
  // Number watches chronologically (#1 = first time), list newest first.
  const chronological = [...entries].sort((a, b) => Date.parse(a.watchedDate) - Date.parse(b.watchedDate));
  const numberOf = new Map(chronological.map((e, i) => [e.logId, i + 1]));
  const newestFirst = [...chronological].reverse();
  const rewatches = entries.filter(e => e.rewatch).length;

  return (
    <View style={styles.diary}>
      <SectionHeader
        title={title}
        right={
          <Text style={styles.diaryMeta}>
            {entries.length} log{entries.length !== 1 ? 's' : ''}{rewatches > 0 ? ` · ${rewatches} rewatch${rewatches !== 1 ? 'es' : ''}` : ''}
          </Text>
        }
      />
      <View style={styles.card}>
        {newestFirst.map((e, i) => (
          <TouchableOpacity
            key={e.logId}
            style={[styles.entry, i > 0 && styles.entryDivider]}
            onPress={() => onEdit(e)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${ordinal(numberOf.get(e.logId) ?? 1)} watch, ${formatDate(e.watchedDate)}${e.rewatch ? ', rewatch' : ''}${e.rating !== null ? `, rated ${e.rating} stars` : ''}`}
            accessibilityHint="Double tap to edit or delete this log"
          >
            <View style={[styles.number, e.rewatch && styles.numberRewatch]}>
              <Text style={[styles.numberText, e.rewatch && { color: COLORS.rewatch }]}>#{numberOf.get(e.logId)}</Text>
            </View>
            <View style={styles.entryBody}>
              <View style={styles.entryTop}>
                <Text style={styles.entryDate}>{formatDate(e.watchedDate)}</Text>
                {e.rewatch && <RewatchBadge />}
              </View>
              <View style={styles.entryMeta}>
                {e.rating !== null ? <Stars rating={e.rating} /> : <Text style={styles.muted}>Not rated</Text>}
                {e.liked && <Ionicons name="heart" size={12} color={COLORS.coral} />}
              </View>
              {e.review ? <Text style={styles.review} numberOfLines={2}>{e.review}</Text> : null}
            </View>
            <Ionicons name="create-outline" size={16} color={COLORS.text.muted} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  logButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    height: 50,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.primary,
    marginBottom: SPACING.s,
  },
  logButtonText: { ...TYPE.heading, fontSize: 15, color: COLORS.text.inverse },
  row: { flexDirection: 'row', gap: SPACING.s, marginBottom: SPACING.s },
  half: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    height: 50,
    borderRadius: BORDER_RADIUS.m,
    borderWidth: 1,
  },
  watched: { backgroundColor: COLORS.tealMuted, borderColor: 'rgba(45, 212, 168, 0.4)' },
  rewatch: { backgroundColor: COLORS.rewatchMuted, borderColor: COLORS.rewatchBorder },
  halfText: { ...TYPE.heading, fontSize: 15 },
  diary: { marginBottom: SPACING.l },
  diaryMeta: { ...TYPE.caption, color: COLORS.text.secondary },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  entry: { flexDirection: 'row', alignItems: 'center', gap: SPACING.ms, padding: SPACING.ms },
  entryDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.border },
  number: {
    width: 36,
    height: 36,
    borderRadius: BORDER_RADIUS.s,
    backgroundColor: COLORS.elevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberRewatch: { backgroundColor: COLORS.rewatchMuted },
  numberText: { ...TYPE.label, fontFamily: TYPE.heading.fontFamily, color: COLORS.text.secondary },
  entryBody: { flex: 1, gap: 3 },
  entryTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.s },
  entryDate: { ...TYPE.bodyStrong, fontSize: 14, color: COLORS.text.primary },
  entryMeta: { flexDirection: 'row', alignItems: 'center', gap: SPACING.s },
  stars: { flexDirection: 'row', gap: 1 },
  muted: { ...TYPE.caption, color: COLORS.text.muted },
  review: { ...TYPE.caption, color: COLORS.text.secondary },
});
