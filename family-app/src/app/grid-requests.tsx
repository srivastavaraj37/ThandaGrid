import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, typeScale, type Palette, useThemedStyles, useColors } from '@/theme';
import { useApp } from '@/state/AppProvider';
import { Screen } from '@/components/layout/Screen';
import { T } from '@/components/ui/T';

function formatHistoryDate(ts: number): string {
  return new Date(ts).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
}

function formatDuration(minutes?: number): string {
  const total = minutes ?? 60;
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const hourLabel = `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  return rest === 0 ? hourLabel : `${hourLabel} ${rest} min`;
}

export default function GridRequestsScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { gridEvents, totalCredits, activeGridHelp, settings } = useApp();
  const history = gridEvents.filter((event) => event.status === 'accepted');

  return (
    <Screen scroll tabBar={false}>
      <Pressable
        onPress={() => router.back()}
        accessibilityLabel="Go back"
        hitSlop={12}
        style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          Back
        </T>
      </Pressable>

      <View style={styles.titleBlock}>
        <T variant="title">Grid help</T>
        <T variant="body" tone="muted">
          Credits earned when you help ease peak demand.
        </T>
        {settings.mockMode ? (
          <T variant="caption" tone="peach">
            Demo puck: this history is sample data.
          </T>
        ) : null}
      </View>

      <View style={styles.totalBlock}>
        <T variant="display" style={styles.total} accessibilityLabel={`${totalCredits} credits earned`}>
          {totalCredits}
        </T>
        <T variant="body" tone="muted">
          credits earned
        </T>
      </View>

      {activeGridHelp ? (
        <View style={styles.activeBanner}>
          <T variant="body" style={styles.activeText}>
            Helping tonight until {activeGridHelp.untilLabel}
          </T>
          <T variant="caption" tone="muted">
            +{activeGridHelp.credits} credits when it finishes
          </T>
        </View>
      ) : null}

      <View style={styles.section}>
        <T variant="section" style={styles.sectionTitle}>
          History
        </T>
        {history.length === 0 ? (
          <View style={styles.emptyCard}>
            <T variant="body" tone="muted">
              No grid help sessions yet.
            </T>
          </View>
        ) : (
          <View style={styles.listCard}>
            {history.map((event, index) => (
              <View
                key={event.id}
                style={[styles.row, index > 0 && styles.rowDivider]}>
                <View style={styles.rowLeft}>
                  <T variant="body">{formatHistoryDate(event.createdAt)}</T>
                  <T variant="caption" tone="muted">
                    {formatDuration(event.durationMinutes)}
                  </T>
                </View>
                <T variant="section" tone="blue">
                  +{event.credits} credits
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
