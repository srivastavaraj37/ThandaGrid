import { Minus, Plus, Power } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import { PressableScale } from '@/components/ui/PressableScale';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

type IconProps = { size?: number; strokeWidth?: number; color?: string };

const POWER_SIZE = 72;
const STEP_SIZE = 60;

/** On and off. The key changes under the finger at once; the rest of the page follows a moment later. */
export function PowerKey({ on: puckOn, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const [tapped, setTapped] = useState<boolean | null>(null);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (clear.current && clearTimeout(clear.current)), []);
  const on = tapped ?? puckOn;

  return (
    <PressableScale
      onPress={() => {
        haptic.toggle();
        const next = !on;
        setTapped(next);
        if (clear.current) clearTimeout(clear.current);
        clear.current = setTimeout(() => setTapped(null), 1000);
        onChange(next); // sent at once; the page redraws behind the key (AppProvider)
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={t('home.acPower')}
      accessibilityHint={on ? t('home.turnAcOff') : t('home.turnAcOn')}>
      <View style={[styles.round, styles.power, { backgroundColor: on ? colors.blue : colors.creamLight }]}>
        <Power size={28} strokeWidth={2} color={on ? colors.onBlue : colors.ink} />
      </View>
    </PressableScale>
  );
}

export function StepKey({ up, disabled, next, onPress }: { up: boolean; disabled: boolean; next: number; onPress: () => void }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const Icon = up ? Plus : Minus;
  return (
    <PressableScale
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={t(up ? 'home.raiseTemp' : 'home.lowerTemp')}
      accessibilityHint={t('home.setToDegrees', { value: next })}>
      <View style={[styles.round, styles.step]}>
        <Icon size={26} strokeWidth={1.75} color={disabled ? colors.ink20 : colors.ink} />
      </View>
    </PressableScale>
  );
}

/** "Too cold" and "Too warm": one key with two halves, like the volume key of a remote. */
export function FeelKey({ cold, warm, onPress }: { cold: boolean; warm: boolean; onPress: (dir: 1 | -1) => void }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const half = (dir: 1 | -1, usable: boolean, label: string) => (
    <PressableScale
      disabled={!usable}
      onPress={() => {
        haptic.tap();
        onPress(dir);
      }}
      accessibilityRole="button"
      accessibilityState={{ disabled: !usable }}
      accessibilityLabel={label}
      accessibilityHint={t('home.feelHint')}
      style={styles.half}>
      <View style={styles.halfBody}>
        <View style={[styles.feelDot, { backgroundColor: !usable ? colors.ink20 : dir === 1 ? colors.lightBlue : colors.peach }]} />
        <T variant="button" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.2} style={!usable && { color: colors.ink40 }}>
          {label}
        </T>
      </View>
    </PressableScale>
  );
  return (
    <View style={[styles.card, styles.feel]}>
      {half(1, cold, t('home.feelCold'))}
      <View style={styles.split} />
      {half(-1, warm, t('home.feelWarm'))}
    </View>
  );
}

interface KeyProps {
  Icon: ComponentType<IconProps>;
  label: string;
  value: string;
  /** filled: this is what the AC is doing now */
  active?: boolean;
  dimmed?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
}

/** A small key of the remote: what it is, and what it is set to now. */
export function RemoteKey({ Icon, label, value, active, dimmed, onPress, accessibilityHint }: KeyProps) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  return (
    <PressableScale
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityHint={accessibilityHint}
      style={styles.keyTouch}>
      <View style={[styles.card, styles.key, active && { backgroundColor: colors.blueSoft }, dimmed && styles.dimmed]}>
        <Icon size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <View style={styles.keyText}>
          <T variant="caption" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15}>
            {label}
          </T>
          <T variant="button" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15}>
            {value}
          </T>
        </View>
      </View>
    </PressableScale>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    round: { alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, boxShadow: `0px 6px 18px ${colors.shadow}` },
    power: { width: POWER_SIZE, height: POWER_SIZE },
    step: { width: STEP_SIZE, height: STEP_SIZE, backgroundColor: colors.creamLight },
    card: { backgroundColor: colors.creamLight, borderRadius: radii.section - 4 },
    feel: { flexDirection: 'row', alignItems: 'center', height: 54 },
    half: { flex: 1 },
    halfBody: { height: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.sm },
    feelDot: { width: 8, height: 8, borderRadius: 4 },
    split: { width: 1, height: 24, backgroundColor: colors.ink08 },
    keyTouch: { flex: 1 },
    key: { height: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md },
    keyText: { flex: 1 },
    dimmed: { opacity: 0.55 },
  });
