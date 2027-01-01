import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Wind } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { useTranslation } from '@/i18n';
import { formatClock } from '@/lib/format';
import { gridHelpTiming } from '@/lib/gridWindow';
import type { GridEvent } from '@/lib/types';
import { haptic } from '@/lib/haptics';
import { PressableScale } from '@/components/ui/PressableScale';
import { T } from '@/components/ui/T';

interface Props {
  event: GridEvent | null;
  /** a line under the request, for example that this copy cannot answer for the home */
  note?: string;
  onAccept: (id: string) => void;
  onDecline: (id: string) => void;
}

/** A bottom sheet inviting the user to help ease grid peak load. */
export function GridRequestSheet({ event, note, onAccept, onDecline }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { t } = useTranslation();

  if (!event) return null;

  // a real request can end before the evening (sent at night): then the AC does not change, and the sheet says so
  const ends = event.id.startsWith('dr-') && event.durationMinutes ? new Date(event.createdAt + event.durationMinutes * 60_000) : null;
  const never = !!ends && gridHelpTiming(event.createdAt, ends.getTime()).kind === 'never';

  return (
    <Modal
      visible
      transparent
      animationType={reduced ? 'none' : 'slide'}
      onRequestClose={() => onDecline(event.id)}>
      <View style={styles.overlay}>
        <Pressable
          style={styles.backdrop}
          onPress={() => {
            haptic.tap();
            onDecline(event.id);
          }}
          accessibilityLabel={t('gridAsk.close')}
        />
        <View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}>
          <View style={styles.header}>
            <View style={styles.badge}>
              <Wind size={20} strokeWidth={1.75} color={colors.peachDeep} />
            </View>
            <T variant="section">{t('placeholders.gridRequestsTitle')}</T>
          </View>

          <T variant="body" style={styles.message}>
            {never ? t('gridAsk.messageNever', { time: formatClock(ends.getHours() * 60 + ends.getMinutes()) }) : t('gridAsk.message')}
          </T>
          {note ? (
            <T variant="caption" tone="muted">
              {note}
            </T>
          ) : null}

          <View style={styles.actions}>
            <PressableScale
              onPress={() => {
                haptic.confirm();
                onAccept(event.id);
              }}
              accessibilityLabel={t('gridAsk.yes')}
              accessibilityHint={never ? undefined : t('gridAsk.hintYes')}
              style={styles.primaryTouch}>
              <View style={styles.primaryButton}>
                <T variant="button" style={styles.primaryLabel}>
                  {t('gridAsk.yes')}
                </T>
              </View>
            </PressableScale>

            <Pressable
              onPress={() => {
                haptic.tap();
                onDecline(event.id);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('gridAsk.no')}
              hitSlop={8}
              style={styles.textButton}>
              <T variant="button" tone="muted">
                {t('gridAsk.no')}
              </T>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
  sheet: {
    backgroundColor: colors.creamLight,
    borderTopLeftRadius: radii.surface,
    borderTopRightRadius: radii.surface,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: colors.peachSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  message: {
    color: colors.ink,
  },
  actions: {
    marginTop: spacing.xs,
    gap: spacing.xs,
  },
  primaryTouch: {
    minHeight: 56,
    justifyContent: 'center',
  },
  primaryButton: {
    minHeight: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  primaryLabel: {
    color: colors.onBlue,
  },
  textButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
