import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { springConfig } from '@/lib/motion';
import { useTranslation, type TranslationKey } from '@/i18n';
import type { FanSpeed } from '@/lib/types';
import { T } from '@/components/ui/T';

// The comfort rules choose the ceiling fan: off with the AC off or on the family's own setting, low normally,
// medium for the comfort guard. So this shows the fan; it is not a control.
const OPTIONS: { value: FanSpeed; labelKey: TranslationKey }[] = [
  { value: 'off', labelKey: 'home.fanOff' },
  { value: 'low', labelKey: 'home.fanLow' },
  { value: 'medium', labelKey: 'home.fanMid' },
];

interface Props {
  value: FanSpeed;
}

export function FanSelector({ value }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const indicator = useSharedValue(0);
  const width = useSharedValue(0);
  const index = Math.max(0, OPTIONS.findIndex((option) => option.value === (value === 'high' ? 'medium' : value)));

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
      <View style={styles.titleCol}>
        <T variant="section">{t('home.fanSpeed')}</T>
        <T variant="caption" tone="muted">
          {t('home.fanByPuck')}
        </T>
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
            <View
              key={option.value}
              accessible
              accessibilityState={{ selected: active }}
              accessibilityLabel={active ? t('home.fanSpeedA11y', { label }) : undefined}
              importantForAccessibility={active ? 'yes' : 'no-hide-descendants'}
              style={styles.segment}>
              <T variant="caption" style={{ color: active ? colors.blueDeep : colors.ink60 }}>
                {label}
              </T>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 64,
    gap: spacing.md,
  },
  segments: {
    width: 176,
    flexShrink: 0,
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
  titleCol: { flex: 1, flexShrink: 1, gap: 2 },
});
