import type { ComponentProps, ReactNode } from 'react';
import { Pressable } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useMotion } from '@/lib/motion';

type Props = ComponentProps<typeof Pressable> & {
  children: ReactNode;
};

/** A press gets one small spring; it never loops. */
export function PressableScale({ children, onPressIn, onPressOut, ...props }: Props) {
  const scale = useSharedValue(1);
  const motion = useMotion();
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));

  return (
    <Pressable
      {...props}
      android_ripple={undefined}
      onPressIn={(event) => {
        // Reanimated shared values are intentionally mutated outside React render.
        // eslint-disable-next-line react-hooks/immutability
        scale.value = motion.spring(0.97);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        // eslint-disable-next-line react-hooks/immutability
        scale.value = motion.spring(1);
        onPressOut?.(event);
      }}>
      <Animated.View style={animatedStyle}>{children}</Animated.View>
    </Pressable>
  );
}
