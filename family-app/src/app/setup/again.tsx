import { useEffect, useState } from 'react';
import { router, useLocalSearchParams, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { puckSetupOverWifi } from '@/services/puckSetup';
import { hasPuckKey, loadPuckKeys } from '@/services/puckKeys';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

// "Set up the puck again". A puck that is already online on Wi-Fi is set up over Wi-Fi: no Bluetooth and no Wi-Fi
// step, straight to the AC remote. Only a puck that does not answer goes through the full setup from the QR code.
// A phone not paired with the puck yet (no pairing key, firmware 0.9.2+) pairs first with a press on the AC remote.
export default function SetupAgainScreen() {
  const { t } = useTranslation();
  const { device, connection, flags, telemetry } = useApp();
  const { setDevice, setConnection } = useSetup();
  const [online, setOnline] = useState(false);
  // teach=keep: add temperatures to a taught remote without losing the ones already stored
  const { teach } = useLocalSearchParams<{ teach?: string }>();

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const known = flags.setupDone && device.id !== 'none' && connection === 'online';
      await loadPuckKeys();
      if (cancelled) return;
      // firmware 0.9.2 and later hand out a pairing key; older pucks take plain requests and have none to give
      const [maj, min, pat] = String(telemetry.firmware ?? '0').split('.').map((n) => Number(n) || 0);
      const givesKey = maj > 0 || min > 9 || (min === 9 && pat >= 2);
      if (known && givesKey && !hasPuckKey(device.id)) {
        setDevice(device.id);
        router.replace((teach === 'keep' ? '/setup/pair?teach=keep' : '/setup/pair') as Href);
        return;
      }
      const link = known ? await puckSetupOverWifi(device.id) : null;
      if (cancelled) return;
      if (!link) {
        router.replace('/setup');
        return;
      }
      setDevice(device.id);
      setConnection(link);
      setOnline(true);
      await new Promise<void>((resolve) => setTimeout(resolve, 700));
      if (!cancelled) router.replace(teach === 'keep' ? '/setup/remote?teach=keep' : '/setup/remote');
    })();
    return () => {
      cancelled = true;
    };
    // decided once, when the screen opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const label = t(online ? 'setup.againOnline' : 'setup.againChecking');
  return (
    <SetupScreen step={4} title={t('setup.title')} body={label} onBack={() => router.back()}>
      <View style={styles.waiting}>
        <WaitingPulse label={label} />
        <T variant="body" tone="muted" style={styles.status}>
          {label}
        </T>
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxl },
  status: { textAlign: 'center' },
});
