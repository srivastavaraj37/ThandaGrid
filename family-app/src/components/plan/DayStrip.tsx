import { Pressable, StyleSheet, View } from 'react-native';
import { radii, type Palette, useThemedStyles, useColors } from '@/theme';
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
  /** the puck's own plan: each part of the day, warmer than the family's temperature or not */
  blocks?: { start: number; end: number; warm: boolean }[];
  /** Omit to show the plan without letting it be changed (the puck's rules are fixed). */
  onPeakPress?: () => void;
}

/** A quiet 24-hour strip: blue normally, peach for the peak. */
export function DayStrip({ plan, blocks, onPeakPress }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const start = (plan.peakStart / MINUTES_IN_DAY) * 100;
  const peak = ((plan.peakEnd - plan.peakStart) / MINUTES_IN_DAY) * 100;

  // a part that runs past midnight is drawn at both ends of the strip
  const parts = (
    blocks ?? [
      { start: 0, end: plan.peakStart, warm: false },
      { start: plan.peakStart, end: plan.peakEnd, warm: true },
      { start: plan.peakEnd, end: MINUTES_IN_DAY, warm: false },
    ]
  ).flatMap((part) => (part.end > part.start ? [part] : [{ ...part, end: MINUTES_IN_DAY }, { ...part, start: 0 }]));

  return (
    <View style={styles.wrap}>
      <View style={styles.strip}>
        {parts.map((part) => (
          <View
            key={part.start}
            style={[
              styles.segment,
              {
                left: `${(part.start / MINUTES_IN_DAY) * 100}%`,
                width: `${((part.end - part.start) / MINUTES_IN_DAY) * 100}%`,
                backgroundColor: part.warm ? colors.peach : colors.lightBlue,
              },
            ]}
          />
        ))}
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
  wrap: { paddingTop: 0 },
  strip: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 14,
    borderRadius: radii.pill,
    overflow: 'hidden',
    flexDirection: 'row',
  },
  segment: { position: 'absolute', top: 0, bottom: 0 },
  peakTouch: { position: 'absolute', top: 0, height: 14 },
  ticks: {
    marginTop: 22,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
