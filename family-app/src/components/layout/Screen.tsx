import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { spacing, type Palette, useThemedStyles } from '@/theme';
import { useTabBarSpace } from '@/lib/useTabBarSpace';
import { KeyboardAwareScrollView } from './KeyboardAwareScrollView';

interface Props {
  children: ReactNode;
  scroll?: boolean;
  /** Full-screen routes pushed above the tabs do not need bottom clearance. */
  tabBar?: boolean;
}

/** Quiet cream canvas for secondary screens, with room for the floating tabs. */
export function Screen({ children, scroll = false, tabBar = true }: Props) {
  const styles = useThemedStyles(makeStyles);
  const tabBarSpace = useTabBarSpace();
  const insets = useSafeAreaInsets();
  const content = (
    <View style={[styles.content, { paddingBottom: tabBar ? tabBarSpace : insets.bottom + spacing.lg }]}>{children}</View>
  );

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      {scroll ? (
        <KeyboardAwareScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
          {content}
        </KeyboardAwareScrollView>
      ) : (
        content
      )}
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  scroll: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  content: {
    flex: 1,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
    paddingBottom: spacing.tabBarClearance,
  },
});
