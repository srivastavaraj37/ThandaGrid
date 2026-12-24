import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { pairWithRemote, puckSetupOverWifi, setupFailureCode } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

// Pairs this phone with a puck that is already on Wi-Fi, using the family's AC remote: a press on the remote,
// pointed at the puck, proves someone is in the room, and the puck hands this phone its key. No Bluetooth.
export default function SetupPairScreen() {
  const { t } = useTranslation();
  const { deviceId, setConnection } = useSetup();
  const { teach } = useLocalSearchParams<{ teach?: string }>();
  const [state, setState] = useState<'waiting' | 'done' | 'failed'>('waiting');
  const [error, setError] = useState<string | null>(null);
  const ctrlRef = useRef<AbortController | null>(null);

  const run = useCallback(async () => {
    if (!deviceId) return;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    setState('waiting');
    setError(null);
    try {
      await pairWithRemote(deviceId, ctrl.signal);
      if (ctrl.signal.aborted) return;
      haptic.confirm();
      setState('done');
      const link = await puckSetupOverWifi(deviceId);
      if (ctrl.signal.aborted) return;
      if (!link) throw new Error('network');
      setConnection(link);
      await new Promise((r) => setTimeout(r, 700));
      if (!ctrl.signal.aborted) router.replace(teach === 'keep' ? '/setup/remote?teach=keep' : '/setup/remote');
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const code = setupFailureCode(err);
      setError(t(code === 'timeout' ? 'setup.pairNoPress' : code === 'failed' ? 'setup.pairBusy' : 'setup.keepSameWifi'));
      setState('failed');
    }
  }, [deviceId, setConnection, teach, t]);

  useEffect(() => {
    const start = setTimeout(() => void run(), 0);
    return () => {
      clearTimeout(start);
      ctrlRef.current?.abort();
    };
  }, [run]);

  const label = state === 'done' ? t('setup.pairDone') : t('setup.pairWaiting');
  return (
    <SetupScreen
      step={3}
      title={t('setup.pairTitle')}
      body={t('setup.pairBody')}
      footer={
        state === 'failed' ? (
          <View style={styles.footer}>
            {error ? (
              <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
                {error}
              </T>
            ) : null}
            <Button label={t('setup.pairAgain')} onPress={() => void run()} fullWidth />
            <Button label={t('setup.pairUseBluetooth')} variant="quiet" onPress={() => router.replace('/setup/bluetooth')} fullWidth />
          </View>
        ) : undefined
      }>
      {state !== 'failed' ? (
        <View style={styles.waiting}>
          <WaitingPulse label={label} />
          <T variant="body" tone="muted" style={styles.status}>
            {label}
          </T>
        </View>
      ) : null}
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxl },
  status: { textAlign: 'center' },
  footer: { gap: spacing.sm },
});
