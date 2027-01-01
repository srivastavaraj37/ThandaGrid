import { StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';
import { formatClock, toDisplayTemp } from '@/lib/format';
import { DEFAULT_CONFIG, peakSetFor, raised } from '@/lib/tg-logic';
import { helpSet, planBlocks } from '@/lib/dayPlan';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { DayStrip } from '@/components/plan/DayStrip';
import { BackButton } from '@/components/ui/BackButton';
import { ListGroup, ListRow } from '@/components/ui/List';
import { T } from '@/components/ui/T';

/**
 * Today's plan, as the puck runs it around the family's own temperature. Shown, not edited: the puck learns the
 * temperature from their choices, and the peak hours are the same in every home so the DISCOM can plan.
 */
export default function PlanScreen() {
  const styles = useThemedStyles(makeStyles);
  const { settings, plan, telemetry } = useApp();
  const { t } = useTranslation();
  const deg = (c: number) => (settings.unit === 'fahrenheit' ? `${toDisplayTemp(c, 'fahrenheit')} °F` : `${c} °C`);
  const c = DEFAULT_CONFIG;
  const wish = telemetry.wish ?? c.startSet;
  const own = deg(wish);
  const hour = (minute: number) => String(((Math.floor(minute / 60) + 11) % 12) + 1);
  const peak = peakSetFor(wish);
  const day = telemetry.test ? undefined : telemetry.day;
  const top = Math.max(wish, telemetry.care ? 26 : 27);
  const help: [string, string] = [t('plan.helpTitle'), t('plan.helpLine', { temp: deg(helpSet(wish, day, telemetry.care)), time: formatClock(c.eventStart) })];
  const fast: [string, string] = [t('plan.fastTitle'), t('plan.fastLine', { from: deg(16), to: deg(c.fastMax), temp: own })];
  const guard: [string, string] = [t('plan.guardTitle'), t('plan.guardLine')];
  // firmware 1.7.0+: the puck sends its own plan and it is shown as it is; an older puck follows the fixed rules
  const blocks = day ? planBlocks(day) : [];
  const rows: [string, string][] = day ? [
    [t('plan.limitTitle'), t(telemetry.care ? 'plan.limitCare' : 'plan.limitLine', { temp: deg(top) })],
    help, fast, guard,
  ] : [
    [t('plan.peakTitle', { start: hour(plan.peakStart), end: hour(plan.peakEnd) }), t(peak === wish ? 'plan.peakSame' : 'plan.peakLine', { temp: deg(peak) })],
    help,
    [t('plan.lateTitle', { start: hour(c.lateStart), end: hour(c.lateEnd) }), t('plan.lateLine', { temp: deg(raised(wish, c.lateRaise, c.wishMax)) })],
    fast,
    [t('plan.humidTitle'), t('plan.humidLine')],
    guard,
  ];
  // the AC's own fan: shown only when the puck can change it
  if (telemetry.fanCtl === 2 || telemetry.fanReady || telemetry.fanLow?.length || telemetry.fanHigh?.length) rows.push([t('plan.fanTitle'), t('plan.fanLine')]);

  return (
    <Screen scroll tabBar={false}>
      <BackButton />
      <View style={styles.page}>
        <T variant="title">{t('plan.title')}</T>

        <View style={styles.card}>
          <T variant="caption" tone="muted">
            {t('plan.yourTemp')}
          </T>
          <T variant="display" style={styles.temp}>
            {own}
          </T>
          <T variant="caption" tone="muted">
            {t(telemetry.learnN || telemetry.profN ? 'plan.yourTempLearned' : 'plan.yourTempStart')}
          </T>
          <View style={styles.strip}>
            <DayStrip plan={plan} blocks={day ? blocks.map((b) => ({ start: b.start, end: b.end, warm: b.setC > wish })) : undefined} />
          </View>
        </View>

        {day ? (
          <ListGroup title={t('plan.through')}>
            {blocks.map((b) => (
              <ListRow
                key={b.start}
                title={t('plan.blockTitle', { start: formatClock(b.start), end: formatClock(b.end) })}
                value={deg(b.setC)}
                valueTone={b.setC > wish ? 'muted' : 'blue'}
              />
            ))}
          </ListGroup>
        ) : null}

        <ListGroup
          title={t('plan.good')}
          note={day ? t('plan.dayNote') : `${t('plan.returnAt', { time: formatClock(plan.peakEnd + (telemetry.slot ?? 0)), temp: own })} ${t('plan.rulesNote')}`}>
          {rows.map(([title, line]) => (
            <ListRow key={title} title={title} note={line} />
          ))}
        </ListGroup>
      </View>
    </Screen>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    page: { gap: spacing.lg, marginTop: spacing.lg },
    card: { backgroundColor: colors.creamLight, borderRadius: radii.section - 4, padding: spacing.lg },
    temp: { fontSize: 56, lineHeight: 66, letterSpacing: -2 },
    strip: { marginTop: spacing.lg },
  });
