import type { ScrollViewProps } from 'react-native';
import { KeyboardAwareScrollView as LibraryKeyboardAwareScrollView } from 'react-native-keyboard-controller';

/** Space kept between the focused field and the top of the keyboard. */
const GAP = 32;

/**
 * A ScrollView that keeps the focused text field above the keyboard.
 * Android draws edge to edge, so the window does not shrink when the keyboard opens; react-native-keyboard-controller
 * follows the real keyboard frame and scrolls the focused field into view (also when moving between fields).
 */
export function KeyboardAwareScrollView({ children, ...rest }: ScrollViewProps) {
  return (
    <LibraryKeyboardAwareScrollView bottomOffset={GAP} keyboardShouldPersistTaps="handled" {...rest}>
      {children}
    </LibraryKeyboardAwareScrollView>
  );
}

/** Kept for TextField: the library already reveals the focused field. */
export const useRevealFocusedField = () => noop;
function noop() {}
