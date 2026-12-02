import { PixelRatio, StyleSheet, View } from 'react-native';
import { spacing, typography, type Palette, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';

interface Props {
  tempC: number;
  displayTemp: number;
  unit: 'celsius' | 'fahrenheit';
  humidity: number;
  status: string;
  updatedLabel?: string;
}

export function TemperatureHero({
  tempC,
  displayTemp,
  unit,
  humidity,
  status,
  updatedLabel,
}: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  // Long text sizes still grow, but the numeral is capped so the layout stays calm.
  const fontScale = Math.min(PixelRatio.getFontScale(), 1.25);
  const unitWord = unit === 'fahrenheit' ? t('home.fahrenheitWord') : t('home.celsiusWord');
  const label = t('home.tempA11y', {
    temp: Math.round(tempC),
    unit: unitWord,
    humidity,
    status,
  });

  return (
    <View style={styles.root} accessible accessibilityLabel={label}>
      <View style={styles.numberRow}>
        <T
          variant="display"
          allowFontScaling={false}
          style={[styles.number, { fontSize: typography.display.fontSize * fontScale, lineHeight: typography.display.lineHeight * fontScale }]}>
          {displayTemp}
        </T>
        <T variant="section" tone="muted" style={styles.unit}>
          °{unit === 'fahrenheit' ? 'F' : 'C'}
        </T>
      </View>
      <T variant="caption" tone="muted" style={styles.humidity}>
        {t('home.humidity', { value: humidity })}
      </T>
      <T variant="body" tone="muted" style={styles.status}>
        {status}
      </T>
      {updatedLabel ? (
        <T variant="caption" tone="faint" style={styles.updated}>
          {t('home.updated', { ago: updatedLabel })}
        </T>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg },
  numberRow: { flexDirection: 'row', alignItems: 'flex-start' },
  number: { color: colors.ink },
  unit: { marginTop: spacing.md, marginLeft: spacing.xxs },
  humidity: { marginTop: spacing.xxs },
  status: { marginTop: spacing.lg, textAlign: 'center', maxWidth: 320 },
  updated: { marginTop: spacing.sm },
});
