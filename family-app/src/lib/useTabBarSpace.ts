import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing } from '@/theme';

/** Height of the floating tab bar (components/navigation/FloatingTabBar.tsx). */
export const TAB_BAR_HEIGHT = 64;

/**
 * Space to leave at the bottom of a tab screen so nothing sits under the floating tab bar.
 * The bar floats spacing.md above the phone's navigation bar, whose height differs per phone
 * (gesture bar or 3-button bar), so this follows the real inset instead of a fixed number.
 */
export function useTabBarSpace(): number {
  const insets = useSafeAreaInsets();
  return insets.bottom + spacing.md + TAB_BAR_HEIGHT + spacing.md;
}
