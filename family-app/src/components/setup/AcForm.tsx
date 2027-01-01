import { Pressable, StyleSheet, View } from 'react-native';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { AC_AGES, AC_BRANDS, LOCAL_BRAND, type AcInfo } from '@/lib/ownSavings';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';

/** What AC is in this room: brand, type and age. One tap each, a second tap takes it back; every part may stay empty. */
export function AcForm({ value, onChange }: { value: AcInfo; onChange: (next: AcInfo) => void }) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const pick = <K extends keyof AcInfo>(key: K, v: AcInfo[K]) => {
    haptic.tap();
    onChange({ ...value, [key]: value[key] === v ? undefined : v });
  };
  const group = <K extends keyof AcInfo>(key: K, title: string, options: { v: AcInfo[K]; label: string }[]) => (
    <View style={styles.group}>
      <T variant="caption" tone="muted">
        {title}
      </T>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((o) => {
          const on = value[key] === o.v;
          return (
            <Pressable
              key={String(o.v)}
              onPress={() => pick(key, o.v)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.label}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}>
              <T variant="body" tone={on ? 'blue' : 'ink'}>
                {o.label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  return (
    <View style={styles.form}>
      {group('brand', t('ac.brand'), [...AC_BRANDS.map((b) => ({ v: b as string, label: b as string })), { v: LOCAL_BRAND, label: t('ac.local') }])}
      {group('age', t('ac.age'), AC_AGES.map((a) => ({ v: a as number, label: t(`ac.age${a}`) })))}
      {group('kind', t('ac.kind'), [
        { v: 'inverter', label: t('ac.inverter') },
        { v: 'fixed', label: t('ac.fixed') },
      ])}
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    form: { gap: spacing.lg },
    group: { gap: spacing.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.creamLight, borderWidth: 1.5, borderColor: colors.creamDeep },
    chipOn: { backgroundColor: colors.blueSoft, borderColor: colors.blue },
    pressed: { opacity: 0.6 },
  });
