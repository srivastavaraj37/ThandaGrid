/** An 8px grid. Side padding is 24px on every screen. */
export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 40,
  xxxl: 48,
  huge: 64,
  screen: 24,
  /** Room for the floating tab bar plus its safe-area clearance. */
  tabBarClearance: 120,
} as const;

export type SpacingToken = keyof typeof spacing;
