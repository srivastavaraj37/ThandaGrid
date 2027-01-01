import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from '@/i18n';
import { spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { PressableScale } from './PressableScale';

interface Props {
  onPress?: () => void;
  disabled?: boolean;
  label?: string;
}

/** The round back key at the top of every page that opens above the tabs. */
export function BackButton({ onPress = () => router.back(), disabled, label }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label ?? t('common.back')}
      accessibilityState={{ disabled }}
      style={styles.touch}>
      <View style={[styles.key, disabled && styles.disabled]}>
        <ChevronLeft size={22} strokeWidth={2} color={colors.ink} />
      </View>
    </PressableScale>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    touch: { alignSelf: 'flex-start' },
    key: {
      width: 44,
      height: 44,
      borderRadius: 22,
      marginLeft: -spacing.xxs,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.creamLight,
    },
    disabled: { opacity: 0.4 },
  });
