import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { testErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { isSetupCancelled, sendTestCommand } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

export default function SetupTestScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, setTestPassed } = useSetup();
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<'sending' | 'question' | 'failed'>('sending');
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  /* eslint-disable react-hooks/set-state-in-effect -- retrying the test intentionally resets the screen state */
  useEffect(() => {
    const controller = new AbortController();
    controllerRef.current = controller;
    setPhase('sending');
    setError(null);

    void (async () => {
      try {
        await sendTestCommand(bleDeviceId ?? deviceId ?? '', controller.signal);
        if (controller.signal.aborted) return;
        setPhase('question');
        haptic.tap();
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setError(t(testErrorKey()));
        setPhase('failed');
      }
    })();

    return () => controller.abort();
  }, [attempt, deviceId, bleDeviceId, setTestPassed, t]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const footer =
    phase === 'question' ? (
      <View style={styles.actions}>
        <View style={styles.action}>
          <Button
            label={t('setup.testYes')}
            fullWidth
            onPress={() => {
              setTestPassed(true);
              haptic.confirm();
              router.push('/setup/name');
            }}
          />
        </View>
        <View style={styles.action}>
          <Button
            label={t('setup.testNo')}
            variant="quiet"
            fullWidth
            onPress={() => {
              setPhase('failed');
              setError(t('setup.testNoHint'));
            }}
          />
        </View>
      </View>
    ) : phase === 'failed' ? (
      <View style={styles.footer}>
        {error ? (
          <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
            {error}
          </T>
        ) : null}
        <Button
          label={t('setup.retry')}
          fullWidth
          onPress={() => setAttempt((value) => value + 1)}
        />
      </View>
    ) : undefined;

  return (
    <SetupScreen
      step={5}
      title={t('setup.testTitle')}
      body={phase === 'question' ? t('setup.testQuestion') : t('setup.testBody')}
      footer={footer}>
      <View style={styles.statusBlock}>
        <T variant="body" tone="muted">
          {phase === 'sending'
            ? t('setup.testSending')
            : phase === 'question'
              ? t('setup.testSent')
              : t('setup.testFailed')}
        </T>
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  statusBlock: { paddingTop: spacing.lg },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
  footer: { gap: spacing.sm },
});
