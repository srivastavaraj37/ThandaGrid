import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { spacing, typeScale, useColors } from '@/theme';
import { formatClock, toDisplayTemp } from '@/lib/format';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { DayStrip } from '@/components/plan/DayStrip';
import { T } from '@/components/ui/T';

/** The comfort guard in the puck's rules (tg_logic.h): above this for 10 minutes, the AC cools straight away. */
const COMFORT_GUARD_C = 28.5;
/** The evening peak setting. */
const PEAK_SET_C = 28;

/**
 * Today's plan, as the puck runs it. The times are the same in every ThandaGrid home so the DISCOM can plan
 * around them, which is why they are shown here rather than edited.
 */
export default function PlanScreen() {
  const colors = useColors();
  const { settings, plan, telemetry } = useApp();
  const { t } = useTranslation();
  const unitLabel = settings.unit === 'fahrenheit' ? '°F' : '°C';
  const show = (c: number) => (settings.unit === 'fahrenheit' ? toDisplayTemp(c, 'fahrenheit') : c);

  return (
    <Screen scroll tabBar={false}>
      <Pressable onPress={() => router.back()} accessibilityLabel={t('common.back')} hitSlop={12} style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>

      <View style={styles.titleBlock}>
        <T variant="title">{t('plan.title')}</T>
        <T variant="body" tone="muted">
          {t('plan.subtitle')}
        </T>
      </View>

      <DayStrip plan={plan} />
      <T variant="caption" tone="faint" style={styles.hint}>
        {t('plan.rulesNote')}
      </T>

      <T variant="body" style={styles.summary}>
        {t('plan.summary', {
          precool: formatClock(plan.precoolAt),
          peakStart: formatClock(plan.peakStart, true),
          peakEnd: formatClock(plan.peakEnd),
          limit: show(PEAK_SET_C),
          unit: unitLabel,
        })}
      </T>
      <T variant="body" tone="muted" style={styles.paragraph}>
        {t('plan.returnAt', { time: formatClock(23 * 60 + (telemetry.slot ?? 0)) })}
      </T>

      <View style={styles.section}>
        <T variant="section">{t('plan.comfortLimit')}</T>
        <T variant="display" style={styles.limit}>
          {String(show(COMFORT_GUARD_C))} {unitLabel}
        </T>
        <T variant="body" tone="muted">
          {t('plan.comfortLimitNote')}
        </T>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 44 },
  titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
  hint: { marginTop: spacing.sm },
  summary: { marginTop: spacing.xxl },
  paragraph: { marginTop: spacing.sm },
  section: { marginTop: spacing.xxxl, gap: spacing.xs },
  limit: { fontSize: typeScale.display, lineHeight: 54, letterSpacing: -1.5, marginVertical: spacing.sm },
});
