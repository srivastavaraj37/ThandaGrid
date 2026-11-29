import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '@/theme';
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

const backgrounds: Record<Variant, string> = {
  blue: colors.blue,
  peach: colors.peach,
  quiet: colors.creamLight,
};

const foregrounds: Record<Variant, string> = {
  blue: colors.creamLight,
  peach: colors.ink,
  quiet: colors.blueDeep,
};

export function Button({
  label,
  onPress,
  variant = 'blue',
  icon,
  fullWidth,
  disabled = false,
  accessibilityHint,
}: Props) {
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
