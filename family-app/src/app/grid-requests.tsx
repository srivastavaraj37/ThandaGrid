import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, typeScale, type Palette, useThemedStyles, useColors } from '@/theme';
import { useTranslation } from '@/i18n';
import { LOCALES } from '@/i18n/translate';
import { useApp } from '@/state/AppProvider';
import { Screen } from '@/components/layout/Screen';
import { T } from '@/components/ui/T';

function formatHistoryDate(ts: number, locale: string): string {
  return new Date(ts).toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
  });
}

export default function GridRequestsScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t, language } = useTranslation();
  const { gridEvents, totalCredits, activeGridHelp, settings } = useApp();
  const history = gridEvents.filter((event) => event.status === 'accepted');
  const duration = (minutes = 60) => {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h === 0) return t('gridAsk.minutes', { m });
    return m === 0 ? t('gridAsk.hours', { h }) : t('gridAsk.hoursMinutes', { h, m });
  };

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
        <T variant="title">{t('placeholders.gridRequestsTitle')}</T>
        <T variant="body" tone="muted">
          {t('gridAsk.intro')}
        </T>
        {settings.mockMode ? (
          <T variant="caption" tone="peach">
            {t('gridAsk.sample')}
          </T>
        ) : null}
      </View>

      <View style={styles.totalBlock}>
        <T variant="display" style={styles.total} accessibilityLabel={t('gridAsk.creditsA11y', { n: totalCredits })}>
          {totalCredits}
        </T>
        <T variant="body" tone="muted">
          {t('gridAsk.creditsEarned')}
        </T>
      </View>

      {activeGridHelp ? (
        <View style={styles.activeBanner}>
          <T variant="body" style={styles.activeText}>
            {t('gridAsk.helping', { until: activeGridHelp.untilLabel })}
          </T>
          <T variant="caption" tone="muted">
            {t('gridAsk.whenDone', { n: activeGridHelp.credits })}
          </T>
        </View>
      ) : null}

      <View style={styles.section}>
        <T variant="section" style={styles.sectionTitle}>
          {t('gridAsk.history')}
        </T>
        {history.length === 0 ? (
          <View style={styles.emptyCard}>
            <T variant="body" tone="muted">
              {t('gridAsk.none')}
            </T>
          </View>
        ) : (
          <View style={styles.listCard}>
            {history.map((event, index) => (
              <View
                key={event.id}
                style={[styles.row, index > 0 && styles.rowDivider]}>
                <View style={styles.rowLeft}>
                  <T variant="body">{formatHistoryDate(event.createdAt, LOCALES[language])}</T>
                  <T variant="caption" tone="muted">
                    {duration(event.durationMinutes)}
                  </T>
                </View>
                <T variant="section" tone="blue">
                  {t('gridAsk.credits', { n: event.credits })}
                </T>
              </View>
            ))}
          </View>
        )}
      </View>
    </Screen>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 44,
  },
  titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
  totalBlock: { marginTop: spacing.xl, gap: spacing.xxs },
  total: {
    fontSize: typeScale.display,
    lineHeight: 54,
    letterSpacing: -1.5,
  },
  activeBanner: {
    marginTop: spacing.lg,
    backgroundColor: colors.peachSoft,
    borderRadius: radii.control,
    padding: spacing.md,
    gap: spacing.xxs,
  },
  activeText: { color: colors.ink },
  section: { marginTop: spacing.xl, gap: spacing.sm },
  sectionTitle: { color: colors.ink },
  emptyCard: {
    backgroundColor: colors.creamLight,
    borderRadius: radii.section,
    padding: spacing.lg,
  },
  listCard: {
    backgroundColor: colors.creamLight,
    borderRadius: radii.section,
    paddingHorizontal: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.md,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.ink08,
  },
  rowLeft: {
    gap: spacing.xxs,
  },
});
