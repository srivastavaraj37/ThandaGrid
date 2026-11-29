import { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { colors, radii, spacing } from '@/theme';
import { springConfig } from '@/lib/motion';
import { haptic } from '@/lib/haptics';
import { useTranslation, type TranslationKey } from '@/i18n';
import type { FanSpeed } from '@/lib/types';
import { T } from '@/components/ui/T';

const OPTIONS: { value: FanSpeed; labelKey: TranslationKey }[] = [
  { value: 'low', labelKey: 'home.fanLow' },
  { value: 'medium', labelKey: 'home.fanMid' },
  { value: 'high', labelKey: 'home.fanHigh' },
];

interface Props {
  value: FanSpeed;
  onChange: (fan: FanSpeed) => void;
}

export function FanSelector({ value, onChange }: Props) {
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const indicator = useSharedValue(0);
  const width = useSharedValue(0);
  const index = OPTIONS.findIndex((option) => option.value === value);

  useEffect(() => {
    const target = 4 + ((width.get() - 8) / OPTIONS.length) * index;
    indicator.value = reduced ? target : withSpring(target, springConfig);
  }, [index, indicator, width, reduced]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicator.value }],
    width: Math.max(0, (width.value - 8) / OPTIONS.length),
  }));

  return (
    <View style={styles.row}>
      <View>
        <T variant="section">{t('home.fanSpeed')}</T>
      </View>
      <View
        style={styles.segments}
        onLayout={(event) => {
          // Reanimated shared values are intentionally mutated in layout callbacks.
          // eslint-disable-next-line react-hooks/immutability
          width.value = event.nativeEvent.layout.width;
          // eslint-disable-next-line react-hooks/immutability
          indicator.value =
            4 + ((event.nativeEvent.layout.width - 8) / OPTIONS.length) * index;
        }}>
        <Animated.View style={[styles.indicator, indicatorStyle]} />
        {OPTIONS.map((option) => {
          const active = option.value === value;
          const label = t(option.labelKey);
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                haptic.tap();
                onChange(option.value);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={t('home.fanSpeedA11y', { label })}
              style={styles.segment}>
              <T variant="caption" style={{ color: active ? colors.blueDeep : colors.ink60 }}>
                {label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 64,
    gap: spacing.md,
  },
  segments: {
    flex: 1,
    maxWidth: 210,
    height: 44,
    borderRadius: radii.control,
    backgroundColor: colors.creamDeep,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  indicator: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: 4,
    borderRadius: radii.chip,
    backgroundColor: colors.creamLight,
  },
  segment: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
