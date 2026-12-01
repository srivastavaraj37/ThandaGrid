/**
 * ThandaGrid palette. Only these hues (and their tints) are used in the app.
 * Cream is the neutral base; ink carries every piece of text.
 */
export const colors = {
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

  ink: '#1F3547',
  ink60: 'rgba(31, 53, 71, 0.60)',
  ink40: 'rgba(31, 53, 71, 0.40)',
  ink20: 'rgba(31, 53, 71, 0.20)',
  ink08: 'rgba(31, 53, 71, 0.08)',
} as const;

export type ColorName = keyof typeof colors;
