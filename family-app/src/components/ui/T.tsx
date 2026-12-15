import type { ComponentProps } from 'react';
import { Platform, Text } from 'react-native';
import { typography, type TypographyToken, type Palette, useThemedStyles } from '@/theme';

type Tone = 'ink' | 'muted' | 'faint' | 'blue' | 'peach';

const tonesFor = (colors: Palette): Record<Tone, string> => ({
  ink: colors.ink,
  muted: colors.ink60,
  faint: colors.ink40,
  blue: colors.blueDeep,
  peach: colors.peachDeep,
});

export interface TProps extends ComponentProps<typeof Text> {
  variant?: TypographyToken;
  tone?: Tone;
}

// Hindi and Tamil letters reach past the width Android reports for the line, so the last letters or word of a one-line
// text moved to a hidden second line. A no-break space at the end gives them that room.
const NBSP = String.fromCharCode(160);
const INDIC = /[ऀ-ॿ஀-௿]/;
const isIndic = (children: unknown): boolean =>
  typeof children === 'string' ? INDIC.test(children) : Array.isArray(children) && children.some(isIndic);

/** The single text component for the app. DM Sans, sentence case, one scale. */
export function T({ variant = 'body', tone = 'ink', style, ...props }: TProps) {
  const tones = useThemedStyles(tonesFor);
  const indic = Platform.OS === 'android' && isIndic(props.children);
  return (
    <Text
      {...(indic ? { textBreakStrategy: 'simple' as const } : null)}
      {...props}
      style={[typography[variant], { color: tones[tone] }, style, indic && { fontFamily: 'sans-serif', letterSpacing: 0 }]}>
      {props.children}
      {indic ? NBSP : null}
    </Text>
  );
}
