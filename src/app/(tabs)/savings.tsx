import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  CO2_PER_KWH,
  hoursAboveComfortLimit,
  MOCK_DAILY_STATS,
} from '@/data/mock';
import { spacing, typeScale } from '@/theme';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { SavingsChart } from '@/components/savings/SavingsChart';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';

type Range = 'week' | 'month';

export default function SavingsScreen() {
  const { settings, dailyStats } = useApp();
  const { t, language } = useTranslation();
  const [range, setRange] = useState<Range>('month');
  const [selected, setSelected] = useState<number | null>(null);

  const sourceStats = dailyStats.length > 0 ? dailyStats : MOCK_DAILY_STATS;
  const stats = range === 'week' ? sourceStats.slice(-7) : sourceStats;
  const total = range === 'week'
    ? stats.reduce((sum, day) => sum + day.rupeesSaved, 0)
    : sourceStats.reduce((sum, day) => sum + day.rupeesSaved, 0);
  const energy = Math.round(stats.reduce((sum, day) => sum + day.kWh, 0));
  const hours = Math.round(
    (hoursAboveComfortLimit(settings.comfortLimit) * stats.length) / sourceStats.length,
  );
  const co2 = Math.round(energy * CO2_PER_KWH);
  const locale = language === 'hindi' ? 'hi-IN' : 'en-IN';
  const labels = stats.map((day) => {
    const date = new Date(`${day.date}T12:00:00`);
    return range === 'week'
      ? date.toLocaleDateString(locale, { weekday: 'short' })
      : date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  });

  return (
    <Screen scroll>
      <View>
        <View style={styles.totalRow}>
          <T
            variant="display"
            style={styles.total}
            accessibilityLabel={t('savings.totalA11y', {
              value: total,
              period: range === 'week' ? t('savings.week') : t('savings.month'),
            })}>
            ₹{total}
          </T>
          <T variant="caption" tone="muted" style={styles.estimate}>
            {t('savings.estimate')}
          </T>
        </View>
        <T variant="body" tone="muted">
          {range === 'week' ? t('savings.savedThisWeek') : t('savings.savedThisMonth')}
        </T>
      </View>

      <SegmentedControl
        options={[
          { value: 'week', label: t('savings.week') },
          { value: 'month', label: t('savings.month') },
        ]}
        value={range}
        onChange={(next) => {
          setRange(next);
          setSelected(null);
        }}
        accessibilityLabel={t('savings.periodLabel')}
      />

      <View style={styles.selection}>
        {selected !== null ? (
          <T variant="caption" tone="blue">
            {t('savings.dayValue', { value: stats[selected].rupeesSaved, day: labels[selected] })}
          </T>
        ) : null}
      </View>
      <SavingsChart
        values={stats.map((day) => day.rupeesSaved)}
        labels={labels}
        selected={selected}
        onSelect={setSelected}
        accessibilityLabelFor={(index) =>
          t('savings.pointA11y', { day: labels[index], value: stats[index].rupeesSaved })
        }
      />

      <View style={styles.stats}>
        <View style={styles.stat}>
          <T variant="section">{energy} kWh</T>
          <T variant="caption" tone="muted">
            {t('savings.energySaved')}
          </T>
        </View>
        <View style={styles.stat}>
          <T variant="section">{hours} hours</T>
          <T variant="caption" tone="muted">
            {t('savings.hoursAbove')}
          </T>
        </View>
        <View style={styles.stat}>
          <T variant="section">{co2} kg</T>
          <T variant="caption" tone="muted">
            {t('savings.co2Avoided')}
          </T>
        </View>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  totalRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  total: {
    fontSize: typeScale.display,
    lineHeight: 54,
    letterSpacing: -1.5,
  },
  estimate: { marginBottom: 8 },
  selection: { height: 20, justifyContent: 'flex-end', marginTop: spacing.lg },
  stats: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xl,
  },
  stat: { flex: 1, gap: spacing.xxs },
});
