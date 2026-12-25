import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, withTiming, type SharedValue } from 'react-native-reanimated';
import { Mic, Volume2, X } from 'lucide-react-native';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { LEVEL_BARS } from '@/lib/useMic';
import { TalkAudio } from '@/lib/talkAudio';
import type { TalkNote, TalkPhase } from '@/lib/useTalk';
import { T } from '@/components/ui/T';

interface Props {
  phase: TalkPhase;
  note: TalkNote;
  levels: SharedValue<number[]>;
  onTap: () => void;
  onEnd: () => void;
  bottomSpace: number;
}

const ORB = 76;

/** Talking with Saathi. It takes the place of the message box, so the written chat stays in view above it. */
export function TalkPanel({ phase, note, levels, onTap, onEnd, bottomSpace }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const reduced = useReducedMotion();
  const working = phase === 'writing' || phase === 'thinking';
  const halo = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1.12 : withTiming(1 + (levels.value[LEVEL_BARS - 1] ?? 0) * 0.45, { duration: 110 }) }],
  }));

  const title =
    phase === 'listening'
      ? note === 'answer'
        ? t('saathi.talkAnswer')
        : t('saathi.listening')
      : phase === 'writing'
        ? t('saathi.writing')
        : phase === 'thinking'
          ? t('saathi.thinking')
          : phase === 'speaking'
            ? t('saathi.speaking')
            : note === 'answer'
              ? t('saathi.talkAnswer')
              : note === 'denied'
                ? t('saathi.micDenied')
                : note === 'text'
                  ? t('saathi.textError')
                  : note === 'error'
                  ? t('saathi.talkError')
                  : t('saathi.talkQuiet');
  const hint =
    phase === 'listening'
      ? note === 'answer'
        ? t('saathi.hintAnswer')
        : t('saathi.hintListening')
      : phase === 'speaking'
        ? TalkAudio
          ? t('saathi.hintCutIn')
          : t('saathi.hintSpeaking')
        : phase === 'paused' && note !== 'denied'
          ? t('saathi.hintPaused')
          : ' ';
  const openSettings = note === 'denied' && Platform.OS !== 'web';

  return (
    <View style={[styles.panel, { paddingBottom: bottomSpace }]}>
      <View style={styles.text} accessibilityLiveRegion="polite">
        <T variant="body" style={styles.center}>
          {title}
        </T>
        {openSettings ? (
          <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" hitSlop={spacing.sm}>
            <T variant="caption" tone="blue" style={styles.center}>
              {t('saathi.openSettings')}
            </T>
          </Pressable>
        ) : (
          <T variant="caption" tone="muted" style={styles.center}>
            {hint}
          </T>
        )}
      </View>
      <View style={styles.controls}>
        <View style={styles.side} />
        <View style={styles.orbWrap}>
          {phase === 'listening' ? <Animated.View style={[styles.halo, halo]} /> : null}
          <Pressable
            onPress={onTap}
            disabled={working}
            accessibilityRole="button"
            accessibilityLabel={working ? title : hint.trim() || t('saathi.speak')}
            style={({ pressed }) => [styles.orb, phase === 'paused' && styles.orbPaused, pressed && styles.pressed]}>
            {working ? (
              <ActivityIndicator color={colors.onBlue} />
            ) : phase === 'speaking' ? (
              <Volume2 size={30} strokeWidth={1.75} color={colors.onBlue} />
            ) : (
              <Mic size={30} strokeWidth={1.75} color={phase === 'paused' ? colors.blueDeep : colors.onBlue} />
            )}
          </Pressable>
        </View>
        <View style={styles.side}>
          <Pressable
            onPress={onEnd}
            accessibilityRole="button"
            accessibilityLabel={t('saathi.endTalk')}
            style={({ pressed }) => [styles.end, pressed && styles.pressed]}>
            <X size={22} strokeWidth={1.75} color={colors.ink} />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    panel: {
      paddingHorizontal: spacing.screen,
      paddingTop: spacing.md,
      gap: spacing.md,
      borderTopWidth: 1,
      borderTopColor: colors.ink08,
      backgroundColor: colors.cream,
    },
    text: { gap: spacing.xxs, alignItems: 'center' },
    center: { textAlign: 'center' },
    controls: { flexDirection: 'row', alignItems: 'center', paddingBottom: spacing.sm },
    side: { flex: 1, alignItems: 'center' },
    orbWrap: { width: ORB, height: ORB, alignItems: 'center', justifyContent: 'center' },
    halo: { position: 'absolute', width: ORB, height: ORB, borderRadius: radii.pill, backgroundColor: colors.blueSoft },
    orb: {
      width: ORB,
      height: ORB,
      borderRadius: radii.pill,
      backgroundColor: colors.blue,
      alignItems: 'center',
      justifyContent: 'center',
    },
    orbPaused: { backgroundColor: colors.blueSoft },
    pressed: { opacity: 0.75 },
    end: {
      width: 48,
      height: 48,
      borderRadius: radii.pill,
      backgroundColor: colors.creamLight,
      borderWidth: 1,
      borderColor: colors.ink08,
      alignItems: 'center',
      justifyContent: 'center',
    },
  });
