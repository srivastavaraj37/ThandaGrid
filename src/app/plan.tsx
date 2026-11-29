import { useState } from 'react';
import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, spacing, typeScale } from '@/theme';
import { formatClock, toDisplayTemp } from '@/lib/format';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { DayStrip } from '@/components/plan/DayStrip';
import { Slider } from '@/components/ui/Slider';
import { TimePickerSheet } from '@/components/ui/TimePickerSheet';
import { T } from '@/components/ui/T';

export default function PlanScreen() {
  const { settings, updateSettings, plan, updatePlan } = useApp();
  const { t } = useTranslation();
  const [sheet, setSheet] = useState<'precool' | 'peak' | null>(null);
  const limit = settings.comfortLimit;
  const unitLabel = settings.unit === 'fahrenheit' ? '°F' : '°C';
  const displayLimit = settings.unit === 'fahrenheit' ? toDisplayTemp(limit, 'fahrenheit') : limit;
  const displayMin = settings.unit === 'fahrenheit' ? toDisplayTemp(26, 'fahrenheit') : 26;
  const displayMax = settings.unit === 'fahrenheit' ? toDisplayTemp(30, 'fahrenheit') : 30;

  return (
    <Screen scroll tabBar={false}>
      <Pressable
        onPress={() => router.back()}
        accessibilityLabel={t('common.back')}
        hitSlop={12}
        style={styles.back}>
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

      <DayStrip
        plan={plan}
        onPrecoolPress={() => setSheet('precool')}
        onPeakPress={() => setSheet('peak')}
      />
      <T variant="caption" tone="faint" style={styles.hint}>
        {t('plan.hint')}
      </T>

      <View style={styles.section}>
        <T variant="section">{t('plan.comfortLimit')}</T>
        <T variant="display" style={styles.limit}>
          {String(displayLimit)} {unitLabel}
        </T>
        <Slider
          value={limit}
          min={26}
          max={30}
          step={0.5}
          onChange={(value) => updateSettings({ comfortLimit: value })}
          accessibilityLabel={t('plan.comfortLimit')}
        />
        <View style={styles.scale}>
          <T variant="caption" tone="faint">
            {displayMin} {unitLabel}
          </T>
          <T variant="caption" tone="faint">
            {displayMax} {unitLabel}
          </T>
        </View>
      </View>

      <T variant="body" tone="muted" style={styles.summary}>
        {t('plan.summary', {
          precool: formatClock(plan.precoolAt),
          peakStart: formatClock(plan.peakStart, true),
          peakEnd: formatClock(plan.peakEnd),
          limit: Math.round(displayLimit),
          unit: unitLabel,
        })}
      </T>

      <TimePickerSheet
        visible={sheet !== null}
        title={sheet === 'peak' ? t('plan.peakHours') : t('plan.precoolTime')}
        start={sheet === 'peak' ? plan.peakStart : plan.precoolAt}
        end={sheet === 'peak' ? plan.peakEnd : undefined}
        onClose={() => setSheet(null)}
        onSave={(start, end) => {
          if (sheet === 'peak' && end !== undefined) {
            updatePlan({ peakStart: start, peakEnd: end });
          } else {
            updatePlan({ precoolAt: start });
          }
          setSheet(null);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 44,
  },
  titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
  hint: { marginTop: spacing.sm },
  section: { marginTop: spacing.xxxl, gap: spacing.xs },
  limit: {
    fontSize: typeScale.display,
    lineHeight: 54,
    letterSpacing: -1.5,
    marginVertical: spacing.sm,
  },
  scale: { flexDirection: 'row', justifyContent: 'space-between' },
  summary: { marginTop: spacing.xxxl },
});
