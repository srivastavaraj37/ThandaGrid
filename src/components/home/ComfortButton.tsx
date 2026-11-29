import { Thermometer } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '@/theme';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';
import { PressableScale } from '@/components/ui/PressableScale';

interface Props {
  active: boolean;
  remainingLabel: string;
  onPress: () => void;
  onStop: () => void;
}

export function ComfortButton({ active, remainingLabel, onPress, onStop }: Props) {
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
          <Thermometer size={20} strokeWidth={1.75} color={colors.ink} />
          <T variant="button" style={{ color: colors.ink }}>
            {t('home.iFeelHot')}
          </T>
        </View>
      </PressableScale>
      {active ? (
        <View style={styles.footnote}>
          <T variant="caption" tone="muted">
            {remainingLabel}
          </T>
          <Pressable onPress={onStop} accessibilityLabel={t('home.stopBoost')} hitSlop={12}>
            <T variant="caption" tone="blue">
              {t('common.stop')}
            </T>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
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
