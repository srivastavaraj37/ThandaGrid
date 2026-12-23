import { Pressable, StyleSheet, View } from 'react-native';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import type { Telemetry } from '@/lib/types';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

interface Props {
  telemetry: Telemetry;
  unit: 'celsius' | 'fahrenheit';
  onFeedback: (dir: 1 | -1) => void;
}

/**
 * "Too cold" / "Too warm": the AC moves 1 degree now (no 2-hour hold) and the puck learns how this family likes
 * the room. The caption says what it has learned so far, only as the puck reports it.
 */
export function FeelRow({ telemetry, unit, onFeedback }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const enabled = telemetry.acOn;
  // the plan's limit right now (from the puck): "Too warm" cannot go cooler, "Too cold" cannot go warmer
  const lim = telemetry.lim ?? 0;
  const noCooler = (lim & 1) !== 0;
  const noWarmer = (lim & 2) !== 0;

  const degrees = (c: number) => (unit === 'fahrenheit' ? `${Math.round(Math.abs(c) * 1.8)} °F` : `${Math.abs(c)} °C`);
  const count = telemetry.learnN;
  const learned = telemetry.learnC ?? 0;
  const taps = count === 1 ? t('home.feelTapsOne') : t('home.feelTapsMany', { count: count ?? 0 });
  const learnedCaption =
    count === undefined
      ? t('home.feelTeaches')
      : count === 0
        ? t('home.feelNothingYet')
        : learned < 0
          ? t('home.feelLearnedCooler', { deg: degrees(learned), count, taps })
          : learned > 0
            ? t('home.feelLearnedWarmer', { deg: degrees(learned), count, taps })
            : t('home.feelLearnedPlan', { count, taps });
  const caption =
    noCooler && !noWarmer ? t('home.feelLimitCool') : noWarmer && !noCooler ? t('home.feelLimitWarm') : learnedCaption;

  const button = (dir: 1 | -1, label: string) => {
    const on = enabled && !(dir === -1 ? noCooler : noWarmer);
    return (
      <Pressable
        disabled={!on}
        onPress={() => {
          haptic.tap();
          onFeedback(dir);
        }}
        accessibilityRole="button"
        accessibilityState={{ disabled: !on }}
        accessibilityLabel={label}
        accessibilityHint={t('home.feelHint')}
        style={({ pressed }) => [styles.segment, pressed && styles.segmentPressed]}
      >
        <T variant="caption" style={{ color: on ? colors.blueDeep : colors.ink40 }}>
          {label}
        </T>
      </Pressable>
    );
  };

  return (
    <View style={styles.row}>
      <View style={styles.titleCol}>
        <T variant="section">{t('home.feelTitle')}</T>
        <T variant="caption" tone="muted">
          {caption}
        </T>
      </View>
      <View style={styles.segments}>
        {button(1, t('home.feelCold'))}
        {button(-1, t('home.feelWarm'))}
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 64,
      gap: spacing.md,
    },
    titleCol: { flex: 1, flexShrink: 1, gap: 2 },
    segments: {
      width: 176,
      flexShrink: 0,
      height: 44,
      borderRadius: radii.control,
      backgroundColor: colors.creamDeep,
      flexDirection: 'row',
      padding: 4,
      gap: 4,
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.chip,
      backgroundColor: colors.creamLight,
    },
    segmentPressed: { opacity: 0.6 },
  });
