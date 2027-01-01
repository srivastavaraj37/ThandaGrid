import { useEffect } from 'react';
import { Stack } from 'expo-router';
import {
  DMSans_300Light,
  DMSans_400Regular,
  DMSans_500Medium,
} from '@expo-google-fonts/dm-sans';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppKeyboardProvider } from '@/components/layout/AppKeyboardProvider';
import { StyleSheet } from 'react-native';
import { fontFamily, useColors, ThemeProvider, useTheme } from '@/theme';
import { WebBridge } from '@/components/web/WebBridge';
import { SETUP_HREF } from '@/lib/routes';
import { AppProvider, useApp } from '@/state/AppProvider';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded] = useFonts([
    {
      fontFamily,
      fontDefinitions: [
        { path: DMSans_300Light, weight: '300', style: 'normal' },
        { path: DMSans_400Regular, weight: '400', style: 'normal' },
        { path: DMSans_500Medium, weight: '500', style: 'normal' },
      ],
    },
  ]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <AppKeyboardProvider>
        <AppProvider>
          <ThemedApp fontsLoaded={fontsLoaded} />
          <WebBridge />
        </AppProvider>
      </AppKeyboardProvider>
    </GestureHandlerRootView>
  );
}

function ThemedApp({ fontsLoaded }: { fontsLoaded: boolean }) {
  const { settings } = useApp();
  return (
    <ThemeProvider theme={settings.theme === 'dark' ? 'dark' : 'light'}>
      <AppGate fontsLoaded={fontsLoaded} />
    </ThemeProvider>
  );
}

function AppGate({ fontsLoaded }: { fontsLoaded: boolean }) {
  const colors = useColors();
  const { isReady, isAuthenticated, flags } = useApp();
  const { theme } = useTheme();

  useEffect(() => {
    if (fontsLoaded && isReady) void SplashScreen.hideAsync();
  }, [fontsLoaded, isReady]);

  if (!fontsLoaded || !isReady) return null;

  const needsWelcome = !flags.welcomeDone;
  const needsSignIn = flags.welcomeDone && !isAuthenticated;
  const needsSetup = flags.welcomeDone && isAuthenticated && !flags.setupDone;
  const appReady = flags.welcomeDone && isAuthenticated && flags.setupDone;
  const afterWelcome = isAuthenticated ? (flags.setupDone ? '/' : SETUP_HREF) : '/sign-in';
  const afterSignIn = flags.welcomeDone ? (flags.setupDone ? '/' : SETUP_HREF) : '/welcome';

  return (
    <>
      <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }}>
        <Stack.Protected guard={needsWelcome} redirectTo={afterWelcome}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        <Stack.Protected guard={needsSignIn} redirectTo={afterSignIn}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={flags.welcomeDone && isAuthenticated} redirectTo={isAuthenticated ? '/' : '/sign-in'}>
          <Stack.Screen name="setup" />
        </Stack.Protected>
        <Stack.Protected
          guard={appReady}
          redirectTo={needsSetup ? SETUP_HREF : needsSignIn ? '/sign-in' : '/welcome'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="plan" />
          <Stack.Screen name="grid-requests" />
          <Stack.Screen name="rooms" />
          <Stack.Screen name="wifi" />
          <Stack.Screen name="link" />
          <Stack.Screen name="demo" />
          <Stack.Screen name="fan" />
          <Stack.Screen name="puck" />
        </Stack.Protected>
      </Stack>
    </>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
