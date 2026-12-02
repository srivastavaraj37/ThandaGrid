import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  ScrollView,
  TextInput,
  useWindowDimensions,
  type ScrollViewInstance,
  type ScrollViewProps,
} from 'react-native';

/** Space kept between the focused field and the top of the keyboard. */
const GAP = 24;

/** Lets a field ask to be scrolled into view when it gets focus while the keyboard is already open. */
const RevealContext = createContext<() => void>(() => undefined);
export const useRevealFocusedField = () => useContext(RevealContext);

/**
 * A ScrollView that keeps the focused text field above the keyboard.
 * Android draws edge to edge, so the window does not shrink when the keyboard opens:
 * we add the keyboard height as bottom space and scroll the field into view.
 */
export function KeyboardAwareScrollView({
  children,
  contentContainerStyle,
  onScroll,
  ...rest
}: ScrollViewProps) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const offset = useRef(0);
  const [keyboard, setKeyboard] = useState(0);
  const { height: windowHeight } = useWindowDimensions();
  const keyboardRef = useRef(0);

  const reveal = useCallback(
    (keyboardHeight: number) => {
      // phones only: browsers handle their own keyboard, and react-native-web has no TextInput.State
      if (Platform.OS === 'web' || keyboardHeight <= 0) return;
      const input = TextInput.State?.currentlyFocusedInput?.();
      if (!input) return;
      input.measureInWindow((_x, y, _w, h) => {
        const visibleBottom = windowHeight - keyboardHeight - GAP;
        const overlap = y + h - visibleBottom;
        if (overlap > 0) {
          scrollRef.current?.scrollTo({
            y: offset.current + overlap,
            animated: true,
          });
        }
      });
    },
    [windowHeight],
  );
  const revealNow = useCallback(() => {
    setTimeout(() => reveal(keyboardRef.current), 60);
  }, [reveal]);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const show = Keyboard.addListener(showEvent, (event) => {
      const keyboardHeight = event.endCoordinates.height;
      keyboardRef.current = keyboardHeight;
      setKeyboard(keyboardHeight);
      // wait one frame so the extra bottom space exists before scrolling
      setTimeout(() => reveal(keyboardHeight), 60);
    });
    const hide = Keyboard.addListener(hideEvent, () => {
      keyboardRef.current = 0;
      setKeyboard(0);
    });
    return () => {
      show.remove();
      hide.remove();
    };
  }, [reveal]);

  return (
    <RevealContext.Provider value={revealNow}>
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        {...rest}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
          onScroll?.(event);
        }}
        contentContainerStyle={[
          contentContainerStyle,
          keyboard > 0 && { paddingBottom: keyboard + GAP },
        ]}>
        {children}
      </ScrollView>
    </RevealContext.Provider>
  );
}
