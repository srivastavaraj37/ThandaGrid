import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import type { TalkPhase } from '@/lib/useTalk';

/** how tall each bar can grow: the same shape as the still wave on the Saathi page */
const REACH = [0.45, 0.8, 1, 0.65, 0.9, 0.5];
const STILL = [0.2, 0.55, 0.85, 0.4, 0.65, 0.2];
const ROUND_MS = 4000;

type Move = 'still' | 'listen' | 'think' | 'speak';
const MOVES: Record<TalkPhase, Move> = { off: 'still', paused: 'still', listening: 'listen', writing: 'think', thinking: 'think', speaking: 'speak' };

interface Props {
  phase: TalkPhase;
  levels: SharedValue<number[]>;
  color: string;
  size?: number;
}

/**
 * Saathi's wave. It follows the family's own voice while they speak, moves by itself while Saathi speaks (the loudness
 * of that voice is not known here), and ripples slowly while Saathi thinks. With "reduce motion" on it stands still.
 */
export function LiveWave({ phase, levels, color, size = 36 }: Props) {
  const reduced = useReducedMotion();
  const move = reduced ? 'still' : MOVES[phase];
  const turn = useSharedValue(0);

  // smoothed once for all the bars, and only when the mic gives a new level: smoothing each bar on every frame stops it
  const loud = useDerivedValue(() => {
    const all = levels.value;
    return withTiming(Math.max(all[all.length - 1] ?? 0, (all[all.length - 2] ?? 0) * 0.8), { duration: 110 });
  });

  useEffect(() => {
    if (move === 'still') return;
    turn.set(0);
    turn.set(withRepeat(withTiming(Math.PI * 2, { duration: ROUND_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(turn);
  }, [move, turn]);

  return (
    <View style={[styles.row, { height: size, gap: size * 0.085 }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {REACH.map((_, i) => (
        <Bar key={i} index={i} move={move} turn={turn} loud={loud} color={color} size={size} />
      ))}
    </View>
  );
}

function Bar({ index, move, turn, loud, color, size }: { index: number; move: Move; turn: SharedValue<number>; loud: SharedValue<number>; color: string; size: number }) {
  const style = useAnimatedStyle(() => {
    const reach = REACH[index];
    // whole numbers of waves in one round, so the round starts again without a jump
    const a = turn.value;
    let part = STILL[index];
    if (move === 'listen') {
      part = 0.16 + 0.06 * Math.sin(a * 3 + index) + loud.value * reach * (0.7 + 0.3 * Math.sin(a * 9 + index * 1.7));
    } else if (move === 'speak') {
      part = 0.2 + 0.8 * reach * Math.abs(Math.sin(a * 5 + index * 1.3) * Math.cos(a * 2 + index * 0.6));
    } else if (move === 'think') {
      part = 0.18 + 0.22 * (0.5 + 0.5 * Math.sin(a * 4 - index * 0.9));
    }
    return { height: size * Math.min(1, Math.max(0.12, part)) };
  });
  return <Animated.View style={[{ width: size * 0.085, borderRadius: size * 0.05, backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' } });
