import { useState } from 'react';
import { router } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation } from '@/i18n';
import { config } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/state/AppProvider';
import { disconnectPuck } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

export default function SetupNameScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId } = useSetup();
  const { renameDevice, selectDevice, completeSetup, updateSettings } = useApp();
  const [room, setRoom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const finish = () => {
    if (!room.trim()) {
      setError(t('setup.nameErrorEmpty'));
      return;
    }
    setBusy(true);
    setError(null);
    renameDevice(deviceId ?? 'DEMO-PUCK', room);
    selectDevice(deviceId ?? 'DEMO-PUCK');
    if (!config.useMock && Platform.OS !== 'web') updateSettings({ mockMode: false }); // a real puck was set up: leave the demo
    completeSetup();
    // setup is over: let go of Bluetooth so the puck can switch it off and go online over Wi-Fi
    void disconnectPuck(bleDeviceId);
    haptic.confirm();
    router.replace('/');
  };

  return (
    <SetupScreen
      step={6}
      title={t('setup.nameTitle')}
      body={t('setup.nameBody')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
          ) : null}
          <Button
            label={busy ? t('setup.finishing') : t('setup.finish')}
            onPress={finish}
            disabled={busy}
            fullWidth
          />
        </View>
      }>
      <TextField
        label={t('setup.nameLabel')}
        placeholder={t('setup.namePlaceholder')}
        value={room}
        onChangeText={(value) => {
          setRoom(value);
          setError(null);
        }}
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={finish}
      />
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  footer: { gap: spacing.sm },
});
