import { Stack } from 'expo-router';
import { SetupProvider } from '@/state/SetupProvider';
import { useColors } from '@/theme';

export default function SetupLayout() {
  const colors = useColors();
  return (
    <SetupProvider>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </SetupProvider>
  );
}
