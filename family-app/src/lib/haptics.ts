import * as Haptics from 'expo-haptics';

/** Haptics mark a completed action, never a decoration. */
export const haptic = {
  tap: () => Haptics.selectionAsync(),
  confirm: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light),
  toggle: () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium),
} as const;
