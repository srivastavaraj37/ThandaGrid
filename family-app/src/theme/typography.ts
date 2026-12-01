import type { TextStyle } from 'react-native';

export const fontFamily = 'DM Sans';

/**
 * One scale: 48 / 28 / 18 / 15 / 13.
 * `display` is the thermostat numeral — a display cut of the 48 step, not a second family.
 */
export const typeScale = {
  display: 48,
  title: 28,
  section: 18,
  body: 15,
  caption: 13,
} as const;

const base = { fontFamily, color: undefined } satisfies TextStyle;

export const typography = {
  display: {
    ...base,
    fontSize: 96,
    lineHeight: 100,
    fontWeight: '300',
    letterSpacing: -5,
  },
  title: {
    ...base,
    fontSize: typeScale.title,
    lineHeight: 34,
    fontWeight: '400',
    letterSpacing: -0.6,
  },
  section: {
    ...base,
    fontSize: typeScale.section,
    lineHeight: 24,
    fontWeight: '500',
    letterSpacing: -0.2,
  },
  body: {
    ...base,
    fontSize: typeScale.body,
    lineHeight: 24,
    fontWeight: '400',
  },
  caption: {
    ...base,
    fontSize: typeScale.caption,
    lineHeight: 19,
    fontWeight: '400',
  },
  button: {
    ...base,
    fontSize: typeScale.body,
    lineHeight: 20,
    fontWeight: '500',
  },
} satisfies Record<string, TextStyle>;

export type TypographyToken = keyof typeof typography;
