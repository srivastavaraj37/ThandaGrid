import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Clock, Info, Leaf, Zap } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { LOCALES } from '@/i18n/translate';
import { type AcHour, OWN_NIGHTS, ownSavings, PRICE } from '@/lib/ownSavings';
import { puckOf, roomOf } from '@/lib/rooms';
import { useNow } from '@/lib/useNow';
import { CO2_KG_PER_KWH, demoSavings } from '@/lib/savingsModel';
import { fetchHours, keptHours } from '@/services/savings';
import { useApp } from '@/state/AppProvider';
import { Screen } from '@/components/layout/Screen';
import { SavingsChart } from '@/components/savings/SavingsChart';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { ListGroup, ListRow } from '@/components/ui/List';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';

type Range = 'day' | 'week' | 'summer';

export default function SavingsScreen() {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useTranslation();
  const { device, settings } = useApp();
  const demo = settings.mockMode;
  const puck = puckOf(device);
  const room = roomOf(device);
  const key = `${puck}|${room}`;
  const [loaded, setLoaded] = useState<{ key: string; hours: AcHour[] | null; } | null>(null);
  const [range, setRange] = useState<Range>('day');
  const [selected, setSelected] = useState<number | null>(null);
  const [howOpen, setHowOpen] = useState(false);
  const locale = LOCALES[language];

  // read again each time the page is opened
  useFocusEffect(
    useCallback(() => {
      if (demo) return;
      let here = true;
      void fetchHours(puck, room).then((hours) => here && setLoaded({ key, hours }));
      return () => {
        here = false;
      };
    }, [demo, puck, room, key]),
  );
  const answer = loaded?.key === key ? loaded : null;
  const hours = answer?.hours ?? keptHours(puck, room);
  const now = useNow(5 * 60_000);
  const own = useMemo(() => (demo ? demoSavings() : ownSavings(hours ?? [], now, device.ac)), [demo, hours, now, device.ac]);

  const shown = own[range];
  const values = shown.points.map((p) => Math.round(p.rs * 10) / 10);
  const labels = shown.points.map((p) => {
    const d = new Date(p.at);
    if (range === 'day') return d.toLocaleTimeString(locale, { hour: 'numeric', hour12: true }).toUpperCase();
    return d.toLocaleDateString(locale, range === 'week' ? { weekday: 'short' } : { month: 'short' });
  });
  // nothing was read, and nothing is known from before: then no number is shown as if it were one
  const missing = !demo && hours === null && range !== 'summer';
  const total = Math.round(shown.rs) || 0;
  const line = missing
    ? answer ? t('savings.notReached') : ' '
    : range === 'summer'
      ? t(own.nights >= OWN_NIGHTS ? 'savings.ownSummer' : 'savings.typicalSummer')
      : shown.hours === 0
        ? t('savings.notYet')
        : t(range === 'day' ? 'savings.ownDay' : 'savings.ownWeek');
  const periodName = t(range === 'day' ? 'savings.today' : range === 'week' ? 'savings.week' : 'savings.summer');
  // one decimal below 10; a tiny minus must not read "-0.0"
  const figure = (n: number) => (Math.abs(n) < 0.05 ? '0.0' : Math.abs(n) < 10 ? n.toFixed(1) : String(Math.round(n)));

  return (
    <Screen scroll>
      <View style={styles.page}>
        <View style={styles.head}>
          <T variant="title">{t('tabs.savings')}</T>
          <View style={styles.badge}>
            <T variant="caption" tone="muted" style={styles.badgeText}>
              {t(demo ? 'savings.simulated' : 'savings.dayBadge').toUpperCase()}
            </T>
          </View>
        </View>

        <SegmentedControl
          options={[
            { value: 'day', label: t('savings.today') },
            { value: 'week', label: t('savings.week') },
            { value: 'summer', label: t('savings.summer') },
          ]}
          value={range}
          onChange={(next) => {
            setRange(next);
            setSelected(null);
          }}
          accessibilityLabel={t('savings.periodLabel')}
        />

        <View style={styles.card}>
          <T
            variant="display"
            style={styles.total}
            accessibilityLabel={t('savings.totalA11y', {
              value: total,
              period: periodName,
            })}>
            ₹{missing ? '–' : total}
          </T>
          {/* a tapped day takes the place of this line, so nothing moves */}
          <T variant="caption" tone={selected === null ? 'muted' : 'blue'} style={styles.line} accessibilityLiveRegion="polite">
            {selected === null ? line : t('savings.dayValue', { value: values[selected], day: labels[selected] })}
          </T>
          <SavingsChart
            values={values.map((v) => Math.max(0, v))}
            labels={range === 'day' ? labels.map((l, i) => (i % 2 ? '' : l)) : labels}
            selected={selected}
            onSelect={setSelected}
            accessibilityLabelFor={(index) => t('savings.pointA11y', { day: labels[index], value: values[index] })}
          />
        </View>

        <ListGroup>
          <ListRow Icon={Zap} title={t('savings.energySaved')} value={missing ? '–' : `${figure(shown.units)} kWh`} />
          <ListRow Icon={Leaf} title={t('savings.co2Avoided')} value={missing ? '–' : `${figure(shown.units * CO2_KG_PER_KWH)} kg`} />
          <ListRow Icon={Clock} title={t('savings.acHours')} value={missing ? '–' : t('savings.hoursValue', { value: Math.round(shown.hours) })} />
        </ListGroup>

        <ListGroup>
          <ListRow Icon={Info} title={t('savings.how')} note={t(demo ? 'savings.short' : 'savings.ownShort')} onPress={() => setHowOpen(true)} />
        </ListGroup>
      </View>

      <BottomSheet visible={howOpen} onClose={() => setHowOpen(false)} title={t('savings.how')} closeLabel={t('common.close')}>
        <T variant="body" tone="muted">
          {t(demo ? 'savings.modelNote' : 'savings.ownNote')}
        </T>
        {demo ? null : (
          <T variant="body" tone="muted">
            {t('savings.ownUnits', { price: PRICE })}
          </T>
        )}
        <T variant="body" tone="muted">
          {t('savings.co2Source')}
        </T>
      </BottomSheet>
    </Screen>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  page: { gap: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  card: { backgroundColor: colors.creamLight, borderRadius: radii.section - 4, paddingVertical: spacing.lg, paddingHorizontal: spacing.sm },
  total: { fontSize: 56, lineHeight: 64, letterSpacing: -2, paddingHorizontal: spacing.sm },
  line: { minHeight: 40, paddingHorizontal: spacing.sm },
  badge: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.ink40,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
  },
  badgeText: { fontSize: 11, lineHeight: 15, letterSpacing: 0.8 },
});
