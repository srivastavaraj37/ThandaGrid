import { useMemo, useState } from 'react';
import { PanResponder, StyleSheet, View } from 'react-native';
import { radii, type Palette, useThemedStyles } from '@/theme';
import { haptic } from '@/lib/haptics';

const TRACK_H = 8;
const THUMB = 26;

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  accessibilityLabel: string;
}

/** One quiet track with a draggable thumb. No decorative animation. */
export function Slider({ value, min, max, step = 0.5, onChange, accessibilityLabel }: Props) {
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const progress = Math.min(1, Math.max(0, (value - min) / (max - min)));

  const updateFromX = (x: number) => {
    if (width <= 0) return;
    const raw = min + (Math.min(width, Math.max(0, x)) / width) * (max - min);
    const snapped = Math.round(raw / step) * step;
    const next = Number(Math.min(max, Math.max(min, snapped)).toFixed(2));
    if (next !== value) onChange(next);
  };

  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          haptic.tap();
          updateFromX(event.nativeEvent.locationX);
        },
        onPanResponderMove: (event) => updateFromX(event.nativeEvent.locationX),
      }),
    // `updateFromX` closes over these values, so a fresh responder is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [value, width, min, max, step, onChange],
  );

  const nudge = (delta: number) => {
    haptic.tap();
    onChange(Number(Math.min(max, Math.max(min, value + delta)).toFixed(2)));
  };

  return (
    <View
      {...pan.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={styles.touch}
      accessibilityRole="adjustable"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min, max, now: value, text: `${value} degrees` }}
      accessibilityActions={[
        { name: 'increment' },
        { name: 'decrement' },
      ]}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === 'increment') nudge(step);
        if (event.nativeEvent.actionName === 'decrement') nudge(-step);
      }}>
      <View style={styles.track} />
      <View style={[styles.fill, { width: `${progress * 100}%` }]} />
      <View style={[styles.thumb, { left: `${progress * 100}%` }]} pointerEvents="none" />
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  touch: { height: 44, justifyContent: 'center' },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: (44 - TRACK_H) / 2,
    height: TRACK_H,
    borderRadius: radii.pill,
    backgroundColor: colors.creamDeep,
  },
  fill: {
    position: 'absolute',
    left: 0,
    top: (44 - TRACK_H) / 2,
    height: TRACK_H,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
  },
  thumb: {
    position: 'absolute',
    top: (44 - THUMB) / 2,
    width: THUMB,
    height: THUMB,
    marginLeft: -THUMB / 2,
    borderRadius: THUMB / 2,
    backgroundColor: colors.creamLight,
    borderWidth: 2,
    borderColor: colors.blue,
  },
});
