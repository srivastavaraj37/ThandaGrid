import { Check } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { BottomSheet } from './BottomSheet';
import { T } from './T';

interface Props<V extends string> {
  visible: boolean;
  title: string;
  options: readonly { value: V; label: string; note?: string }[];
  value: V;
  onChoose: (value: V) => void;
  onClose: () => void;
}

/** One setting, its choices as large rows. Choosing one closes the sheet. */
export function ChoiceSheet<V extends string>({ visible, title, options, value, onChoose, onClose }: Props<V>) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  return (
    <BottomSheet visible={visible} title={title} onClose={onClose} closeLabel={t('common.close')}>
      <View style={styles.list}>
        {options.map((option) => {
          const on = option.value === value;
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                haptic.tap();
                onChoose(option.value);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={option.label}
              style={[styles.row, on && styles.rowOn]}>
              <View style={styles.text}>
                <T variant="body">{option.label}</T>
                {option.note ? (
                  <T variant="caption" tone="muted">
                    {option.note}
                  </T>
                ) : null}
              </View>
              {on ? <Check size={20} strokeWidth={2} color={colors.blueDeep} /> : null}
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    list: { gap: spacing.xs },
    row: {
      minHeight: 60,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.control,
      backgroundColor: colors.ink08,
    },
    rowOn: { backgroundColor: colors.blueSoft },
    text: { flex: 1, gap: 2 },
  });
