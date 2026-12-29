import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { springConfig } from '@/lib/motion';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';

const TRACK_W = 76;
const TRACK_H = 44;
const KNOB = 36;
const INSET = (TRACK_H - KNOB) / 2;

interface Props {
  on: boolean;
  onChange: (on: boolean) => void;
}

export function PowerToggle({ on: puckOn, onChange }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  // The switch moves under the finger at once; the rest of the page follows a moment later.
  const [tapped, setTapped] = useState<boolean | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (clear.current && clearTimeout(clear.current)), []);
  const on = tapped ?? puckOn;
  const position = useSharedValue(on ? TRACK_W - KNOB - INSET : INSET);

  useEffect(() => {
    const target = on ? TRACK_W - KNOB - INSET : INSET;
    position.value = reduced ? target : withSpring(target, springConfig);
  }, [on, reduced, position]);

  const knobStyle = useAnimatedStyle(() => ({ transform: [{ translateX: position.value }] }));

  return (
    <View style={styles.row}>
      <View style={styles.title}>
        <T variant="section">{t('home.acPower')}</T>
        <T variant="caption" tone="muted">
          {on ? t('home.running') : t('home.off')}
        </T>
      </View>
      <Pressable
        onPress={() => {
          haptic.toggle();
          const next = !on;
          setTapped(next);
          if (clear.current) clearTimeout(clear.current);
          clear.current = setTimeout(() => setTapped(null), 1000);
          onChange(next); // sent at once; the page redraws behind the moving switch (AppProvider)
        }}
        accessibilityRole="switch"
        accessibilityState={{ checked: on }}
        accessibilityLabel={t('home.acPower')}
        accessibilityHint={on ? t('home.turnAcOff') : t('home.turnAcOn')}
        style={[styles.track, { backgroundColor: on ? colors.blue : colors.ink20 }]}>
        <Animated.View style={[styles.knob, knobStyle, { backgroundColor: colors.creamLight }]} />
      </Pressable>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 56,
    gap: spacing.sm,
  },
  title: { flex: 1, flexShrink: 1 },
  track: {
    width: TRACK_W,
    height: TRACK_H,
    borderRadius: radii.pill,
    justifyContent: 'center',
    paddingHorizontal: INSET,
  },
  knob: {
    position: 'absolute',
    left: 0,
    top: INSET,
    width: KNOB,
    height: KNOB,
    borderRadius: radii.pill,
    shadowColor: colors.ink,
    shadowOpacity: 0.12,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
});
