import React, { useEffect, useRef, useCallback } from 'react';
import { Text, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, FONTS, SPACING, BORDER_RADIUS, TYPE } from '../constants/theme';

export interface SnackbarConfig {
    message: string;
    type?: 'success' | 'error' | 'info';
    duration?: number;
    /** Optional inline action, e.g. Undo. Tapping it also dismisses the bar. */
    action?: { label: string; onPress: () => void };
}

interface SnackbarProps {
    config: SnackbarConfig | null;
    onDismiss: () => void;
}

const ICON_MAP = {
    success: { name: 'checkmark-circle' as const, color: COLORS.teal },
    error: { name: 'alert-circle' as const, color: COLORS.coral },
    info: { name: 'information-circle' as const, color: COLORS.primary },
};

const BG_MAP = {
    success: COLORS.tealMuted,
    error: COLORS.coralMuted,
    info: COLORS.primaryMuted,
};

export const Snackbar: React.FC<SnackbarProps> = ({ config, onDismiss }) => {
    const insets = useSafeAreaInsets();
    const translateY = useRef(new Animated.Value(80)).current;
    const opacity = useRef(new Animated.Value(0)).current;
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    const configRef = useRef(config);
    configRef.current = config;

    const hide = useCallback(() => {
        const hiding = configRef.current;
        Animated.parallel([
            Animated.timing(translateY, { toValue: 80, duration: 250, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 0, duration: 250, useNativeDriver: true }),
        ]).start(() => {
            // Don't dismiss a newer message that replaced this one mid-animation.
            if (configRef.current === hiding) onDismiss();
        });
    }, [onDismiss, translateY, opacity]);

    useEffect(() => {
        if (!config) return;

        // Reset & slide up from bottom
        translateY.setValue(80);
        opacity.setValue(0);
        const animation = Animated.parallel([
            Animated.spring(translateY, { toValue: 0, useNativeDriver: true, damping: 18, stiffness: 200 }),
            Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        ]);
        animation.start();

        // Auto-dismiss
        timer.current = setTimeout(hide, config.duration ?? 2200);
        return () => { 
            if (timer.current) clearTimeout(timer.current); 
            animation.stop();
        };
    }, [config, hide, translateY, opacity]);

    if (!config) return null;

    const type = config.type ?? 'success';
    const icon = ICON_MAP[type];
    const bg = BG_MAP[type];

    // Sit above the tab bar: tab bar is ~56px of content + safe-area bottom
    const bottomOffset = insets.bottom + 72;

    return (
        <Animated.View
            style={[styles.container, { bottom: bottomOffset, backgroundColor: bg, transform: [{ translateY }], opacity }]}
            pointerEvents="box-none"
        >
            <TouchableOpacity
                style={styles.touchable}
                onPress={hide}
                activeOpacity={0.8}
                accessibilityRole="alert"
                accessibilityLabel={config.message}
                accessibilityHint="Double tap to dismiss"
            >
                <Ionicons name={icon.name} size={20} color={icon.color} />
                <Text style={[styles.message, { color: icon.color }]} numberOfLines={2}>{config.message}</Text>
            </TouchableOpacity>
            {config.action && (
                <TouchableOpacity
                    style={styles.action}
                    onPress={() => {
                        config.action?.onPress();
                        hide();
                    }}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel={config.action.label}
                >
                    <Text style={styles.actionText}>{config.action.label}</Text>
                </TouchableOpacity>
            )}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    container: {
        position: 'absolute',
        left: SPACING.m,
        right: SPACING.m,
        paddingHorizontal: SPACING.m,
        paddingVertical: SPACING.s,
        borderRadius: BORDER_RADIUS.m,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: COLORS.white.alpha06,
        zIndex: 9999,
        elevation: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.s,
    },
    action: {
        paddingHorizontal: SPACING.ms,
        paddingVertical: SPACING.xs,
        borderRadius: BORDER_RADIUS.round,
        backgroundColor: COLORS.white.alpha10,
    },
    actionText: {
        ...TYPE.bodyStrong,
        fontSize: 14,
        color: COLORS.text.primary,
    },
    touchable: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: SPACING.s,
        flex: 1,
    },
    message: {
        fontFamily: FONTS.bodyMedium,
        fontSize: 14,
        flex: 1,
    },
});
