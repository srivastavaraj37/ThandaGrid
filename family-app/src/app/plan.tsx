import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { spacing, typeScale, useColors } from '@/theme';
import { formatClock, toDisplayTemp } from '@/lib/format';
import { DEFAULT_CONFIG, helpSetFor, peakSetFor, raised } from '@/lib/tg-logic';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { DayStrip } from '@/components/plan/DayStrip';
import { T } from '@/components/ui/T';

/**
 * Today's plan, as the puck runs it around the family's own temperature. Shown, not edited: the puck learns the
 * temperature from their choices, and the peak hours are the same in every home so the DISCOM can plan.
 */
export default function PlanScreen() {
  const colors = useColors();
  const { settings, plan, telemetry } = useApp();
  const { t } = useTranslation();
  const deg = (c: number) => (settings.unit === 'fahrenheit' ? `${toDisplayTemp(c, 'fahrenheit')} °F` : `${c} °C`);
  const c = DEFAULT_CONFIG;
  const wish = telemetry.wish ?? c.startSet;
  const own = deg(wish);
  const hour = (minute: number) => String(((Math.floor(minute / 60) + 11) % 12) + 1);
  const peak = peakSetFor(wish);
  const rows: [string, string][] = [
    [t('plan.peakTitle', { start: hour(plan.peakStart), end: hour(plan.peakEnd) }), t(peak === wish ? 'plan.peakSame' : 'plan.peakLine', { temp: deg(peak) })],
    [t('plan.helpTitle'), t('plan.helpLine', { temp: deg(helpSetFor(wish)), time: formatClock(c.eventStart) })],
    [t('plan.lateTitle', { start: hour(c.lateStart), end: hour(c.lateEnd) }), t('plan.lateLine', { temp: deg(raised(wish, c.lateRaise, c.wishMax)) })],
    [t('plan.fastTitle'), t('plan.fastLine', { from: deg(16), to: deg(c.fastMax), temp: own })],
    [t('plan.humidTitle'), t('plan.humidLine')],
    [t('plan.guardTitle'), t('plan.guardLine')],
  ];
  // the AC's own fan: shown only when the puck can change it
  if (telemetry.fanCtl === 2 || telemetry.fanReady || telemetry.fanLow?.length || telemetry.fanHigh?.length) rows.push([t('plan.fanTitle'), t('plan.fanLine')]);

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

      <View style={styles.own}>
        <T variant="section">{t('plan.yourTemp')}</T>
        <T variant="display" style={styles.temp}>
          {own}
        </T>
        <T variant="body" tone="muted">
          {t(telemetry.learnN || telemetry.profN ? 'plan.yourTempLearned' : 'plan.yourTempStart')}
        </T>
      </View>

      <DayStrip plan={plan} />

      <View style={styles.rows}>
        {rows.map(([title, line]) => (
          <View key={title} style={styles.item}>
            <T variant="section">{title}</T>
            <T variant="body" tone="muted">
              {line}
            </T>
          </View>
        ))}
      </View>

      <T variant="caption" tone="faint" style={styles.note}>
        {t('plan.returnAt', { time: formatClock(plan.peakEnd + (telemetry.slot ?? 0)), temp: own })} {t('plan.rulesNote')}
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 44 },
  titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
  own: { marginTop: spacing.xl, gap: spacing.xs },
  temp: { fontSize: typeScale.display, lineHeight: 54, letterSpacing: -1.5 },
  rows: { marginTop: spacing.xl, gap: spacing.lg },
  item: { gap: spacing.xxs },
  note: { marginTop: spacing.xl },
});
