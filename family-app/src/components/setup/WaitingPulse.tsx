import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useColors } from '@/theme';
import { useMotion } from '@/lib/motion';

interface Props {
  tone?: 'blue' | 'peach';
  size?: number;
  label?: string;
}

/** A slow, symmetric breath. Reduced-motion users simply see a still circle. */
export function WaitingPulse({ tone = 'blue', size = 144, label }: Props) {
  const colors = useColors();
  const { reduced } = useMotion();
  const scale = useSharedValue(1);

  useEffect(() => {
    if (reduced) return;
    // Reanimated shared values are deliberately mutated outside React render.
    scale.value = withRepeat(
      withTiming(1.07, { duration: 1400, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
    return () => cancelAnimation(scale);
  }, [reduced, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View
      accessibilityLabel={label}
      accessibilityRole={label ? 'image' : undefined}
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: tone === 'blue' ? colors.lightBlueSoft : colors.peachSoft,
        },
        animatedStyle,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  ring: { alignSelf: 'center' },
});
