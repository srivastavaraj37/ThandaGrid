import { useEffect, useState } from 'react';
import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { firmwareHasPairing, peekPuck, type PuckPeek } from '@/services/puckPeek';
import { hasPuckKey, loadPuckKeys } from '@/services/puckKeys';
import { puckSetupOverWifi, usesMockBle } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

// Adding a room, after the QR code: when the scanned puck is already online, ask first whether to keep its Wi-Fi.
// Keep: no Bluetooth and no Wi-Fi step, straight on to the AC remote over Wi-Fi (pairing with the remote first if
// this phone has no key for the puck). Change, or a puck not online: Bluetooth and the Wi-Fi step, as always.
export default function SetupChooseScreen() {
  const { t } = useTranslation();
  const { deviceId, setConnection } = useSetup();
  const [peek, setPeek] = useState<PuckPeek | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const found = deviceId && !usesMockBle() ? await peekPuck(deviceId) : null;
      if (cancelled) return;
      if (!found) router.replace('/setup/bluetooth');
      else setPeek(found);
    })();
    return () => {
      cancelled = true;
    };
  }, [deviceId]);

  const keep = async () => {
    if (!deviceId || !peek || busy) return;
    setBusy(true);
    setError(null);
    await loadPuckKeys();
    if (firmwareHasPairing(peek.fw) && !hasPuckKey(deviceId)) {
      router.replace('/setup/pair' as Href);
      return;
    }
    const link = await puckSetupOverWifi(deviceId);
    setBusy(false);
    if (!link) {
      setError(t('setup.keepSameWifi'));
      return;
    }
    setConnection(link);
    router.replace('/setup/remote');
  };

  if (!peek) {
    return (
      <SetupScreen step={2} title={t('setup.title')} body={t('setup.chooseChecking')}>
        <View style={styles.waiting}>
          <WaitingPulse label={t('setup.chooseChecking')} />
        </View>
      </SetupScreen>
    );
  }

  return (
    <SetupScreen
      step={2}
      title={t('setup.chooseTitle')}
      body={peek.ssid ? t('setup.chooseBody', { name: peek.ssid }) : t('setup.chooseBodyNoName')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
          ) : null}
          <Button label={t('setup.wifiKeep')} onPress={() => void keep()} disabled={busy} fullWidth />
          <Button label={t('setup.chooseChange')} variant="quiet" onPress={() => router.replace('/setup/bluetooth')} disabled={busy} fullWidth />
        </View>
      }>
      <View />
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', paddingTop: spacing.xxl },
  footer: { gap: spacing.sm },
});
