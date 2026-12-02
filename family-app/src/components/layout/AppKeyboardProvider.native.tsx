import type { ReactNode } from 'react';
import { KeyboardProvider } from 'react-native-keyboard-controller';

/** Phones: tracks the real keyboard frame for the keyboard-aware views. */
export function AppKeyboardProvider({ children }: { children: ReactNode }) {
  return <KeyboardProvider>{children}</KeyboardProvider>;
}
