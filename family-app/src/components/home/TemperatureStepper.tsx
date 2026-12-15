import { Minus, Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';

interface Props {
  value: number;
  unit: 'celsius' | 'fahrenheit';
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}

export function TemperatureStepper({ value, unit, min = 18, max = 30, onChange }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const step = (delta: number) => {
    haptic.tap();
    onChange(Math.min(max, Math.max(min, value + delta)));
  };

  return (
    <View style={styles.row}>
      <View style={styles.title}>
        <T variant="section" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {t('home.temperature')}
        </T>
        <T variant="caption" tone="muted">
          {t('home.whatAcAimsFor')}
        </T>
      </View>
      <View style={styles.controls}>
        <Pressable
          onPress={() => step(-1)}
          accessibilityLabel={t('home.lowerTemp')}
          accessibilityHint={t('home.setToDegrees', { value: value - 1 })}
          disabled={value <= min}
          style={[styles.circle, value <= min && styles.disabled]}>
          <Minus size={20} strokeWidth={1.75} color={colors.ink} />
        </Pressable>
        <T variant="title" style={styles.value} allowFontScaling={false}>
          {value}°
          {unit === 'fahrenheit' ? 'F' : 'C'}
        </T>
        <Pressable
          onPress={() => step(1)}
          accessibilityLabel={t('home.raiseTemp')}
          accessibilityHint={t('home.setToDegrees', { value: value + 1 })}
          disabled={value >= max}
          style={[styles.circle, value >= max && styles.disabled]}>
          <Plus size={20} strokeWidth={1.75} color={colors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 64,
    gap: spacing.sm,
  },
  title: { flex: 1, flexShrink: 1 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 0 },
  circle: {
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.ink20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.35 },
  value: { minWidth: 72, textAlign: 'center' },
});
