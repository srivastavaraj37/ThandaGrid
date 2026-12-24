import { useEffect, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { QrScanner } from '@/components/setup/QrScanner';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { config } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import { DEMO_PUCK_CODE, parsePuckCode, puckMacFromCode } from '@/services/puckSetup';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

export default function SetupScanScreen() {
  const { t } = useTranslation();
  const { signOut, flags, accountState, accountRestored } = useApp();
  const { setDevice, markDemo } = useSetup();
  const [error, setError] = useState<string | null>(null);

  // Signing in brought this family's home back: no setup again, straight to Home.
  const restoredAtOpen = useRef(accountRestored);
  useEffect(() => {
    if (accountRestored !== restoredAtOpen.current) router.replace('/');
  }, [accountRestored]);
  const restoring = !flags.setupDone && accountState === 'loading';

  const continueWith = (id: string, mac: string | null = null) => {
    setDevice(id, mac);
    setError(null);
    haptic.confirm();
    router.push('/setup/choose' as Href); // an online puck: keep its Wi-Fi or change it, before any Bluetooth
  };

  const handleScanned = (data: string) => {
    const id = parsePuckCode(data);
    if (!id) {
      setError(t('setup.scanInvalid'));
      return false;
    }
    continueWith(id, puckMacFromCode(data));
    return true;
  };

  return (
    <SetupScreen
      step={1}
      title={restoring ? t('home.restoring') : t('setup.scanTitle')}
      body={restoring ? '' : t('setup.scanBody')}
      onBack={() => {
        if (flags.setupDone) {
          router.back(); // opened from Settings or Home
          return;
        }
        signOut();
        router.replace('/sign-in');
      }}
      footer={
        <View style={styles.footer}>
          {error ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
          ) : null}
          <Button
            label={t(config.useMock ? 'setup.useDemoCode' : 'setup.noQr')}
            variant="quiet"
            fullWidth
            onPress={() => {
              markDemo();
              continueWith(DEMO_PUCK_CODE);
            }}
          />
        </View>
      }>
      {restoring ? null : (
        <QrScanner
          onScanned={handleScanned}
          onError={(kind) => setError(t(kind === 'camera' ? 'setup.scanDenied' : 'setup.scanError'))}
        />
      )}
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  footer: { gap: spacing.sm },
});
