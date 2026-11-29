import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { wifiErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { PressableScale } from '@/components/ui/PressableScale';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { isSetupCancelled, provisionWifi, setupFailureCode } from '@/services/puckSetup';
import { useSetup } from '@/state/SetupProvider';
import { colors, radii, spacing } from '@/theme';

const NETWORKS: string[] = ['Home Wi-Fi', 'Study 2.4G', 'Guest'];

export default function SetupWifiScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, wifiSsid, wifiPassword, setWifi } = useSetup();
  const existingIsCustom = Boolean(wifiSsid && !NETWORKS.includes(wifiSsid));
  const [selected, setSelected] = useState(
    existingIsCustom ? NETWORKS[0] : (wifiSsid ?? NETWORKS[0]),
  );
  const [custom, setCustom] = useState(existingIsCustom);
  const [customName, setCustomName] = useState(existingIsCustom ? (wifiSsid ?? '') : '');
  const [password, setPassword] = useState(wifiPassword ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => () => controllerRef.current?.abort(), []);

  const submit = async () => {
    const ssid = (custom ? customName : selected).trim();
    if (!ssid) {
      setError(t('setup.wifiErrorName'));
      return;
    }
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      await provisionWifi(bleDeviceId ?? deviceId ?? '', ssid, password, controller.signal);
      setWifi(ssid, password);
      haptic.confirm();
      router.push('/setup/remote');
    } catch (setupError) {
      if (!isSetupCancelled(setupError)) {
        const code = setupFailureCode(setupError);
        const detail = code ?? (setupError instanceof Error ? setupError.message : 'unknown');
        const base = t(wifiErrorKey(setupError));
        setError(code === 'password' ? base : `${base} (${detail})`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <SetupScreen
      step={3}
      title={t('setup.wifiTitle')}
      body={t('setup.wifiBody')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {error}
            </T>
          ) : null}
          <Button
            label={busy ? t('setup.wifiConnecting') : t('setup.wifiConnect')}
            onPress={() => void submit()}
            disabled={busy}
            fullWidth
          />
          <T variant="caption" tone="muted" style={styles.privacy}>
            {t('setup.wifiPrivacy')}
          </T>
        </View>
      }>
      <View>
        <T variant="caption" tone="muted" style={styles.fieldLabel}>
          {t('setup.wifiNetworkLabel')}
        </T>
        <View style={styles.chips}>
          {NETWORKS.map((network) => (
            <PressableScale
              key={network}
              onPress={() => {
                setSelected(network);
                setCustom(false);
                haptic.tap();
              }}
              accessibilityLabel={network}
              accessibilityState={{ selected: !custom && selected === network }}
              style={[
                styles.chip,
                !custom && selected === network && styles.chipSelected,
              ]}>
              <T variant="caption" tone={!custom && selected === network ? 'blue' : 'muted'}>
                {network}
              </T>
            </PressableScale>
          ))}
          <PressableScale
            onPress={() => {
              setCustom(true);
              haptic.tap();
            }}
            accessibilityLabel={t('setup.wifiOther')}
            accessibilityState={{ selected: custom }}
            style={[styles.chip, custom && styles.chipSelected]}>
            <T variant="caption" tone={custom ? 'blue' : 'muted'}>
              {t('setup.wifiOther')}
            </T>
          </PressableScale>
        </View>
      </View>

      {custom ? (
        <TextField
          label={t('setup.wifiOtherLabel')}
          placeholder={t('setup.wifiOtherPlaceholder')}
          value={customName}
          onChangeText={setCustomName}
          autoCorrect={false}
          returnKeyType="next"
        />
      ) : null}

      <View>
        <TextField
          label={t('setup.wifiPasswordLabel')}
          placeholder={t('setup.wifiPasswordPlaceholder')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          textContentType="none"
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="done"
          onSubmitEditing={() => void submit()}
        />
        <PressableScale
          onPress={() => setShowPassword((visible) => !visible)}
          accessibilityLabel={showPassword ? t('setup.wifiHide') : t('setup.wifiShow')}
          hitSlop={8}
          style={styles.showPassword}>
          <T variant="caption" tone="blue">
            {showPassword ? t('setup.wifiHide') : t('setup.wifiShow')}
          </T>
        </PressableScale>
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  fieldLabel: { marginBottom: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.blueSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  showPassword: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  footer: { gap: spacing.sm },
  privacy: { textAlign: 'center' },
});
