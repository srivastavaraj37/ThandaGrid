import type { ComponentProps } from 'react';
import { Text } from 'react-native';
import { colors, typography, type TypographyToken } from '@/theme';

type Tone = 'ink' | 'muted' | 'faint' | 'blue' | 'peach';

const tones: Record<Tone, string> = {
  ink: colors.ink,
  muted: colors.ink60,
  faint: colors.ink40,
  blue: colors.blueDeep,
  peach: colors.peachDeep,
};

export interface TProps extends ComponentProps<typeof Text> {
  variant?: TypographyToken;
  tone?: Tone;
}

/** The single text component for the app. DM Sans, sentence case, one scale. */
export function T({ variant = 'body', tone = 'ink', style, ...props }: TProps) {
  return <Text {...props} style={[typography[variant], { color: tones[tone] }, style]} />;
}
