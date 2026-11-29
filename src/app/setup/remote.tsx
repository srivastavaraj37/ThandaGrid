import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { remoteErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { isSetupCancelled, waitForRemote } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

export default function SetupRemoteScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, setRemote } = useSetup();
  const [attempt, setAttempt] = useState(0);
  const [learned, setLearned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- retrying the remote walk intentionally resets the screen state */
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setLearned(false);
    setError(null);

    void (async () => {
      try {
        const code = await waitForRemote(bleDeviceId ?? deviceId ?? '', controller.signal);
        if (controller.signal.aborted) return;
        setRemote(code);
        setLearned(true);
        haptic.confirm();
        await new Promise<void>((resolve) => setTimeout(resolve, 700));
        if (!controller.signal.aborted) router.push('/setup/test');
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setError(t(remoteErrorKey(setupError)));
      }
    })();

    return () => controller.abort();
  }, [attempt, deviceId, bleDeviceId, setRemote, t]);
  /* eslint-enable react-hooks/set-state-in-effect */

  return (
    <SetupScreen
      step={4}
      title={t('setup.remoteTitle')}
      body={t('setup.remoteBody')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <>
              <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
                {error}
              </T>
              <Button
                label={t('setup.remoteTryAgain')}
                fullWidth
                onPress={() => setAttempt((value) => value + 1)}
              />
            </>
          ) : null}
          <Button
            label="Skip for now"
            variant="quiet"
            fullWidth
            onPress={() => {
              controllerRef.current?.abort();
              haptic.tap();
              setRemote('SKIPPED');
              router.push('/setup/test');
            }}
          />
        </View>
      }>
      <View style={styles.waiting}>
        <WaitingPulse tone="peach" label={learned ? t('setup.remoteLearned') : t('setup.remoteWaiting')} />
        <T variant="body" tone="muted" style={styles.status}>
          {learned ? t('setup.remoteLearned') : t('setup.remoteWaiting')}
        </T>
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxl },
  status: { textAlign: 'center' },
  footer: { gap: spacing.sm },
});
