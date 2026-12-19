import React, { useRef, useState, useEffect } from 'react';
import { View, Text, Animated, PanResponder, StyleSheet, TouchableOpacity, LayoutAnimation, ActivityIndicator, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, FONTS, SPACING, BORDER_RADIUS } from '../constants/theme';



const REVEAL_THRESHOLD = -72;          // where the row rests when delete is revealed
const COMMIT_AT = -56;                 // beyond this on release, snap to revealed
const OVERDRAG_LIMIT = 24;             // max rubber-band travel past REVEAL_THRESHOLD
const FLING_VELOCITY = 0.45;           // px/ms — above this a flick decides direction

interface SwipeableRowProps {
    children: React.ReactNode;
    /** May return a promise; if the row is still there once it settles, it slides back. */
    onDelete: () => unknown;
    height?: number;
    isLoading?: boolean;
    /** What gets deleted, for screen readers. */
    itemLabel?: string;
}

export const SwipeableRow = React.memo<SwipeableRowProps>(({ children, onDelete, height, isLoading, itemLabel }) => {
    const translateX = useRef(new Animated.Value(0)).current;
    const revealedRef = useRef(false);
    const [measuredHeight, setMeasuredHeight] = useState<number | undefined>(height);
    const isDeleting = useRef(false);
    const isMounted = useRef(true);
    const { width: screenWidth } = useWindowDimensions();

    useEffect(() => {
        isMounted.current = true;
        return () => { isMounted.current = false; translateX.stopAnimation(); };
    }, [translateX]);

    const snapTo = (value: number, velocity = 0) => {
        Animated.spring(translateX, {
            toValue: value,
            velocity,
            // Critically damped — fast but no overshoot wiggle
            damping: 26,
            stiffness: 340,
            mass: 0.55,
            overshootClamping: value === 0,
            restDisplacementThreshold: 0.1,
            restSpeedThreshold: 0.1,
            useNativeDriver: true,
        }).start();
    };

    const panResponder = useRef(
        PanResponder.create({
            // Only grab the gesture once the user is clearly swiping horizontally.
            // This prevents stealing vertical scrolls from the FlatList.
            onMoveShouldSetPanResponder: (_, gesture) => {
                return Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.6;
            },
            // While delete is showing, a tap on the row puts it back.
            onStartShouldSetPanResponderCapture: () => revealedRef.current,
            onPanResponderGrant: () => {
                translateX.stopAnimation();
            },
            onPanResponderMove: (_, gesture) => {
                const base = revealedRef.current ? REVEAL_THRESHOLD : 0;
                let next = base + gesture.dx;

                if (next > 0) {
                    // Rubber-band when dragging right past the resting position
                    next = next * 0.35;
                } else if (next < REVEAL_THRESHOLD) {
                    // Rubber-band when dragging left past the revealed stop
                    const over = REVEAL_THRESHOLD - next;
                    const damped = OVERDRAG_LIMIT * (1 - 1 / (over / OVERDRAG_LIMIT + 1));
                    next = REVEAL_THRESHOLD - damped;
                }

                translateX.setValue(next);
            },
            onPanResponderRelease: (_, gesture) => {
                const vx = gesture.vx;                        // px / ms, signed
                const flingLeft = vx <= -FLING_VELOCITY;
                const flingRight = vx >= FLING_VELOCITY;

                if (revealedRef.current) {
                    // Already revealed: close on right fling / right drag, else stay open
                    const tapped = Math.abs(gesture.dx) < 6 && Math.abs(gesture.dy) < 6;
                    if (tapped || flingRight || gesture.dx > 24) {
                        revealedRef.current = false;
                        snapTo(0, vx);
                    } else {
                        snapTo(REVEAL_THRESHOLD, vx);
                    }
                    return;
                }

                // Not revealed: commit on left fling or when past the threshold
                if (flingLeft || gesture.dx <= COMMIT_AT) {
                    if (!revealedRef.current) {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    }
                    revealedRef.current = true;
                    snapTo(REVEAL_THRESHOLD, vx);
                } else {
                    snapTo(0, vx);
                }
            },
            onPanResponderTerminate: () => {
                // Another responder stole the gesture — settle somewhere sane.
                snapTo(revealedRef.current ? REVEAL_THRESHOLD : 0);
            },
        })
    ).current;

    const handleConfirmDelete = () => {
        if (isDeleting.current || isLoading) return;
        isDeleting.current = true;
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Animated.timing(translateX, {
            toValue: -screenWidth,
            duration: 200,
            useNativeDriver: true,
        }).start(() => {
            LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
            Promise.resolve(onDelete()).catch(() => {}).finally(() => {
                // Still here: the delete failed, so don't leave an empty gap behind.
                if (!isMounted.current) return;
                isDeleting.current = false;
                revealedRef.current = false;
                snapTo(0);
            });
        });
    };

    const deleteOpacity = translateX.interpolate({
        inputRange: [REVEAL_THRESHOLD, REVEAL_THRESHOLD / 2, 0],
        outputRange: [1, 0.6, 0],
        extrapolate: 'clamp',
    });
    const deleteScale = translateX.interpolate({
        inputRange: [REVEAL_THRESHOLD, 0],
        outputRange: [1, 0.85],
        extrapolate: 'clamp',
    });

    return (
        <View style={[styles.container, measuredHeight != null && { height: measuredHeight }]}>
            {/* Delete button background */}
            <Animated.View style={[styles.deleteBackground, { opacity: deleteOpacity }]}>
                <Animated.View style={{ transform: [{ scale: deleteScale }] }}>
                    <TouchableOpacity
                        style={styles.deleteButton}
                        onPress={handleConfirmDelete}
                        activeOpacity={0.7}
                        disabled={isLoading}
                        accessibilityRole="button"
                        accessibilityLabel={itemLabel ? `Delete ${itemLabel}` : 'Delete'}
                    >
                        {isLoading ? (
                            <ActivityIndicator color={COLORS.text.primary} size="small" />
                        ) : (
                            <>
                                <Ionicons name="trash" size={18} color={COLORS.text.primary} />
                                <Text style={styles.deleteText}>Delete</Text>
                            </>
                        )}
                    </TouchableOpacity>
                </Animated.View>
            </Animated.View>

            {/* Swipeable content */}
            <Animated.View
                style={[styles.content, { transform: [{ translateX }] }]}
                {...panResponder.panHandlers}
                onLayout={height == null ? (e) => {
                    const h = e.nativeEvent.layout.height;
                    if (h > 0 && measuredHeight !== h) setMeasuredHeight(h);
                } : undefined}
            >
                {children}
            </Animated.View>
        </View>
    );
});

const styles = StyleSheet.create({
    container: {
        overflow: 'hidden',
        position: 'relative',
    },
    deleteBackground: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: COLORS.coral,
        borderRadius: BORDER_RADIUS.m,
        justifyContent: 'center',
        alignItems: 'flex-end',
        paddingRight: 0,
    },
    deleteButton: {
        width: 72,
        height: '100%',
        justifyContent: 'center',
        alignItems: 'center',
        gap: SPACING.xs,
    },
    deleteText: {
        color: COLORS.text.primary,
        fontFamily: FONTS.bodyMedium,
        fontSize: 11,
    },
    content: {
        flex: 1,
    },
});
