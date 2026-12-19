import React, { useEffect, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Modal, Linking,
  ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { builtInTmdbKey, useAppStore } from '../store/appStore';
import { tmdbService } from '../services/tmdbService';
import { COLORS, SPACING, FONTS, BORDER_RADIUS, TYPE } from '../constants/theme';

const KEY_HELP_URL = 'https://www.themoviedb.org/settings/api';
/** TMDB v3 keys are 32 characters; v4 read tokens are much longer. */
const MIN_KEY_LENGTH = 20;

interface ApiKeyModalProps {
  /** Opened from Profile to change the key. Without it, the modal appears by itself when no key is set. */
  editing?: { visible: boolean; onClose: (saved: boolean) => void };
}

export const ApiKeyModal: React.FC<ApiKeyModalProps> = ({ editing }) => {
  const tmdbApiKey = useAppStore(s => s.tmdbApiKey);
  const consentGiven = useAppStore(s => s.consentGiven);
  const setTmdbApiKey = useAppStore(s => s.setTmdbApiKey);

  const [inputValue, setInputValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Wait for the privacy dialog: iOS can't present two modals at once, and no
  // request may go out before consent.
  const visible = editing ? editing.visible : !tmdbApiKey?.trim() && consentGiven !== null;

  useEffect(() => {
    if (!visible) return;
    setInputValue('');
    setError(null);
  }, [visible]);

  const handleSave = async () => {
    const key = inputValue.trim();
    if (key.length < MIN_KEY_LENGTH || /\s/.test(key)) {
      setError("That doesn't look like a TMDB key. Copy the whole key and try again.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      // Offline or TMDB down: accept it, a wrong key shows up as a load error later.
      if (await tmdbService.checkApiKey(key) === 'invalid') {
        setError('TMDB rejected this key. Check that you copied all of it.');
        return;
      }
      if (await setTmdbApiKey(key)) editing?.onClose(true);
      else setError("Couldn't save the key on this device. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const useBuiltIn = async () => {
    setSaving(true);
    try {
      if (await setTmdbApiKey(null)) editing?.onClose(true);
    } finally {
      setSaving(false);
    }
  };

  const openHelp = () => {
    Linking.openURL(KEY_HELP_URL).catch(() => setError(`Couldn't open your browser. Go to ${KEY_HELP_URL}`));
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => editing?.onClose(false)}
      statusBarTranslucent
    >
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
          <View style={styles.card} accessibilityViewIsModal>
            <View style={styles.headerRow}>
              <Ionicons name="key-outline" size={24} color={COLORS.primary} />
              <Text style={styles.title} accessibilityRole="header">{editing ? 'Change TMDB key' : 'TMDB key needed'}</Text>
              {editing && (
                <TouchableOpacity
                  onPress={() => editing.onClose(false)}
                  hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                >
                  <Ionicons name="close" size={22} color={COLORS.text.secondary} />
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.description}>
              {editing
                ? 'Movie and show details come from TMDB. Paste a new key to replace the current one. It is stored only on this device.'
                : 'Movie and show details come from TMDB, which needs a free personal key. It is stored only on this device.'}
            </Text>

            <TouchableOpacity onPress={openHelp} style={styles.linkButton} accessibilityRole="link">
              <Text style={styles.linkText}>Get a free key from TMDB</Text>
              <Ionicons name="open-outline" size={15} color={COLORS.primary} />
            </TouchableOpacity>

            <TextInput
              style={[styles.input, error && styles.inputError]}
              placeholder="Paste your key"
              placeholderTextColor={COLORS.text.muted}
              value={inputValue}
              onChangeText={(text) => {
                setInputValue(text);
                setError(null);
              }}
              onSubmitEditing={handleSave}
              editable={!saving}
              returnKeyType="done"
              autoCorrect={false}
              autoCapitalize="none"
              autoComplete="off"
              accessibilityLabel="TMDB key"
            />
            {error && <Text style={styles.errorText} accessibilityLiveRegion="polite">{error}</Text>}

            <TouchableOpacity
              style={[styles.saveButton, saving && styles.saveButtonDisabled]}
              onPress={handleSave}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving, busy: saving }}
            >
              {saving
                ? <ActivityIndicator color={COLORS.background} size="small" />
                : <Text style={styles.saveButtonText}>Save key</Text>}
            </TouchableOpacity>

            {editing && builtInTmdbKey && tmdbApiKey !== builtInTmdbKey && (
              <TouchableOpacity onPress={useBuiltIn} disabled={saving} style={styles.secondaryButton} accessibilityRole="button">
                <Text style={styles.linkText}>Use the built-in key instead</Text>
              </TouchableOpacity>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: COLORS.overlay.dark,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACING.l,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
    backgroundColor: COLORS.surface,
    borderRadius: BORDER_RADIUS.l,
    padding: SPACING.l,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.s,
    marginBottom: SPACING.m,
  },
  title: {
    ...TYPE.title,
    flex: 1,
    color: COLORS.text.primary,
  },
  description: {
    ...TYPE.body,
    color: COLORS.text.secondary,
  },
  linkButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    minHeight: 44,
    marginBottom: SPACING.s,
  },
  linkText: {
    fontFamily: FONTS.bodySemiBold,
    fontSize: 14,
    color: COLORS.primary,
  },
  input: {
    backgroundColor: COLORS.background,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: BORDER_RADIUS.s,
    padding: SPACING.m,
    color: COLORS.text.primary,
    fontFamily: FONTS.body,
    fontSize: 16,
    marginBottom: SPACING.m,
  },
  inputError: {
    borderColor: COLORS.coral,
  },
  errorText: {
    color: COLORS.coral,
    fontFamily: FONTS.bodyMedium,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.m,
  },
  saveButton: {
    minHeight: 50,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: COLORS.primary,
    borderRadius: BORDER_RADIUS.s,
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: COLORS.background,
    fontFamily: FONTS.heading,
    fontSize: 16,
  },
  secondaryButton: {
    minHeight: 44,
    marginTop: SPACING.s,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
