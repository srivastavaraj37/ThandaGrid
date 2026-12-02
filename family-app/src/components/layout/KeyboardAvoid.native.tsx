import type { ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { KeyboardAvoidingView, useKeyboardState } from 'react-native-keyboard-controller';

/** Moves its content up by the keyboard height (Android edge-to-edge does not resize the window). */
export function KeyboardAvoid({ style, children }: { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <KeyboardAvoidingView style={style} behavior="padding">
      {children}
    </KeyboardAvoidingView>
  );
}

export function useKeyboardOpen(): boolean {
  return useKeyboardState((state) => state.isVisible);
}
