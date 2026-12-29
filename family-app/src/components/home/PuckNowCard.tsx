import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { formatClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { minutesToCool } from '@/lib/acFan';
import { explainPuck } from '@/lib/puckExplain';
import { DEMO_HREF, TEACH_MORE_HREF } from '@/lib/routes';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';

/** Room for "Back to plan now" also when it is not there: the AC switch below must not jump away under the finger. */
const CARD_H = 142;

interface Props {
  /** the phone clock, ticking, from the screen */
  now: number;
}

/**
 * Two quiet lines under the reading: why the AC is where it is, and what the puck does next. A third line only
 * when the family must know something: a TEST is running, a change is waiting, or a temperature is not taught.
 */
export function PuckNowCard({ now }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const { telemetry, settings, backToPlan } = useApp();
  const [askedAt, setAskedAt] = useState(0);
  const deg = (celsius: number) =>
    settings.unit === 'fahrenheit' ? `${Math.round(celsius * 1.8 + 32)} °F` : `${celsius} °C`;
  const lines = explainPuck(telemetry, now, deg);
  const missing = telemetry.teach ?? [];
  const cooling = minutesToCool(telemetry);
  // the AC is off the plan because of the family (a 2-hour choice, "cool me fast", or a "Too cold" / "Too warm" tap
  // not learned yet): they may go back to the plan now
  const holding =
    telemetry.acOn && (telemetry.puckMode === 'USER_HOLD' || telemetry.puckMode === 'COOL_FAST' || !!telemetry.nudge);
  // waiting for the puck to confirm (its next reading is back on the plan); after 15 s the link works again
  const asking = holding && now - askedAt < 15_000;

  return (
    <View style={[styles.card, { minHeight: CARD_H * Math.max(1, fontScale) }]}>
      {telemetry.test ? (
        <Pressable
          onPress={() => router.push(DEMO_HREF)}
          accessibilityRole="button"
          accessibilityLabel={t('puckNow.testRunning', { time: formatClock(telemetry.minute ?? 0) })}
          style={styles.test}>
          <T variant="caption" style={styles.testText}>
            {t('puckNow.testRunning', { time: formatClock(telemetry.minute ?? 0) })}
          </T>
        </Pressable>
      ) : null}
      <T variant="caption" style={styles.center}>
        {t(lines.why.key, lines.why.params)}
      </T>
      <T variant="caption" tone="muted" style={styles.center}>
        {t('puckNow.next')}: {t(lines.next.key, lines.next.params)}
      </T>
      {cooling ? (
        <T variant="caption" tone="muted" style={styles.center}>
          {t('puckNow.coolIn', { min: cooling.minutes, temp: deg(cooling.to) })}
        </T>
      ) : null}
      {holding ? (
        <Pressable
          disabled={asking}
          onPress={() => {
            haptic.tap();
            setAskedAt(Date.now());
            backToPlan();
          }}
          accessibilityRole="button"
          accessibilityState={{ disabled: asking, busy: asking }}
          accessibilityLabel={asking ? t('puckNow.backToPlanAsked') : t('puckNow.backToPlan')}
          hitSlop={10}
          style={styles.planNow}>
          <T variant="caption" tone={asking ? 'muted' : 'blue'} style={styles.planNowText}>
            {asking ? t('puckNow.backToPlanAsked') : t('puckNow.backToPlan')}
          </T>
        </Pressable>
      ) : null}
      {telemetry.held ? (
        <T variant="caption" tone="peach" style={styles.center} accessibilityLiveRegion="polite">
          {t('puckNow.held')}
        </T>
      ) : null}
      {missing.length > 0 ? (
        <Pressable
          onPress={() => {
            haptic.tap();
            router.push(TEACH_MORE_HREF);
          }}
          accessibilityRole="button"
          accessibilityLabel={t('puckNow.teachButton')}
          hitSlop={8}
          style={styles.teach}>
          <T variant="caption" tone="peach" style={styles.center}>
            {t('puckNow.teachMissing', { temps: missing.join(', ') })}{' '}
            <T variant="caption" tone="blue">
              {t('puckNow.teachButton')}
            </T>
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      marginHorizontal: spacing.screen,
      marginTop: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.control,
      backgroundColor: colors.ink08,
      gap: spacing.xxs,
      justifyContent: 'center',
    },
    center: { textAlign: 'center' },
    teach: { minHeight: 32, justifyContent: 'center' },
    planNow: { alignSelf: 'center', minHeight: 32, justifyContent: 'center', paddingHorizontal: spacing.sm },
    planNowText: { textAlign: 'center', fontWeight: '600' },
    test: {
      alignSelf: 'center',
      paddingVertical: spacing.xxs,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.control,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.peachDeep,
      marginBottom: spacing.xxs,
    },
    testText: { color: colors.ink, textAlign: 'center' },
  });
