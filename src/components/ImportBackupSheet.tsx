/**
 * Paste-to-import for Sidetrack backups. Validates first, shows exactly what
 * will be imported, then lets the user merge (safe default) or replace.
 */
import React, { useEffect, useState } from 'react';
import {
  Modal, View, Text, TextInput, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, BORDER_RADIUS, TYPE } from '../constants/theme';
import { BackupData, BackupSummary, parseBackup } from '../services/BackupService';
import { SwipeDismissSheet } from './SwipeDismissSheet';
import { formatFullDate } from '../utils/format';

interface Props {
  visible: boolean;
  onClose: () => void;
  onImport: (data: BackupData, mode: 'merge' | 'replace') => Promise<boolean>;
}

export const ImportBackupSheet: React.FC<Props> = ({ visible, onClose, onImport }) => {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<{ data: BackupData; summary: BackupSummary } | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setText('');
    setError(null);
    setParsed(null);
    setConfirmReplace(false);
    setBusy(false);
  }, [visible]);

  const check = () => {
    const result = parseBackup(text);
    if (result.ok) {
      setParsed({ data: result.data, summary: result.summary });
      setError(null);
    } else {
      setParsed(null);
      setError(result.error);
    }
  };

  const run = async (mode: 'merge' | 'replace') => {
    if (!parsed || busy) return;
    if (mode === 'replace' && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }
    setBusy(true);
    const ok = await onImport(parsed.data, mode);
    setBusy(false);
    if (ok) onClose();
  };

  const s = parsed?.summary;

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <SwipeDismissSheet onDismiss={onClose} animateIn={visible}>
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.header}>
              <TouchableOpacity onPress={onClose} style={styles.headerSide} accessibilityRole="button" accessibilityLabel="Cancel">
                <Text style={styles.cancel}>Cancel</Text>
              </TouchableOpacity>
              <Text style={styles.title} accessibilityRole="header">Import backup</Text>
              <View style={styles.headerSide} />
            </View>
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
              <Text style={styles.help}>
                Paste the text of a Sidetrack backup (the JSON you exported). Nothing changes until you choose how to import it.
              </Text>
              <TextInput
                style={styles.input}
                value={text}
                onChangeText={v => { setText(v); setParsed(null); setError(null); setConfirmReplace(false); }}
                placeholder='{"app":"sidetrack", …}'
                placeholderTextColor={COLORS.text.muted}
                multiline
                autoCapitalize="none"
                autoCorrect={false}
                textAlignVertical="top"
                accessibilityLabel="Backup text"
              />
              {!parsed && (
                <TouchableOpacity
                  style={[styles.primary, !text.trim() && styles.disabled]}
                  onPress={check}
                  disabled={!text.trim()}
                  accessibilityRole="button"
                >
                  <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.text.inverse} />
                  <Text style={styles.primaryText}>Check backup</Text>
                </TouchableOpacity>
              )}
              {error && (
                <View style={styles.error} accessibilityRole="alert">
                  <Ionicons name="alert-circle-outline" size={18} color={COLORS.coral} />
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}
              {s && (
                <View style={styles.summary} accessibilityRole="summary">
                  <Text style={styles.summaryTitle}>Ready to import</Text>
                  {s.exportedAt && <Text style={styles.summaryMeta}>Exported {formatFullDate(s.exportedAt)}</Text>}
                  <SummaryLine icon="film-outline" text={`${s.movieLogs} movie log${s.movieLogs !== 1 ? 's' : ''}`} />
                  <SummaryLine icon="tv-outline" text={`${s.episodeLogs} episode log${s.episodeLogs !== 1 ? 's' : ''}`} />
                  {s.rewatches > 0 && <SummaryLine icon="repeat" color={COLORS.rewatch} text={`${s.rewatches} rewatch${s.rewatches !== 1 ? 'es' : ''} (kept as rewatches)`} />}
                  <SummaryLine icon="bookmark-outline" text={`${s.watchlist} on watchlist · ${s.favorites} favorites`} />
                  {s.skipped > 0 && <SummaryLine icon="warning-outline" color={COLORS.warning} text={`${s.skipped} unreadable entr${s.skipped !== 1 ? 'ies' : 'y'} will be skipped`} />}
                </View>
              )}
              {parsed && (
                <View style={styles.actions}>
                  <TouchableOpacity style={[styles.primary, busy && styles.disabled]} onPress={() => run('merge')} disabled={busy} accessibilityRole="button" accessibilityHint="Keeps your current data and adds what is new">
                    {busy ? <ActivityIndicator color={COLORS.text.inverse} /> : <Ionicons name="git-merge-outline" size={18} color={COLORS.text.inverse} />}
                    <Text style={styles.primaryText}>Merge into my diary</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.danger, busy && styles.disabled]} onPress={() => run('replace')} disabled={busy} accessibilityRole="button">
                    <Ionicons name="swap-horizontal-outline" size={18} color={COLORS.coral} />
                    <Text style={styles.dangerText}>{confirmReplace ? 'Tap again to replace everything' : 'Replace all my data'}</Text>
                  </TouchableOpacity>
                  {confirmReplace && (
                    <Text style={styles.warn}>Your current log, watchlist and favorites will be overwritten by this backup.</Text>
                  )}
                </View>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        </SwipeDismissSheet>
      </View>
    </Modal>
  );
};

const SummaryLine: React.FC<{ icon: React.ComponentProps<typeof Ionicons>['name']; text: string; color?: string }> = ({ icon, text, color = COLORS.text.secondary }) => (
  <View style={styles.summaryLine}>
    <Ionicons name={icon} size={15} color={color} />
    <Text style={[styles.summaryText, { color }]}>{text}</Text>
  </View>
);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  overlay: { flex: 1, backgroundColor: COLORS.overlay.dark },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.m,
    paddingBottom: SPACING.s,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.border,
  },
  headerSide: { width: 72 },
  cancel: { ...TYPE.body, color: COLORS.text.secondary },
  title: { ...TYPE.heading, flex: 1, textAlign: 'center', color: COLORS.text.primary },
  body: { padding: SPACING.m, gap: SPACING.m, paddingBottom: SPACING.xxl },
  help: { ...TYPE.label, color: COLORS.text.secondary },
  input: {
    ...TYPE.caption,
    fontFamily: 'SpaceGrotesk_500Medium',
    color: COLORS.text.primary,
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.m,
    padding: SPACING.m,
    minHeight: 160,
    maxHeight: 260,
  },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    height: 50,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.primary,
  },
  primaryText: { ...TYPE.bodyStrong, color: COLORS.text.inverse },
  disabled: { opacity: 0.45 },
  danger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    height: 48,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.coralSubtle,
    borderWidth: 1,
    borderColor: COLORS.coralBorder,
  },
  dangerText: { ...TYPE.bodyStrong, color: COLORS.coral },
  warn: { ...TYPE.caption, color: COLORS.coral, textAlign: 'center' },
  actions: { gap: SPACING.s },
  error: {
    flexDirection: 'row',
    gap: SPACING.s,
    padding: SPACING.ms,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.coralSubtle,
  },
  errorText: { ...TYPE.label, flex: 1, color: COLORS.coral },
  summary: {
    padding: SPACING.m,
    borderRadius: BORDER_RADIUS.m,
    backgroundColor: COLORS.card,
    gap: SPACING.s,
  },
  summaryTitle: { ...TYPE.heading, color: COLORS.text.primary },
  summaryMeta: { ...TYPE.caption, color: COLORS.text.muted, marginTop: -4 },
  summaryLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.s },
  summaryText: { ...TYPE.label },
});
