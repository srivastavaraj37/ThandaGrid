import { Clock } from 'lucide-react-native';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { minutesToCool } from '@/lib/acFan';
import { formatClock } from '@/lib/format';
import { explainPuck } from '@/lib/puckExplain';
import { TEACH_MORE_HREF } from '@/lib/routes';
import { DEFAULT_CONFIG } from '@/lib/tg-logic';
import { timerRows, timersOf, type TimerRow } from '@/lib/timers';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

interface Props {
  visible: boolean;
  onClose: () => void;
  now: number;
  /** the puck answers now: only then is there a "why" and a "next" */
  live: boolean;
  /** everything the family should know at this moment, the most important first */
  notes: string[];
  updated?: string;
  holding: boolean;
  asking: boolean;
  onBackToPlan: () => void;
}

/** One tap under the dial: why the AC is where it is, what comes next, the timers Saathi set, and the small things worth knowing. */
export function NowSheet({ visible, onClose, now, live, notes, updated, holding, asking, onBackToPlan }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { telemetry, settings, cancelTimer } = useApp();
  const fahrenheit = settings.unit === 'fahrenheit';
  const deg = (celsius: number) => (fahrenheit ? `${Math.round(celsius * 1.8 + 32)} °F` : `${celsius} °C`);
  const lines = explainPuck(telemetry, now, deg);
  const cooling = live ? minutesToCool(telemetry) : undefined;
  const missing = live ? (telemetry.teach ?? []) : [];
  const count = telemetry.learnN;
  const lim = telemetry.lim ?? 0;
  const learned =
    lim === 1
      ? t('home.feelLimitCool')
      : lim === 2
        ? t('home.feelLimitWarm')
        : count === undefined
          ? t('home.feelTeaches')
          : count === 0
            ? t('home.feelNothingYet')
            : t('home.feelLearned', {
                temp: deg(DEFAULT_CONFIG.startSet + (telemetry.learnC ?? 0)),
                taps: count === 1 ? t('home.feelTapsOne') : t('home.feelTapsMany', { count }),
              });
  const clock = (ms: number) => formatClock(new Date(ms).getHours() * 60 + new Date(ms).getMinutes());
  const timerText = ({ on, off }: TimerRow) =>
    on !== undefined && off !== undefined
      ? t('home.timerBoth', { from: clock(on), to: clock(off) })
      : on !== undefined
        ? t('home.timerOn', { time: clock(on) })
        : t('home.timerOff', { time: clock(off as number) });
  const dayOf = (ms: number) => {
    const midnight = new Date(now).setHours(24, 0, 0, 0);
    return t(ms < midnight ? 'home.timerToday' : ms < midnight + 86_400_000 ? 'home.timerTomorrow' : 'home.timerDayAfter');
  };
  const go = (href: Parameters<typeof router.push>[0]) => {
    onClose();
    router.push(href);
  };
  const item = (title: string, line: string) => (
    <View style={styles.item}>
      <T variant="caption" tone="muted">
        {title}
      </T>
      <T variant="body">{line}</T>
    </View>
  );

  return (
    <BottomSheet visible={visible} onClose={onClose} title={t('home.details')} closeLabel={t('common.close')}>
      {notes.map((note) => (
        <T key={note} variant="body" tone="muted">
          {note}
        </T>
      ))}
      {timerRows(timersOf(telemetry, now)).map((row) => (
        <View key={row.on ?? row.off} style={styles.timer}>
          <Clock size={20} strokeWidth={1.75} color={colors.blueDeep} />
          <View style={styles.flex}>
            <T variant="body">{timerText(row)}</T>
            <T variant="caption" tone="muted">
              {dayOf((row.on ?? row.off) as number)}
            </T>
          </View>
          <Pressable
            onPress={() => cancelTimer([row.on, row.off].filter((x): x is number => x !== undefined))}
            accessibilityRole="button"
            accessibilityLabel={`${t('home.timerCancel')}, ${timerText(row)}`}
            hitSlop={10}
            style={styles.cancel}>
            <T variant="button" tone="blue">
              {t('home.timerCancel')}
            </T>
          </Pressable>
        </View>
      ))}
      {live ? item(t('home.now'), t(lines.why.key, lines.why.params)) : null}
      {live ? item(t('puckNow.next'), t(lines.next.key, lines.next.params)) : null}
      {cooling ? (
        <T variant="body" tone="muted">
          {t('puckNow.coolIn', { min: cooling.minutes, temp: deg(cooling.to) })}
        </T>
      ) : null}
      {item(t('home.feelTitle'), learned)}
      {item(t('home.fanTitle'), t('home.fanTip'))}
      {updated ? (
        <T variant="caption" tone="faint">
          {t('home.updated', { ago: updated })}
        </T>
      ) : null}
      <View style={styles.actions}>
        {holding ? (
          <Button label={t(asking ? 'puckNow.backToPlanAsked' : 'puckNow.backToPlan')} fullWidth disabled={asking} onPress={onBackToPlan} />
        ) : null}
        {missing.length > 0 ? (
          <>
            <T variant="caption" tone="peach">
              {t('puckNow.teachMissing', { temps: missing.join(', ') })}
            </T>
            <Button label={t('puckNow.teachButton')} variant="quiet" fullWidth onPress={() => go(TEACH_MORE_HREF)} />
          </>
        ) : null}
        <Button label={t('home.seeTodaysPlan')} variant="quiet" fullWidth onPress={() => go('/plan')} />
      </View>
    </BottomSheet>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    flex: { flex: 1 },
    item: { gap: 2 },
    timer: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 60,
      paddingHorizontal: spacing.md,
      borderRadius: radii.control,
      backgroundColor: colors.blueSoft,
    },
    cancel: { minHeight: 44, justifyContent: 'center' },
    actions: { gap: spacing.sm, marginTop: spacing.xs },
  });
