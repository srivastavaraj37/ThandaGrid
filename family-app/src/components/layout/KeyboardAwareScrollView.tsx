import { ScrollView, type ScrollViewProps } from 'react-native';

/** Web: the browser keeps the focused field in view itself. Phones use KeyboardAwareScrollView.native.tsx. */
export function KeyboardAwareScrollView({ children, ...rest }: ScrollViewProps) {
  return (
    <ScrollView keyboardShouldPersistTaps="handled" {...rest}>
      {children}
    </ScrollView>
  );
}

export const useRevealFocusedField = () => noop;
function noop() {}
