import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { darkColors, lightColors, type Palette } from './colors';

export type ThemeName = 'light' | 'dark';

interface ThemeValue {
  theme: ThemeName;
  colors: Palette;
}

const ThemeContext = createContext<ThemeValue>({ theme: 'light', colors: lightColors });

/** Supplies the light or dark palette to every screen. The choice is saved with the app settings. */
export function ThemeProvider({ theme, children }: { theme: ThemeName; children: ReactNode }) {
  const value = useMemo<ThemeValue>(
    () => ({ theme, colors: theme === 'dark' ? darkColors : lightColors }),
    [theme],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
export const useColors = () => useContext(ThemeContext).colors;

// Each style sheet is built once per palette and then reused.
const cache = new WeakMap<object, Map<Palette, unknown>>();

/** Styles that depend on the palette: `const styles = useThemedStyles(makeStyles)`. */
export function useThemedStyles<T>(factory: (colors: Palette) => T): T {
  const colors = useColors();
  let perFactory = cache.get(factory);
  if (!perFactory) {
    perFactory = new Map();
    cache.set(factory, perFactory);
  }
  let styles = perFactory.get(colors) as T | undefined;
  if (!styles) {
    styles = factory(colors);
    perFactory.set(colors, styles);
  }
  return styles;
}
