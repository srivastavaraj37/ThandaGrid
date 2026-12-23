import { Pressable, StyleSheet, View } from 'react-native';
import { Clock } from 'lucide-react-native';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { formatClock } from '@/lib/format';
import type { Telemetry } from '@/lib/types';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

interface Props {
  telemetry: Telemetry;
  onCancel: () => void;
}

/** The family's timer (set in Saathi), as the puck reports it. Shown only while one is set. */
export function TimerRow({ telemetry, onCancel }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  if (!telemetry.timerAt) return null;
  const at = new Date(telemetry.timerAt);
  const time = formatClock(at.getHours() * 60 + at.getMinutes());

  return (
    <View style={styles.row}>
      <Clock size={20} strokeWidth={1.75} color={colors.blueDeep} />
      <T variant="body" style={styles.text}>
        {telemetry.timerOn ? t('home.timerOn', { time }) : t('home.timerOff', { time })}
      </T>
      <Pressable
        onPress={onCancel}
        accessibilityRole="button"
        style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
        <T variant="caption" tone="blue">
          {t('home.timerCancel')}
        </T>
      </Pressable>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 52,
      paddingHorizontal: spacing.md,
      borderRadius: radii.control,
      backgroundColor: colors.creamDeep,
    },
    text: { flex: 1 },
    cancel: {
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      backgroundColor: colors.creamLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: { opacity: 0.7 },
  });
