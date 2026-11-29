import { Stack } from 'expo-router';
import { SetupProvider } from '@/state/SetupProvider';
import { colors } from '@/theme';

export default function SetupLayout() {
  return (
    <SetupProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </SetupProvider>
  );
}
