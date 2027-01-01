import { useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { springConfig } from '@/lib/motion';
import { spacing, type Palette, useColors, useThemedStyles } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

const STROKE = 12;
const KNOB = 26;
const START = 135; // degrees, lower left
const SWEEP = 270;

interface Props {
  size: number;
  value: number;
  min: number;
  max: number;
  on: boolean;
  disabled: boolean;
  /** one line under the big number: the room's own reading */
  children: ReactNode;
  accessibilityLabel: string;
  onChange: (value: number) => void;
}

/**
 * The remote's dial, round like the puck. Turning the ring only moves the number; the AC gets one signal, when the
 * finger lets go.
 */
export function Dial({ size, value, min, max, on, disabled, children, accessibilityLabel, onChange }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const [turned, setTurned] = useState<number | null>(null);
  // where the finger is now: a quick turn must not wait for the screen to be drawn between two moves
  const held = useRef<number | null>(null);
  const shown = turned ?? value;
  const part = Math.min(1, Math.max(0, (shown - min) / (max - min)));
  const turn = useSharedValue(part);

  useEffect(() => {
    turn.value = reduced ? part : withSpring(part, springConfig);
  }, [part, reduced, turn]);

  const radius = (size - KNOB) / 2;
  const around = 2 * Math.PI * radius;
  const arc = (around * SWEEP) / 360;
  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: arc * (1 - turn.value) }));
  const knobStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${START + SWEEP * turn.value}deg` }] }));

  const valueAt = (x: number, y: number) => {
    const degrees = (Math.atan2(y - size / 2, x - size / 2) * 180) / Math.PI;
    const from = (degrees - START + 720) % 360;
    const at = from <= SWEEP ? from / SWEEP : from > SWEEP + (360 - SWEEP) / 2 ? 0 : 1;
    return Math.round(min + at * (max - min));
  };
  const onRing = (x: number, y: number) => Math.hypot(x - size / 2, y - size / 2) > radius - 34;

  // these run on a touch, never while drawing; the checker cannot see that through the gesture builder
  /* eslint-disable react-hooks/refs */
  const pan = Gesture.Pan()
    .enabled(!disabled)
    .minDistance(4)
    .runOnJS(true)
    .onStart((e) => {
      if (!onRing(e.x - e.translationX, e.y - e.translationY)) return;
      held.current = value;
      setTurned(value);
    })
    .onUpdate((e) => {
      const at = held.current;
      if (at === null) return;
      const next = valueAt(e.x, e.y);
      // the finger crossed the gap at the bottom: stay at this end, never jump to the other one
      if (next === at || Math.abs(next - at) > (max - min) / 2) return;
      haptic.tap();
      held.current = next;
      setTurned(next);
    })
    .onFinalize(() => {
      const at = held.current;
      if (at === null) return;
      held.current = null;
      if (at !== value) onChange(at);
      setTurned(null);
    });
  /* eslint-enable react-hooks/refs */

  const nudge = (delta: number) => {
    const next = Math.min(max, Math.max(min, value + delta));
    if (next !== value) onChange(next);
  };
  const disc = size - KNOB * 2 - 14;

  return (
    <GestureDetector gesture={pan}>
      <View
        style={{ width: size, height: size }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={{ disabled }}
        accessibilityValue={{ min, max, now: shown }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => !disabled && nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}>
        <Svg width={size} height={size} pointerEvents="none">
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={colors.creamDeep}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[arc, around]}
            transform={`rotate(${START} ${size / 2} ${size / 2})`}
          />
          <AnimatedCircle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={on ? colors.blue : colors.ink20}
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={[arc, around]}
            animatedProps={arcProps}
            transform={`rotate(${START} ${size / 2} ${size / 2})`}
          />
        </Svg>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, knobStyle]}>
          <View style={[styles.knob, { top: (size - KNOB) / 2, borderColor: on ? colors.blue : colors.switchOff }]} />
        </Animated.View>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={[styles.disc, { width: disc, height: disc, borderRadius: disc / 2 }]}>
            <T variant="caption" tone="muted" maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ maxWidth: disc * 0.72, textAlign: 'center' }}>
              {t(on ? 'home.setTo' : 'home.acOffShort')}
            </T>
            <View style={styles.numberRow}>
              {/* as wide as the degree ring on the right, so the number stays in the middle */}
              <View style={{ width: disc * 0.1 }} />
              <T
                variant="display"
                allowFontScaling={false}
                style={[{ fontSize: disc * 0.42, lineHeight: disc * 0.48, letterSpacing: -disc * 0.018 }, !on && { color: colors.ink40 }]}>
                {shown}
              </T>
              <View style={{ width: disc * 0.1, paddingTop: disc * 0.1, paddingLeft: disc * 0.02 }}>
                <View style={[styles.degree, { width: disc * 0.046, height: disc * 0.046, borderRadius: disc * 0.023, borderColor: on ? colors.ink : colors.ink40 }]} />
              </View>
            </View>
            {children}
          </View>
        </View>
      </View>
    </GestureDetector>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    knob: {
      position: 'absolute',
      right: 0,
      width: KNOB,
      height: KNOB,
      borderRadius: KNOB / 2,
      borderWidth: 6,
      backgroundColor: colors.creamLight,
      boxShadow: `0px 2px 8px ${colors.shadow}`,
    },
    center: { alignItems: 'center', justifyContent: 'center' },
    disc: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingBottom: spacing.xxs,
      backgroundColor: colors.creamLight,
      boxShadow: `0px 14px 36px ${colors.shadow}`,
    },
    numberRow: { flexDirection: 'row', alignItems: 'flex-start' },
    // a drawn ring and not a letter: Android left the letter out when it stood outside the number's own box
    degree: { borderWidth: 1.5 },
  });
