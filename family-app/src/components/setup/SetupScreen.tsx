import type { ReactNode } from 'react';
import { router, useCanGoBack } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing } from '@/theme';
import { useTranslation } from '@/i18n';
import { PressableScale } from '@/components/ui/PressableScale';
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
  totalSteps = 6,
  title,
  body,
  children,
  footer,
  onBack,
}: Props) {
  const { t } = useTranslation();
  const canGoBack = useCanGoBack();
  const goBack = onBack ?? (canGoBack ? () => router.back() : undefined);

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={t('setup.step', { current: step, total: totalSteps })}
        accessibilityValue={{ min: 0, max: totalSteps, now: step }}>
        <View style={[styles.fill, { width: `${(step / totalSteps) * 100}%` }]} />
      </View>

      <KeyboardAvoidingView
        style={styles.keyboard}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <PressableScale
            onPress={goBack}
            disabled={!goBack}
            accessibilityLabel={t('setup.back')}
            accessibilityState={{ disabled: !goBack }}
            hitSlop={12}
            style={[styles.back, !goBack && styles.backDisabled]}>
            <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
            <T variant="caption" tone="blue">
              {t('setup.back')}
            </T>
          </PressableScale>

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
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  track: { height: 3, backgroundColor: colors.creamDeep },
  fill: { height: 3, backgroundColor: colors.blue },
  keyboard: { flex: 1 },
  scroll: { flex: 1 },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl,
  },
  back: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    minHeight: 44,
    marginLeft: -spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  backDisabled: { opacity: 0.4 },
  heading: { gap: spacing.sm, marginTop: spacing.lg },
  body: { gap: spacing.md, marginTop: spacing.xl, flexGrow: 1 },
  footer: { gap: spacing.sm, marginTop: spacing.xl },
});
