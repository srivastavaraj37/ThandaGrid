import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { X } from 'lucide-react-native';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { TalkAudio } from '@/lib/talkAudio';
import type { TalkNote, TalkPhase } from '@/lib/useTalk';
import { T } from '@/components/ui/T';

interface Props {
  phase: TalkPhase;
  note: TalkNote;
  onEnd: () => void;
  bottomSpace: number;
}

/** Under the big circle during a talk: what Saathi is doing, and the key that closes the talk. */
export function TalkPanel({ phase, note, onEnd, bottomSpace }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();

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
