import type { ComponentType, ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import type { TabTriggerSlotProps } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { T } from '@/components/ui/T';

type IconProps = { size?: number; strokeWidth?: number; color?: string };

export function TabButton({
  label,
  Icon,
  isFocused,
  onPress,
  ...rest
}: TabTriggerSlotProps & { label: string; Icon: ComponentType<IconProps> }) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const tint = isFocused ? colors.blue : colors.ink40;
  const { ref: _triggerRef, ...viewProps } = rest;
  void _triggerRef;
  return (
    <View {...viewProps} style={styles.buttonOuter}>
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: Boolean(isFocused) }}
        accessibilityLabel={label}
        onPress={(event) => {
          haptic.tap();
          onPress?.(event);
        }}
        style={styles.button}>
        <Icon size={22} strokeWidth={1.75} color={tint} />
        <T variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ color: tint }}>
          {label}
        </T>
      </Pressable>
    </View>
  );
}

/** The floating pill that holds the three tab triggers. */
export function FloatingTabBar({ children, style, ...props }: ViewProps & { children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  return (
    <View {...props} style={[styles.bar, { bottom: insets.bottom + spacing.md }, style]}>
      {children}
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  bar: {
    position: 'absolute',
    left: spacing.screen,
    right: spacing.screen,
    height: 64,
    borderRadius: radii.pill,
    backgroundColor: colors.creamLight,
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.xxs,
    shadowColor: colors.ink,
    shadowOpacity: 0.1,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  buttonOuter: { flex: 1, minHeight: 56 },
  button: {
    flex: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    borderRadius: radii.pill,
  },
});
