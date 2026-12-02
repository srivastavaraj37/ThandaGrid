import type { ReactNode } from 'react';

/** Web: the browser handles its own keyboard. */
export function AppKeyboardProvider({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
