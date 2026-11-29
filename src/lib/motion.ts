import { useReducedMotion, withSpring, withTiming } from 'react-native-reanimated';

export const springConfig = { damping: 20, stiffness: 220, mass: 0.7 } as const;
export const gentleConfig = { duration: 700 } as const;

/**
 * Every animation goes through this hook so a system "reduce motion" setting
 * turns movement into an instant state change instead of removing feedback.
 */
export function useMotion() {
  const reduced = useReducedMotion();

  return {
    reduced,
    spring: (toValue: number) =>
      reduced ? toValue : withSpring(toValue, springConfig),
    gentle: (toValue: number | string) =>
      reduced ? toValue : withTiming(toValue, gentleConfig),
  };
}
