import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import { Check, X } from 'lucide-react-native';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';
import { LevelBars } from './LevelBars';

interface Props {
  writing: boolean;
  levels: SharedValue<number[]>;
  onCancel: () => void;
  onDone: () => void;
}

/** Speaking instead of typing: the words go into the message box, to read before sending. */
export function DictationBar({ writing, levels, onCancel, onDone }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  return (
    <>
      <View style={styles.bar}>
        <Pressable
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel={t('saathi.cancelMic')}
          style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}>
          <X size={20} strokeWidth={1.75} color={colors.ink60} />
        </Pressable>
        {writing ? (
          <T variant="body" tone="muted" style={styles.writing}>
            {t('saathi.writing')}
          </T>
        ) : (
          <LevelBars levels={levels} color={colors.blue} />
        )}
      </View>
      <Pressable
        onPress={onDone}
        disabled={writing}
        accessibilityRole="button"
        accessibilityLabel={t('saathi.doneMic')}
        style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
        {writing ? <ActivityIndicator color={colors.onBlue} /> : <Check size={22} strokeWidth={2} color={colors.onBlue} />}
      </Pressable>
    </>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    bar: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      paddingRight: spacing.md,
      borderRadius: 24,
      backgroundColor: colors.creamLight,
      borderWidth: 1,
      borderColor: colors.blue,
    },
    cancel: { width: 48, height: 46, alignItems: 'center', justifyContent: 'center' },
    writing: { flex: 1 },
    done: {
      width: 48,
      height: 48,
      borderRadius: radii.pill,
      backgroundColor: colors.blue,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: { opacity: 0.75 },
  });
