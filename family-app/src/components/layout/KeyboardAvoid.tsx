import type { ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

/** Web: the browser resizes the page for its own keyboard, so a plain view is enough. */
export function KeyboardAvoid({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={style}>{children}</View>;
}

export function useKeyboardOpen(): boolean {
  return false;
}
