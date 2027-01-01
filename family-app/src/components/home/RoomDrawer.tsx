import { Check, Plus, Settings2 } from 'lucide-react-native';
import { router, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

const OPEN_MS = 260;
const CLOSE_MS = 180;

/**
 * The family's rooms, in a small card that comes down from the room name on Home. One tap changes the room; adding,
 * renaming and removing stay on the Rooms page.
 */
export function RoomDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { t } = useTranslation();
  const { device, devices, selectDevice } = useApp();
  // stays on screen until the closing movement is over
  const [shown, setShown] = useState(visible);
  if (visible && !shown) setShown(true);
  const open = useSharedValue(0);

  useEffect(() => {
    if (reduced) {
      open.set(visible ? 1 : 0);
      // nothing moves, so nothing tells when it is closed
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (!visible) setShown(false);
      return;
    }
    open.set(
      withTiming(visible ? 1 : 0, { duration: visible ? OPEN_MS : CLOSE_MS, easing: Easing.out(Easing.cubic) }, (done) => {
        if (done && !visible) scheduleOnRN(setShown, false);
      }),
    );
  }, [visible, reduced, open]);

  const scrim = useAnimatedStyle(() => ({ opacity: open.value }));
  const card = useAnimatedStyle(() => ({ opacity: open.value, transform: [{ translateY: (open.value - 1) * 28 }] }));

  const go = (href: Href) => {
    haptic.tap();
    onClose();
    router.push(href);
  };

  return (
    <Modal visible={shown} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <Animated.View style={[styles.scrim, scrim]}>
        <Pressable style={styles.fill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
      </Animated.View>
      <Animated.View style={[styles.card, { top: insets.top + 60 }, card]} accessibilityViewIsModal>
        <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
          {devices.map((item) => {
            const on = item.id === device.id;
            return (
              <Pressable
                key={item.id}
                onPress={() => {
                  haptic.tap();
                  if (!on) selectDevice(item.id);
                  onClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={item.room}
                style={({ pressed }) => [styles.room, on && styles.roomOn, pressed && styles.pressed]}>
                <T variant="section" tone={on ? 'blue' : 'ink'} numberOfLines={1} style={styles.fill}>
                  {item.room}
                </T>
                {on ? <Check size={20} strokeWidth={2} color={colors.blue} /> : null}
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={styles.actions}>
          <Pressable onPress={() => go('/setup/choose' as Href)} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Plus size={18} strokeWidth={1.75} color={colors.blueDeep} />
            <T variant="button" tone="blue" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.actionText}>
              {t('rooms.addRoom')}
            </T>
          </Pressable>
          <View style={styles.line} />
          <Pressable onPress={() => go('/rooms' as Href)} accessibilityRole="button" style={({ pressed }) => [styles.action, pressed && styles.pressed]}>
            <Settings2 size={18} strokeWidth={1.75} color={colors.blueDeep} />
            <T variant="button" tone="blue" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={styles.actionText}>
              {t('rooms.manage')}
            </T>
          </Pressable>
        </View>
      </Animated.View>
    </Modal>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    fill: { flex: 1 },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: colors.scrim },
    card: {
      position: 'absolute',
      left: spacing.screen,
      right: spacing.screen,
      padding: spacing.xs,
      borderRadius: radii.section,
      backgroundColor: colors.creamLight,
      boxShadow: `0px 16px 40px ${colors.shadow}`,
    },
    // five rooms are in view, more of them scroll
    list: { flexGrow: 0, maxHeight: 300 },
    room: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.section - 8 },
    roomOn: { backgroundColor: colors.blueSoft },
    pressed: { opacity: 0.6 },
    actions: { flexDirection: 'row', alignItems: 'center', marginTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.ink08, paddingTop: spacing.xs },
    action: { flex: 1, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs },
    actionText: { flexShrink: 1 },
    line: { width: 1, height: 20, backgroundColor: colors.ink08 },
  });
