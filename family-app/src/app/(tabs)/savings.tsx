import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, typeScale, type Palette, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { LOCALES } from '@/i18n/translate';
import { CO2_KG_PER_KWH, savingsEstimate } from '@/lib/savingsModel';
import { Screen } from '@/components/layout/Screen';
import { SavingsChart } from '@/components/savings/SavingsChart';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';

type Range = 'season' | 'week';

export default function SavingsScreen() {
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useTranslation();
  const est = useMemo(() => savingsEstimate(), []);
  const [range, setRange] = useState<Range>('season');
  const [selected, setSelected] = useState<number | null>(null);
  const locale = LOCALES[language];

  const monthName = (i: number) =>
    new Date(2026, 3 + i, 15).toLocaleDateString(locale, { month: 'short' });

  // Season: one point per month. One week: real Delhi weather, each day's saving from the model.
  const week = est.week.map((d) => new Date(`${d.date}T12:00:00`));
  const values = range === 'season' ? est.monthlyRs : est.week.map((d) => d.rs);
  const labels =
    range === 'season'
      ? est.months.map((_, i) => monthName(i))
      : week.map((d) => d.toLocaleDateString(locale, { weekday: 'short' }));
  const total = range === 'season' ? est.seasonRs : est.weekRs;
  const energy = range === 'season' ? est.seasonKwhSaved : est.weekKwhSaved;
  const hours = range === 'season' ? est.hotHours : est.weekHotHours;

  return (
    <Screen scroll>
      <View>
        <View style={styles.totalRow}>
          <T
            variant="display"
            style={styles.total}
            accessibilityLabel={t('savings.totalA11y', {
              value: total,
              period: range === 'season' ? t('savings.season') : t('savings.oneWeek'),
            })}>
            ₹{total}
          </T>
          <View style={styles.badge}>
            <T variant="caption" tone="muted" style={styles.badgeText}>
              {t('savings.simulated').toUpperCase()}
            </T>
          </View>
        </View>
        <T variant="body" tone="muted">
          {range === 'season'
            ? t('savings.savedThisSeason')
            : t('savings.savedOneWeek')}
        </T>
      </View>

      <View style={styles.range}>
        <SegmentedControl
          options={[
            { value: 'season', label: t('savings.season') },
            { value: 'week', label: t('savings.oneWeek') },
          ]}
          value={range}
          onChange={(next) => {
            setRange(next);
            setSelected(null);
          }}
          accessibilityLabel={t('savings.periodLabel')}
        />
      </View>

      <View style={styles.selection}>
        {selected !== null ? (
          <T variant="caption" tone="blue">
            {t('savings.dayValue', { value: values[selected], day: labels[selected] })}
            {range === 'week'
              ? ` · ${t('savings.dayTemps', { max: Math.round(est.week[selected].max), min: Math.round(est.week[selected].min) })}`
              : ''}
          </T>
        ) : null}
      </View>

      <SavingsChart
        values={values}
        labels={labels}
        notes={range === 'week' ? est.week.map((d) => `${Math.round(d.max)}°`) : undefined}
        selected={selected}
        onSelect={setSelected}
        accessibilityLabelFor={(index) => t('savings.pointA11y', { day: labels[index], value: values[index] })}
      />

      <View style={styles.stats}>
        <View style={styles.stat}>
          <T variant="section">{energy < 10 ? energy.toFixed(1) : Math.round(energy)} kWh</T>
          <T variant="caption" tone="muted">
            {t('savings.energySaved')}
          </T>
        </View>
        <View style={styles.stat}>
          <T variant="section">{t('savings.hoursValue', { value: Math.round(hours) })}</T>
          <T variant="caption" tone="muted">
            {t('savings.hoursAbove')}
          </T>
        </View>
        <View style={styles.stat}>
          <T variant="section">{Math.round(energy * CO2_KG_PER_KWH)} kg</T>
          <T variant="caption" tone="muted">
            {t('savings.co2Avoided')}
          </T>
        </View>
      </View>

      <T variant="caption" tone="faint" style={styles.note}>
        {range === 'week' ? `${t('savings.weekNote')} ` : ''}
        {t('savings.modelNote')} {t('savings.co2Source')}
      </T>
    </Screen>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  totalRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  total: {
    fontSize: typeScale.display,
    lineHeight: 54,
    letterSpacing: -1.5,
  },
  badge: {
    marginBottom: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.ink40,
    borderRadius: radii.chip,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  badgeText: { letterSpacing: 0.8 },
  range: { marginTop: spacing.md },
  selection: { height: 20, justifyContent: 'flex-end', marginTop: spacing.lg },
  stats: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  stat: { flex: 1, gap: spacing.xxs },
  note: { marginTop: spacing.xl },
});
