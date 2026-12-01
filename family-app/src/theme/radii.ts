/** Different element types deliberately use different corner radii. */
export const radii = {
  chip: 12,
  control: 16,
  section: 28,
  surface: 32,
  /** Buttons and switches are fully rounded. */
  pill: 999,
} as const;

export type RadiusToken = keyof typeof radii;
