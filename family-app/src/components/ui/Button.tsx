import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, useColors, type Palette, useThemedStyles } from '@/theme';
import { T } from './T';
import { PressableScale } from './PressableScale';

type Variant = 'blue' | 'peach' | 'quiet';

interface Props {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: ReactNode;
  fullWidth?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}

const variantColors = (colors: Palette) => ({
  backgrounds: { blue: colors.blue, peach: colors.peach, quiet: colors.creamLight } as Record<Variant, string>,
  foregrounds: { blue: colors.onBlue, peach: colors.onPeach, quiet: colors.blueDeep } as Record<Variant, string>,
});

export function Button({
  label,
  onPress,
  variant = 'blue',
  icon,
  fullWidth,
  disabled = false,
  accessibilityHint,
}: Props) {
  const { backgrounds, foregrounds } = useThemedStyles(variantColors);
  const colors = useColors();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      style={[styles.touch, fullWidth && styles.fullWidth]}>
      <View
        style={[
          styles.body,
          { backgroundColor: backgrounds[variant] },
          variant === 'quiet' && { borderColor: colors.blueSoft, borderWidth: 1 },
          disabled && styles.disabled,
        ]}>
        {icon}
        <T variant="button" style={{ color: disabled ? colors.ink40 : foregrounds[variant] }}>
          {label}
        </T>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  touch: { minHeight: 56, justifyContent: 'center' },
  fullWidth: { width: '100%' },
  body: {
    minHeight: 56,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  disabled: { opacity: 0.55 },
});
