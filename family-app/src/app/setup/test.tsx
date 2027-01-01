import { useEffect, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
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

// The last check of setup: the puck sends one signal to the AC, exactly as the remote would, and the family says
// whether the AC reacted. Nothing is sent until they tap the button, and the check can always be skipped.
export default function SetupTestScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, setTestPassed } = useSetup();
  const [phase, setPhase] = useState<'ready' | 'sending' | 'question'>('ready');
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const send = async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setPhase('sending');
    setError(null);
    try {
      await sendTestCommand(bleDeviceId ?? deviceId ?? '', controller.signal);
      if (controller.signal.aborted) return;
      setPhase('question');
      haptic.tap();
    } catch (setupError) {
      if (isSetupCancelled(setupError) || controller.signal.aborted) return;
      setError(t(testErrorKey()));
      setPhase('ready');
    }
  };

  const next = (passed: boolean) => {
    controllerRef.current?.abort();
    setTestPassed(passed);
    haptic.confirm();
    router.push('/setup/ac' as Href);
  };

  return (
    <SetupScreen
      step={5}
      title={t('setup.testTitle')}
      body={phase === 'question' ? t('setup.testQuestion') : t('setup.testBody')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
          ) : null}
          {phase === 'question' ? (
            <>
              <Button label={t('setup.testYes')} fullWidth onPress={() => next(true)} />
              <Button
                label={t('setup.testNo')}
                variant="peach"
                fullWidth
                onPress={() => {
                  setError(t('setup.testNoHint'));
                  setPhase('ready');
                }}
              />
            </>
          ) : (
            <Button
              label={phase === 'sending' ? t('setup.testSending') : t('setup.testSend')}
              fullWidth
              disabled={phase === 'sending'}
              onPress={() => void send()}
            />
          )}
          <Button label={t('setup.testSkip')} variant="quiet" fullWidth onPress={() => next(false)} />
        </View>
      }>
      <View style={styles.statusBlock}>
        <T variant="body" tone="muted">
          {phase === 'question' ? t('setup.testSent') : t('setup.testHow')}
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
