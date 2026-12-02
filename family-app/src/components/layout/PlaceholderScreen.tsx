import { router } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { spacing, useColors } from '@/theme';
import { useTranslation } from '@/i18n';
import { T } from '@/components/ui/T';
import { Screen } from './Screen';

interface Props {
  title: string;
  note: string;
}

/** Temporary, honest placeholder for screens that are being built next. */
export function PlaceholderScreen({ title, note }: Props) {
  const colors = useColors();
  const { t } = useTranslation();

  return (
    <Screen>
      <Pressable
        onPress={() => router.back()}
        accessibilityLabel={t('common.back')}
        hitSlop={12}
        style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>
      <View style={styles.spacer} />
      <T variant="title">{title}</T>
      <T variant="body" tone="muted" style={styles.note}>
        {note}
      </T>
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.xxs },
  spacer: { height: spacing.xxl },
  note: { marginTop: spacing.sm, maxWidth: 320 },
});
