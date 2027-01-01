import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Lock } from 'lucide-react-native';
import { Platform, StyleSheet, View } from 'react-native';
import { wifiErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { PressableScale } from '@/components/ui/PressableScale';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation, type TranslationKey } from '@/i18n';
import { config } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import {
  disconnectPuck,
  isSetupCancelled,
  provisionWifi,
  puckWifiStatus,
  scanWifi,
  setupFailureCode,
  type WifiNetwork,
} from '@/services/puckSetup';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';

type Way = 'home' | 'scan' | 'hotspot';
type ScanState = 'idle' | 'scanning' | 'done' | 'failed';

const WAYS: { value: Way; label: TranslationKey }[] = [
  { value: 'home', label: 'setup.wifiHome' },
  { value: 'scan', label: 'setup.wifiAvailable' },
  { value: 'hotspot', label: 'setup.wifiHotspot' },
];

function signalKey(rssi: number): TranslationKey {
  if (rssi >= -60) return 'setup.wifiSignalStrong';
  if (rssi >= -72) return 'setup.wifiSignalGood';
  return 'setup.wifiSignalWeak';
}

export default function SetupWifiScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, wifiSsid, wifiPassword, setWifi } = useSetup();
  const { device, renameDevice, selectDevice, updateSettings, notePuckStarting } = useApp();
  const puckId = bleDeviceId ?? deviceId ?? '';
  const { mode } = useLocalSearchParams<{ mode?: string }>();

  const [way, setWay] = useState<Way>('home');
  const [homeName, setHomeName] = useState(wifiSsid ?? '');
  const [hotspotName, setHotspotName] = useState('');
  const [networks, setNetworks] = useState<WifiNetwork[]>([]);
  const [scanState, setScanState] = useState<ScanState>('idle');
  const [picked, setPicked] = useState<WifiNetwork | null>(null);
  const [password, setPassword] = useState(wifiPassword ?? '');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const scanRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      scanRef.current?.abort();
    },
    [],
  );

  // Setting up again: if the puck is already on Wi-Fi, this step is offered as done instead of asked again.
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void puckWifiStatus(puckId, controller.signal)
      .then((status) => {
        if (!controller.signal.aborted && status?.connected && status.ssid) setCurrent(status.ssid);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [puckId]);

  const scan = useCallback(async () => {
    scanRef.current?.abort();
    const controller = new AbortController();
    scanRef.current = controller;
    setScanState('scanning');
    setPicked(null);
    try {
      const found = await scanWifi(puckId, controller.signal);
      if (controller.signal.aborted) return;
      setNetworks(found);
      setScanState('done');
    } catch (scanError) {
      if (!isSetupCancelled(scanError)) setScanState('failed');
    }
  }, [puckId]);

  const chooseWay = (next: Way) => {
    setWay(next);
    setError(null);
    haptic.tap();
    if (next === 'scan' && scanState === 'idle') void scan();
  };

  const ssid = (
    way === 'home' ? homeName : way === 'hotspot' ? hotspotName : (picked?.ssid ?? '')
  ).trim();
  const needsPassword = !(way === 'scan' && picked?.open);
  const showPasswordField = way !== 'scan' || (picked !== null && !picked.open);

  const submit = async (keep?: string) => {
    if (!keep && !ssid) {
      setError(t(way === 'scan' ? 'setup.wifiPick' : 'setup.wifiErrorName'));
      return;
    }
    const secret = needsPassword ? password : '';
    const controller = new AbortController();
    controllerRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      // keeping the Wi-Fi the puck is already on: nothing is sent, so nothing can fail
      if (keep) setWifi(keep, wifiPassword ?? '');
      else {
        await provisionWifi(puckId, ssid, secret, controller.signal, way === 'hotspot');
        setWifi(ssid, secret);
      }
      haptic.confirm();
      if (mode === 'wifi') {
        // only the Wi-Fi was changed: make the puck we just talked to the one Home shows (its id comes from its
        // Bluetooth name, e.g. TGPUCK-01), let go of Bluetooth so the puck goes online, and go home
        if (!config.useMock && Platform.OS !== 'web') updateSettings({ mockMode: false }); // a real puck was set up: leave the demo
        if (deviceId) {
          renameDevice(deviceId, device.room);
          selectDevice(deviceId);
        }
        notePuckStarting();
        void disconnectPuck(bleDeviceId);
        router.replace('/');
      } else {
        router.push('/setup/remote');
      }
    } catch (setupError) {
      if (!isSetupCancelled(setupError)) {
        const code = setupFailureCode(setupError);
        const base = t(wifiErrorKey(setupError));
        const plain = code === 'password' || code === 'ssid' || code === 'join';
        const detail = code ?? (setupError instanceof Error ? setupError.message : 'unknown');
        setError(plain ? base : `${base} (${detail})`);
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
          <T variant="caption" tone="muted" style={styles.center}>
            {t('setup.wifiNote24')}
          </T>
          <Button
            label={busy ? t('setup.wifiConnecting') : t('setup.wifiConnect')}
            variant={current ? 'quiet' : 'blue'}
            onPress={() => void submit()}
            disabled={busy || (way === 'scan' && scanState === 'scanning')}
            fullWidth
          />
          <T variant="caption" tone="muted" style={styles.center}>
            {t('setup.wifiPrivacy')}
          </T>
        </View>
      }>
      {/* first on the page: most families keep the Wi-Fi the puck is on already */}
      {current ? (
        <View style={styles.keep}>
          <T variant="caption" tone="blue" accessibilityLiveRegion="polite">
            {t('setup.wifiAlready', { name: current })}
          </T>
          <Button
            label={t('setup.wifiKeep')}
            onPress={() => void submit(current)}
            disabled={busy}
            fullWidth
          />
        </View>
      ) : null}
      <View>
        <T variant="caption" tone="muted" style={styles.fieldLabel}>
          {t('setup.wifiNetworkLabel')}
        </T>
        <View style={styles.chips}>
          {WAYS.map((option) => {
            const selected = way === option.value;
            return (
              <PressableScale
                key={option.value}
                onPress={() => chooseWay(option.value)}
                accessibilityRole="radio"
                accessibilityLabel={t(option.label)}
                accessibilityState={{ selected }}
                style={[styles.chip, selected && styles.chipSelected]}>
                <T variant="caption" tone={selected ? 'blue' : 'muted'}>
                  {t(option.label)}
                </T>
              </PressableScale>
            );
          })}
        </View>
      </View>

      {way === 'home' ? (
        <TextField
          label={t('setup.wifiHomeLabel')}
          placeholder={t('setup.wifiHomePlaceholder')}
          value={homeName}
          onChangeText={setHomeName}
          autoCorrect={false}
          returnKeyType="next"
        />
      ) : null}

      {way === 'hotspot' ? (
        <TextField
          label={t('setup.wifiHotspotLabel')}
          placeholder={t('setup.wifiHotspotPlaceholder')}
          hint={t('setup.wifiHotspotHint')}
          value={hotspotName}
          onChangeText={setHotspotName}
          autoCorrect={false}
          returnKeyType="next"
        />
      ) : null}

      {way === 'scan' ? (
        <View style={styles.list}>
          {scanState === 'scanning' ? (
            <T variant="body" tone="muted" accessibilityLiveRegion="polite">
              {t('setup.wifiScanning')}
            </T>
          ) : null}
          {scanState === 'failed' ? (
            <T variant="caption" tone="peach">
              {t('setup.wifiScanFailed')}
            </T>
          ) : null}
          {scanState === 'done' && networks.length === 0 ? (
            <T variant="caption" tone="muted">
              {t('setup.wifiScanEmpty')}
            </T>
          ) : null}
          {scanState === 'done'
            ? networks.map((network) => {
                const selected = picked?.ssid === network.ssid;
                return (
                  <PressableScale
                    key={network.ssid}
                    onPress={() => {
                      setPicked(network);
                      setError(null);
                      haptic.tap();
                    }}
                    accessibilityRole="radio"
                    accessibilityLabel={`${network.ssid}, ${t(signalKey(network.rssi))}`}
                    accessibilityState={{ selected }}
                    style={[styles.network, selected && styles.networkSelected]}>
                    <View style={styles.networkRow}>
                      <View style={styles.networkText}>
                        <T variant="body" numberOfLines={1}>
                          {network.ssid}
                        </T>
                        <T variant="caption" tone="muted">
                          {t(signalKey(network.rssi))}
                          {network.open ? ` · ${t('setup.wifiOpen')}` : ''}
                        </T>
                      </View>
                      {network.open ? null : (
                        <Lock size={16} strokeWidth={1.75} color={colors.ink40} />
                      )}
                    </View>
                  </PressableScale>
                );
              })
            : null}
          {scanState === 'done' || scanState === 'failed' ? (
            <Button label={t('setup.wifiScanAgain')} variant="quiet" onPress={() => void scan()} />
          ) : null}
        </View>
      ) : null}

      {showPasswordField ? (
        <View>
          <TextField
            label={t(way === 'hotspot' ? 'setup.wifiHotspotPassword' : 'setup.wifiPasswordLabel')}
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
      ) : null}
    </SetupScreen>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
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
  list: { gap: spacing.xs },
  network: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.blueSoft,
    backgroundColor: colors.creamLight,
  },
  networkSelected: { borderColor: colors.blue, backgroundColor: colors.blueSoft },
  networkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  networkText: { flex: 1, gap: 2 },
  showPassword: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  keep: { gap: spacing.sm, marginBottom: spacing.sm },
  footer: { gap: spacing.sm },
  center: { textAlign: 'center' },
});
