import { useState } from 'react';
import type { ComponentProps } from 'react';
import { StyleSheet, TextInput, View, type StyleProp, type ViewStyle } from 'react-native';
import { radii, spacing, typography, type Palette, useThemedStyles, useColors } from '@/theme';
import { useRevealFocusedField } from '@/components/layout/KeyboardAwareScrollView';
import { T } from './T';

type InputProps = ComponentProps<typeof TextInput>;

interface Props extends Omit<InputProps, 'style'> {
  label: string;
  hint?: string;
  error?: string | null;
  containerStyle?: StyleProp<ViewStyle>;
}

/** A single large field with a quiet label, so one question is asked at a time. */
export function TextField({
  label,
  hint,
  error,
  containerStyle,
  onFocus,
  onBlur,
  ...inputProps
}: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [focused, setFocused] = useState(false);
  const revealFocusedField = useRevealFocusedField();

  return (
    <View style={containerStyle}>
      <T variant="caption" tone="muted" style={styles.label}>
        {label}
      </T>
      <TextInput
        {...inputProps}
        accessibilityLabel={label}
        autoCapitalize={inputProps.autoCapitalize ?? 'none'}
        autoCorrect={inputProps.autoCorrect ?? false}
        placeholderTextColor={colors.ink40}
        style={[
          styles.input,
          focused && styles.focused,
          Boolean(error) && styles.invalid,
          inputProps.multiline && styles.multiline,
        ]}
        onFocus={(event) => {
          setFocused(true);
          revealFocusedField();
          onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          onBlur?.(event);
        }}
      />
      {error ? (
        <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : hint ? (
        <T variant="caption" tone="muted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  label: { marginBottom: spacing.xs },
  input: {
    minHeight: 60,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.blueSoft,
    backgroundColor: colors.creamLight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.section,
    color: colors.ink,
  },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  focused: { borderColor: colors.blue },
  invalid: { borderColor: colors.peachDeep },
});
