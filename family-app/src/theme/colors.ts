/**
 * ThandaGrid palette. Only these hues (and their tints) are used in the app.
 * Cream is the neutral base; ink carries every piece of text.
 * The dark palette keeps the same names, so a style written once works in both themes.
 */
export const lightColors = {
  cream: '#F4F0E2',
  creamLight: '#FAF7EE',
  creamDeep: '#E9E2CE',

  lightBlue: '#A6C8E2',
  lightBlueSoft: '#D3E4F0',
  lightBlueDeep: '#7FA8C7',

  blue: '#619DC6',
  blueDeep: '#3E7BA4',
  blueSoft: '#DCEAF4',

  peach: '#F4BAA3',
  peachSoft: '#F8DACC',
  peachDeep: '#DC987C',

  /** Home background: cool room to warm room */
  heroCool: '#A6C8E2',
  heroWarm: '#F4BAA3',

  ink: '#1F3547',
  ink60: 'rgba(31, 53, 71, 0.60)',
  ink40: 'rgba(31, 53, 71, 0.40)',
  ink20: 'rgba(31, 53, 71, 0.20)',
  ink08: 'rgba(31, 53, 71, 0.08)',

  /** text on a blue fill (buttons, selected states) */
  onBlue: '#FAF7EE',
  /** text on a peach fill */
  onPeach: '#1F3547',

  /** on/off switches, and the chosen part of a segmented control */
  switchOn: '#3E7BA4',
  switchOff: '#7C8B97',
  chosen: '#FAF7EE',
};

export type Palette = { [K in keyof typeof lightColors]: string };

/** Evening theme: deep blue-grey surfaces, light ink, the same blue and peach accents a little brighter. */
export const darkColors: Palette = {
  cream: '#0F1A22',
  creamLight: '#16242F',
  creamDeep: '#22323F',

  lightBlue: '#3F6B8C',
  lightBlueSoft: '#1C3142',
  lightBlueDeep: '#7FA8C7',

  blue: '#7DB3DA',
  blueDeep: '#A9CFEC',
  blueSoft: '#1E3A50',

  peach: '#F0A98E',
  peachSoft: '#3B2A24',
  peachDeep: '#F4BAA3',

  heroCool: '#22465F',
  heroWarm: '#6A4236',

  ink: '#E8EFF4',
  ink60: 'rgba(232, 239, 244, 0.68)',
  ink40: 'rgba(232, 239, 244, 0.46)',
  ink20: 'rgba(232, 239, 244, 0.22)',
  ink08: 'rgba(232, 239, 244, 0.09)',

  onBlue: '#0F1A22',
  onPeach: '#1F3547',

  switchOn: '#3E7BA4',
  switchOff: '#5C7080',
  chosen: '#40586A',
};

/** Light palette, for code that runs outside the theme (kept for compatibility). */
export const colors: Palette = lightColors;

export type ColorName = keyof Palette;
