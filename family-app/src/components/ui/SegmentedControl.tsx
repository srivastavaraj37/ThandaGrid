import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { radii, type Palette, useThemedStyles } from '@/theme';
import { springConfig } from '@/lib/motion';
import { haptic } from '@/lib/haptics';
import { T } from './T';

interface Option<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}

/** The same quiet pill treatment used elsewhere in the app, for a small set of choices. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
}: Props<T>) {
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const indicator = useSharedValue(0);
  const index = Math.max(0, options.findIndex((option) => option.value === value));
  const segmentWidth = width > 0 ? (width - 8) / options.length : 0;

  useEffect(() => {
    const target = 4 + segmentWidth * index;
    indicator.value = reduced ? target : withSpring(target, springConfig);
  }, [index, segmentWidth, reduced, indicator]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicator.value }],
  }));

  return (
    <View
      style={styles.control}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="tablist"
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      <Animated.View
        style={[
          styles.indicator,
          { width: Math.max(0, segmentWidth) },
          indicatorStyle,
        ]}
      />
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            style={styles.segment}
            onPress={() => {
              if (!selected) {
                haptic.tap();
                onChange(option.value);
              }
            }}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected }}>
            <T
              variant="body"
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              style={selected ? styles.selectedLabel : styles.label}>
              {option.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  control: {
    height: 48,
    borderRadius: radii.pill,
    backgroundColor: colors.creamDeep,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 4,
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    left: 0,
    top: 4,
    bottom: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.chosen,
    boxShadow: `0px 2px 6px ${colors.shadow}`,
  },
  segment: {
    flex: 1,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { color: colors.ink60 },
  selectedLabel: { color: colors.ink, fontWeight: '500' },
});
