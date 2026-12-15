import { Thermometer } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';
import { PressableScale } from '@/components/ui/PressableScale';

interface Props {
  active: boolean;
  remainingLabel: string;
  onPress: () => void;
  /** Ends the boost early. Omitted with a real puck: the comfort rules keep the family's choice for 2 hours. */
  onStop?: () => void;
}

export function ComfortButton({ active, remainingLabel, onPress, onStop }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();

  return (
    <View>
      <PressableScale
        onPress={() => {
          haptic.confirm();
          onPress();
        }}
        accessibilityLabel={t('home.iFeelHot')}
        accessibilityHint={t('home.iFeelHotHint')}
        style={styles.pressable}>
        <View style={styles.button}>
          <Thermometer size={20} strokeWidth={1.75} color={colors.onPeach} />
          <T variant="button" style={{ color: colors.onPeach }}>
            {t('home.iFeelHot')}
          </T>
        </View>
      </PressableScale>
      {active ? (
        <View style={styles.footnote}>
          <T variant="caption" tone="muted">
            {remainingLabel}
          </T>
          {onStop ? (
            <Pressable onPress={onStop} accessibilityLabel={t('home.stopBoost')} hitSlop={12}>
              <T variant="caption" tone="blue">
                {t('common.stop')}
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  pressable: { minHeight: 56, justifyContent: 'center' },
  button: {
    minHeight: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.peach,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  footnote: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
});
