import { useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, StyleSheet, View } from 'react-native';
import { bluetoothErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { config } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import { puckOf } from '@/lib/rooms';
import {
  connectPuck,
  connectPuckByMac,
  deviceIdFromBleName,
  findPuck,
  isSetupCancelled,
  setupFailureCode,
  wakePuckBluetooth,
  type FoundPuck,
} from '@/services/puckSetup';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

type Status = 'searching' | 'found' | 'connecting' | 'connected' | 'idle';

export default function SetupBluetoothScreen() {
  const { t } = useTranslation();
  const { startDemo, device, connection, wakeBluetooth } = useApp();
  const { deviceId, bleMac, setDevice, setConnection, markDemo } = useSetup();
  // mode=wifi: opened from Settings to change only the puck's Wi-Fi
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const wifiHref = mode === 'wifi' ? '/setup/wifi?mode=wifi' : '/setup/wifi';
  const [status, setStatus] = useState<Status>('searching');
  const [foundName, setFoundName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPermission, setNeedsPermission] = useState(false);
  const attemptRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  const run = async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const attempt = ++attemptRef.current;
    setStatus('searching');
    setFoundName(null);
    setError(null);
    setNeedsPermission(false);

    try {
      // a puck that is already online has its Bluetooth off: ask it over Wi-Fi to switch it on, while we look for it
      const known = deviceId ?? (mode === 'wifi' && device.id !== 'none' ? puckOf(device) : null);
      if (known) void wakePuckBluetooth(known, controller.signal);
      if (known && connection === 'online' && known.toLowerCase() === puckOf(device).toLowerCase()) wakeBluetooth(); // and through the cloud
      // the QR code carries the puck's Bluetooth address: connect to it straight away, and only look for the
      // puck by name when it does not answer there
      let puck: FoundPuck | null = null;
      if (bleMac) {
        setStatus('connecting');
        puck = await connectPuckByMac(bleMac, controller.signal);
        if (attempt !== attemptRef.current || controller.signal.aborted) return;
        if (!puck) setStatus('searching');
      }
      if (!puck) {
        puck = await findPuck(deviceId, controller.signal);
        if (attempt !== attemptRef.current || controller.signal.aborted) return;
        setFoundName(puck.name);
        setStatus('found');
        haptic.tap();

        setStatus('connecting');
        const ownId = await connectPuck(puck, controller.signal);
        if (ownId) puck = { ...puck, name: `ThandaPuck-${ownId}` };
        if (attempt !== attemptRef.current || controller.signal.aborted) return;
      }
      setConnection(puck.id);
      // the puck's own id (from its Bluetooth name) is the one it uses on MQTT
      const realId = deviceIdFromBleName(puck.name);
      if (realId) setDevice(realId);
      setStatus('connected');
      haptic.confirm();
      await new Promise<void>((resolve) => setTimeout(resolve, 600));
      if (attempt === attemptRef.current && !controller.signal.aborted) {
        router.push(wifiHref);
      }
    } catch (setupError) {
      if (isSetupCancelled(setupError) || attempt !== attemptRef.current) return;
      setError(t(bluetoothErrorKey(setupError)));
      setNeedsPermission(setupFailureCode(setupError) === 'permission');
      setStatus('idle');
    }
  };

  /* eslint-disable react-hooks/set-state-in-effect -- starting the scan on mount intentionally resets the screen state */
  useEffect(() => {
    void run();
    return () => controllerRef.current?.abort();
    // once, when the screen opens: the puck's real id, learned on the way, must not start a second connection
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  const statusLabel =
    status === 'searching'
      ? t('setup.bluetoothSearching')
      : status === 'found' && foundName
        ? t('setup.bluetoothFound', { name: foundName })
        : status === 'connecting'
          ? t('setup.bluetoothConnecting')
          : status === 'connected'
            ? t('setup.bluetoothConnected')
            : '';

  return (
    <SetupScreen
      step={2}
      title={t('setup.bluetoothTitle')}
      body={t('setup.bluetoothBody')}
      footer={
        error ? (
          <View style={styles.footer}>
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
            {needsPermission ? (
              <Button
                label={t('setup.openSettings')}
                fullWidth
                onPress={() => void Linking.openSettings()}
              />
            ) : null}
            <Button
              label={t('setup.retry')}
              variant={needsPermission ? 'quiet' : undefined}
              fullWidth
              onPress={() => void run()}
            />
            <Button
              label={t('setup.useDemoMode')}
              variant="quiet"
              fullWidth
              onPress={() => {
                controllerRef.current?.abort();
                if (!config.useMock) {
                  // never pretend a setup worked: open the labelled demo instead
                  startDemo();
                  router.replace('/');
                  return;
                }
                markDemo();
                setConnection(deviceId ?? 'DEMO-PUCK');
                router.push(wifiHref);
              }}
            />
          </View>
        ) : status === 'connected' ? (
          // coming back to this page from the next one
          <Button label={t('setup.continue')} fullWidth onPress={() => router.push(wifiHref)} />
        ) : undefined
      }>
      <View style={styles.waiting}>
        <WaitingPulse label={statusLabel || undefined} />
        {statusLabel ? (
          <T variant="body" tone="muted" style={styles.status}>
            {statusLabel}
          </T>
        ) : null}
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxl },
  status: { textAlign: 'center' },
  footer: { gap: spacing.sm },
});
