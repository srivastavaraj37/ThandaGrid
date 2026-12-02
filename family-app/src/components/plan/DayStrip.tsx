import { Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { formatClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useTranslation, type TranslationKey } from '@/i18n';
import type { DayPlan } from '@/lib/types';
import { T } from '@/components/ui/T';

const MINUTES_IN_DAY = 1440;
const TICKS: TranslationKey[] = [
  'plan.tick12am',
  'plan.tick6am',
  'plan.tick12pm',
  'plan.tick6pm',
  'plan.tick12am',
];

interface Props {
  plan: DayPlan;
  /** Omit both to show the plan without letting it be changed (the puck's rules are fixed). */
  onPrecoolPress?: () => void;
  onPeakPress?: () => void;
}

/** A quiet 24-hour strip: blue normally, peach for the peak, one ink pre-cool mark. */
export function DayStrip({ plan, onPrecoolPress, onPeakPress }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const start = (plan.peakStart / MINUTES_IN_DAY) * 100;
  const peak = ((plan.peakEnd - plan.peakStart) / MINUTES_IN_DAY) * 100;
  const precool = (plan.precoolAt / MINUTES_IN_DAY) * 100;

  return (
    <View style={styles.wrap}>
      <View style={styles.strip}>
        <View style={[styles.segment, { left: '0%', width: `${start}%`, backgroundColor: colors.lightBlue }]} />
        <View style={[styles.segment, { left: `${start}%`, width: `${peak}%`, backgroundColor: colors.peach }]} />
        <View
          style={[
            styles.segment,
            { left: `${start + peak}%`, width: `${100 - start - peak}%`, backgroundColor: colors.lightBlue },
          ]}
        />
      </View>

      <Pressable
        style={[styles.peakTouch, { left: `${start}%`, width: `${peak}%` }]}
        disabled={!onPeakPress}
        onPress={() => {
          haptic.tap();
          onPeakPress?.();
        }}
        accessibilityRole={onPeakPress ? 'button' : 'text'}
        accessibilityLabel={t('plan.peakA11y', {
          start: formatClock(plan.peakStart),
          end: formatClock(plan.peakEnd),
        })}
      />

      <Pressable
        style={[styles.markerTouch, { left: `${precool}%` }]}
        disabled={!onPrecoolPress}
        onPress={() => {
          haptic.tap();
          onPrecoolPress?.();
        }}
        accessibilityRole={onPrecoolPress ? 'button' : 'text'}
        accessibilityLabel={t('plan.precoolA11y', { time: formatClock(plan.precoolAt) })}>
        <View style={styles.marker} />
      </Pressable>

      <View style={styles.ticks}>
        {TICKS.map((tick, index) => (
          <T key={index} variant="caption" tone="faint">
            {t(tick)}
          </T>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  wrap: { paddingTop: spacing.lg },
  strip: {
    position: 'absolute',
    top: spacing.lg,
    left: 0,
    right: 0,
    height: 24,
    borderRadius: radii.pill,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  segment: { position: 'absolute', top: 0, bottom: 0 },
  peakTouch: { position: 'absolute', top: spacing.lg, height: 24 },
  markerTouch: {
    position: 'absolute',
    top: spacing.xxs,
    width: 24,
    height: 44,
    marginLeft: -12,
    alignItems: 'center',
  },
  marker: {
    width: 3,
    height: 34,
    borderRadius: 2,
    backgroundColor: colors.ink,
  },
  ticks: {
    marginTop: spacing.xl,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
