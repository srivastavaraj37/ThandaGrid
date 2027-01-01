import type { ReactNode } from 'react';
import { router, useCanGoBack } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing, type Palette, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { KeyboardAwareScrollView } from '@/components/layout/KeyboardAwareScrollView';
import { BackButton } from '@/components/ui/BackButton';
import { T } from '@/components/ui/T';

interface Props {
  step: number;
  totalSteps?: number;
  title: string;
  body?: string;
  children: ReactNode;
  footer?: ReactNode;
  onBack?: () => void;
}

/** Shared setup canvas: one thin progress line, one back arrow, one task per screen. */
export function SetupScreen({
  step,
  totalSteps = 7,
  title,
  body,
  children,
  footer,
  onBack,
}: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const canGoBack = useCanGoBack();
  const insets = useSafeAreaInsets();
  const goBack = onBack ?? (canGoBack ? () => router.back() : undefined);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={t('setup.step', {
          current: step,
          total: totalSteps,
        })}
        accessibilityValue={{ min: 0, max: totalSteps, now: step }}>
        <View style={[styles.fill, { width: `${(step / totalSteps) * 100}%` }]} />
      </View>

      <KeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.lg }]}
        showsVerticalScrollIndicator={false}>
        <BackButton onPress={goBack} disabled={!goBack} label={t('setup.back')} />

        <View style={styles.heading}>
          <T variant="title">{title}</T>
          {body ? (
            <T variant="body" tone="muted">
              {body}
            </T>
          ) : null}
        </View>

        <View style={styles.body}>{children}</View>

        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  track: { height: 4, marginHorizontal: spacing.screen, marginTop: spacing.sm, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.creamDeep },
  fill: { height: 4, borderRadius: 2, backgroundColor: colors.blue },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
  },
  heading: { gap: spacing.sm, marginTop: spacing.lg },
  body: { gap: spacing.md, marginTop: spacing.xl, flexGrow: 1 },
  footer: { gap: spacing.sm, marginTop: spacing.xl },
});
