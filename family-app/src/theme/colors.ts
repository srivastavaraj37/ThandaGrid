/**
 * ThandaGrid palette, the same brand as the website: deep green on clean white, and coral only for heat and warnings.
 * The names are older than the colours: `cream` is the page, `creamLight` a card, `blue` the brand green and `peach` the
 * coral. The dark palette keeps the same names, so a style written once works in both themes.
 */
export const lightColors = {
  /** page, card, and the track behind sliders and choices */
  cream: '#F4F5F2',
  creamLight: '#FFFFFF',
  creamDeep: '#E6EAE5',

  lightBlue: '#8FC7AE',
  lightBlueSoft: '#DCEBE3',
  lightBlueDeep: '#4E9A7B',

  blue: '#0E5E45',
  blueDeep: '#0E5E45',
  blueSoft: '#E4EFE9',

  peach: '#F0835A',
  peachSoft: '#FCEAE1',
  peachDeep: '#B43F17',

  /** Home background: cool room to warm room */
  heroCool: '#EFF5F1',
  heroWarm: '#FBF3EE',

  ink: '#17211D',
  ink60: 'rgba(23, 33, 29, 0.66)',
  ink40: 'rgba(23, 33, 29, 0.54)',
  ink20: 'rgba(23, 33, 29, 0.18)',
  ink08: 'rgba(23, 33, 29, 0.07)',

  /** text on a green fill (buttons, selected states) */
  onBlue: '#FFFFFF',
  /** text on a coral fill */
  onPeach: '#2B1208',

  /** on/off switches, and the chosen part of a segmented control */
  switchOn: '#0E5E45',
  switchOff: '#8B9691',
  chosen: '#FFFFFF',

  /** behind an open sheet */
  scrim: 'rgba(12, 20, 17, 0.42)',
  /** the soft shadow under raised things */
  shadow: 'rgba(23, 45, 36, 0.12)',
};

export type Palette = { [K in keyof typeof lightColors]: string };

/** Evening theme: an almost black page, quiet raised cards, the same green and coral made brighter. */
export const darkColors: Palette = {
  cream: '#0B0E0D',
  creamLight: '#161B19',
  creamDeep: '#242B28',

  lightBlue: '#2F7F5F',
  lightBlueSoft: '#173026',
  lightBlueDeep: '#5FBF97',

  blue: '#4FC08F',
  blueDeep: '#7AD6AE',
  blueSoft: '#163025',

  peach: '#FF8F66',
  peachSoft: '#33201A',
  peachDeep: '#FFA985',

  heroCool: '#0C1412',
  heroWarm: '#17110E',

  ink: '#F1F4F2',
  ink60: 'rgba(241, 244, 242, 0.68)',
  ink40: 'rgba(241, 244, 242, 0.52)',
  ink20: 'rgba(241, 244, 242, 0.18)',
  ink08: 'rgba(241, 244, 242, 0.08)',

  onBlue: '#06140D',
  onPeach: '#2B1208',

  switchOn: '#1F8F5C',
  switchOff: '#5C6662',
  chosen: '#3A4440',

  scrim: 'rgba(0, 0, 0, 0.62)',
  shadow: 'rgba(0, 0, 0, 0.45)',
};

/** Light palette, for code that runs outside the theme (kept for compatibility). */
export const colors: Palette = lightColors;

export type ColorName = keyof Palette;
