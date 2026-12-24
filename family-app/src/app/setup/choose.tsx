import { useEffect, useState } from 'react';
import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { findPuckOnWifi, firmwareHasPairing, peekPuck, type PuckPeek } from '@/services/puckPeek';
import { hasPuckKey, loadPuckKeys } from '@/services/puckKeys';
import { DEMO_PUCK_CODE, puckSetupOverWifi, usesMockBle } from '@/services/puckSetup';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

// Adding a room, after the QR code: when the scanned puck is already online, ask first whether to keep its Wi-Fi.
// Keep: no Bluetooth and no Wi-Fi step, straight on to the AC remote over Wi-Fi (pairing with the remote first if
// this phone has no key for the puck). Change, or a puck not online: Bluetooth and the Wi-Fi step, as always.
export default function SetupChooseScreen() {
  const { t } = useTranslation();
  const { deviceId, setDevice, setConnection, markAddingRoom } = useSetup();
  const { devices } = useApp();
  const [peek, setPeek] = useState<PuckPeek | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    markAddingRoom(); // this setup adds a room: a puck that already has rooms gets a new room number
    void (async () => {
      if (usesMockBle()) {
        router.replace('/setup');
        return;
      }
      // no QR code scanned: look for a puck this app already knows, answering on this Wi-Fi
      const known = devices.map((d) => d.id).filter((id) => id !== DEMO_PUCK_CODE && id !== deviceId);
      let found = deviceId && deviceId !== DEMO_PUCK_CODE ? await peekPuck(deviceId) : null;
      if (!found) {
        const hit = await findPuckOnWifi(known);
        if (hit) {
          setDevice(hit.id);
          found = hit.peek;
        }
      }
      if (cancelled) return;
      if (!found) router.replace('/setup');
      else setPeek(found);
    })();
    return () => {
      cancelled = true;
    };
    // decided once, when the screen opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
          <Button label={t('setup.chooseChange')} variant="quiet" onPress={() => router.replace('/setup')} disabled={busy} fullWidth />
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
