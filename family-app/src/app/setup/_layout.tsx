import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { releaseBluetooth } from '@/services/puckSetup';
import { SetupProvider } from '@/state/SetupProvider';
import { useColors } from '@/theme';

export default function SetupLayout() {
  const colors = useColors();
  // however setup is left (finished, back, swiped away): a puck held by a forgotten connection never goes online
  useEffect(() => () => void releaseBluetooth(), []);
  return (
    <SetupProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </SetupProvider>
  );
}
