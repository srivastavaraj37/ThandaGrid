import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { LEVEL_BARS } from '@/lib/useMic';

function Bar({ index, levels, color }: { index: number; levels: SharedValue<number[]>; color: string }) {
  const style = useAnimatedStyle(() => ({ height: 4 + (levels.value[index] ?? 0) * 22 }));
  return <Animated.View style={[styles.bar, { backgroundColor: color }, style]} />;
}

/** The voice as moving bars, newest on the right: shows that the mic really hears you. */
export function LevelBars({ levels, color }: { levels: SharedValue<number[]>; color: string }) {
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: LEVEL_BARS }, (_, i) => (
        <Bar key={i} index={i} levels={levels} color={color} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flex: 1, height: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bar: { width: 3, borderRadius: 2 },
});
