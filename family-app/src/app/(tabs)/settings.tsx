import Constants from 'expo-constants';
import { useEffect, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { puckView } from '@/lib/liveState';
import { useNow } from '@/lib/useNow';
import { DEMO_HREF, LINK_HREF, SETUP_AGAIN_HREF, WIFI_HREF } from '@/lib/routes';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { PuckQrCode } from '@/components/setup/PuckQrCode';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Toggle } from '@/components/ui/Toggle';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';

const APP_VERSION = Constants.expoConfig?.version ?? '1.0.0';

const olderThan = (fw: string | undefined, major: number, minor: number) => {
  const [a, b] = (fw ?? '').split('.').map(Number);
  return a < major || (a === major && b < minor);
};

const UNIT_OPTIONS = [
  { value: 'celsius', label: '°C' },
  { value: 'fahrenheit', label: '°F' },
] as const;

const THEME_OPTIONS = [
  { value: 'light', labelKey: 'settings.themeLight' },
  { value: 'dark', labelKey: 'settings.themeDark' },
] as const;

const LANGUAGE_OPTIONS = [
  { value: 'english', label: 'English' },
  { value: 'hindi', label: 'हिन्दी' },
  { value: 'tamil', label: 'தமிழ்' },
] as const;

export default function SettingsScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const {
    device,
    telemetry,
    connection,
    puckLink,
    settings,
    totalCredits,
    activeGridHelp,
    updateSettings,
    triggerGridRequest,
    completeActiveGridHelp,
    signOut,
    resetLearning,
  } = useApp();
  // forgetting what the puck learned needs a second tap within 5 s: it cannot be undone
  const [forgetArmed, setForgetArmed] = useState(false);
  useEffect(() => {
    if (!forgetArmed) return;
    const timer = setTimeout(() => setForgetArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [forgetArmed]);
  const { t } = useTranslation();
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDeviceId, setQrDeviceId] = useState(device.id);
  // Demo and test tools stay out of a family's way: tap the version line 7 times to show them.
  const [devTools, setDevTools] = useState(false);
  const taps = useRef(0);

  const now = useNow(5_000);
  const online = !settings.mockMode && (connection === 'online' || puckView(false, telemetry, connection, now) === 'saved');

  return (
    <Screen scroll>
      <T variant="title">{t('settings.title')}</T>

      <View style={styles.section}>
        <View style={styles.card}>
          <Pressable
            onPress={() => {
              haptic.tap();
              router.push('/grid-requests');
            }}
            accessibilityRole="button"
            accessibilityLabel={t('placeholders.gridRequestsTitle')}
            style={styles.row}>
            <View style={styles.rowText}>
              <T variant="body">{t('placeholders.gridRequestsTitle')}</T>
              <T variant="caption" tone="muted">
                {t('placeholders.gridRequestsNote')}
              </T>
            </View>
            <View style={styles.rowRight}>
              <T variant="caption" tone="blue">
                {totalCredits}
              </T>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </View>
          </Pressable>
          <Pressable
            onPress={() => {
              haptic.tap();
              router.push('/rooms');
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.rooms')}
            style={[styles.row, styles.rowDivider]}>
            <T variant="body">{t('settings.rooms')}</T>
            <View style={styles.rowRight}>
              <T variant="caption" tone="muted">
                {device.room}
              </T>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </View>
          </Pressable>
          <Pressable
            onPress={() => {
              haptic.tap();
              // a puck with older firmware keeps no list: its Wi-Fi is changed over Bluetooth
              router.push(!settings.mockMode && olderThan(telemetry.firmware, 1, 5) ? '/setup/bluetooth?mode=wifi' : WIFI_HREF);
            }}
            accessibilityRole="button"
            accessibilityLabel={t('wifi.title')}
            style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowText}>
              <T variant="body">{t('wifi.title')}</T>
              <T variant="caption" tone="muted">
                {t('wifi.settingsNote')}
              </T>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.card}>
          <View style={styles.stackRow}>
            <T variant="body">{t('settings.language')}</T>
            <SegmentedControl
              options={LANGUAGE_OPTIONS}
              value={settings.language}
              onChange={(language) => updateSettings({ language })}
              accessibilityLabel={t('settings.chooseLanguage')}
            />
          </View>
          <View style={[styles.stackRow, styles.rowDivider]}>
            <T variant="body">{t('settings.saathiTalk')}</T>
            <SegmentedControl
              options={[
                { value: 'mix', label: t('settings.talkMix') },
                { value: 'pure', label: t('settings.talkPure') },
              ]}
              value={settings.talkStyle ?? 'mix'}
              onChange={(talkStyle) => updateSettings({ talkStyle })}
              accessibilityLabel={t('settings.saathiTalk')}
            />
            <T variant="caption" tone="muted">
              {(settings.talkStyle ?? 'mix') === 'pure' ? t('settings.talkPureExample') : t('settings.talkMixExample')}
            </T>
          </View>
          <View style={[styles.row, styles.rowDivider]}>
            <T variant="body">{t('settings.notifications')}</T>
            <Toggle
              value={settings.notifications}
              onValueChange={(value) => {
                haptic.tap();
                updateSettings({ notifications: value });
              }}
              accessibilityLabel={t('settings.notifications')}
            />
          </View>
          <View style={[styles.row, styles.rowDivider]}>
            <T variant="body">{t('settings.theme')}</T>
            <View style={styles.unitControl}>
              <SegmentedControl
                options={THEME_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
                value={settings.theme === 'dark' ? 'dark' : 'light'}
                onChange={(theme) => {
                  haptic.tap();
                  updateSettings({ theme });
                }}
                accessibilityLabel={t('settings.theme')}
              />
            </View>
          </View>
          <View style={[styles.row, styles.rowDivider]}>
            <T variant="body" style={styles.rowLabel}>{t('settings.temperatureUnit')}</T>
            <View style={styles.unitControl}>
              <SegmentedControl
                options={UNIT_OPTIONS}
                value={settings.unit}
                onChange={(unit) => updateSettings({ unit })}
                accessibilityLabel={t('settings.temperatureUnit')}
              />
            </View>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          {t('settings.puckStatus')}
        </T>
        <View style={styles.card}>
          <View style={styles.row}>
            <T variant="body">{t('settings.connection')}</T>
            <T variant="body" tone={online ? 'blue' : 'muted'}>
              {settings.mockMode ? t('home.demoBadge') : online ? t(puckLink ? `home.link_${puckLink}` : 'common.online') : t('common.offline')}
            </T>
          </View>
          <View style={[styles.row, styles.rowDivider]}>
            <T variant="body">{t('settings.firmware')}</T>
            <T variant="body" tone="muted">
              {telemetry.firmware ?? device.firmwareVersion}
            </T>
          </View>
          {telemetry.sensor ? (
            <View style={[styles.row, styles.rowDivider]}>
              <T variant="body">Sensor</T>
              <T variant="body" tone="muted">
                {telemetry.sensor}
              </T>
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          {t('settings.puckConnection')}
        </T>
        <View style={styles.card}>
          <Pressable
            onPress={() => {
              haptic.tap();
              router.push(SETUP_AGAIN_HREF);
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.setupAgain')}
            style={styles.row}>
            <T variant="body">{t('settings.setupAgain')}</T>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
          <Pressable
            onPress={() => {
              haptic.tap();
              // apps cannot switch Bluetooth on or off themselves; open the phone's own Bluetooth page
              if (Platform.OS === 'android') {
                void Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => Linking.openSettings());
              } else {
                void Linking.openSettings();
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.phoneBluetooth')}
            style={[styles.row, styles.rowDivider]}>
            <T variant="body">{t('settings.phoneBluetooth')}</T>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
        </View>
        <T variant="caption" tone="faint" style={styles.sectionLabel}>
          {t('settings.puckBluetoothHint')}
        </T>
      </View>

      {/* one tap: the puck shows its rules on the real AC in about a minute (marked TEST there) */}
      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          {t('settings.checkPuck')}
        </T>
        <View style={styles.card}>
          <Pressable
            onPress={() => {
              haptic.tap();
              router.push(DEMO_HREF);
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.quickDemo')}
            style={styles.row}>
            <View style={styles.rowText}>
              <T variant="body">{t('settings.quickDemo')}</T>
              <T variant="caption" tone="muted">
                {t('settings.quickDemoNote')}
              </T>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
          {typeof telemetry.learnN === 'number' ? (
            <Pressable
              disabled={!telemetry.learnN}
              onPress={() => {
                haptic.tap();
                if (forgetArmed) resetLearning();
                setForgetArmed(!forgetArmed);
              }}
              accessibilityRole="button"
              accessibilityState={{ disabled: !telemetry.learnN }}
              accessibilityLabel={t('settings.learnTitle')}
              style={[styles.row, styles.rowDivider]}>
              <View style={styles.rowText}>
                <T variant="body">{t('settings.learnTitle')}</T>
                <T variant="caption" tone={forgetArmed ? 'peach' : 'muted'}>
                  {telemetry.learnN === 0
                    ? t('settings.learnNone')
                    : forgetArmed
                      ? t('settings.learnConfirm')
                      : t('settings.learnForget', { count: telemetry.learnN })}
                </T>
              </View>
            </Pressable>
          ) : null}
          {typeof telemetry.learnN === 'number' ? (
            <View style={[styles.row, styles.rowDivider]}>
              <View style={styles.rowText}>
                <T variant="body">{t('settings.cloudTitle')}</T>
                <T variant="caption" tone="muted">
                  {settings.cloudComfort === false
                    ? t('settings.cloudOff')
                    : telemetry.profN
                      ? t('settings.cloudInUse', { count: telemetry.profN })
                      : t('settings.cloudWaiting')}
                </T>
              </View>
              <Toggle
                value={settings.cloudComfort !== false}
                onValueChange={(value) => {
                  haptic.tap();
                  updateSettings({ cloudComfort: value });
                }}
                accessibilityLabel={t('settings.cloudTitle')}
              />
            </View>
          ) : null}
        </View>
      </View>

      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          {t('settings.privacy')}
        </T>
        <View style={[styles.card, styles.textCard]}>
          <T variant="body">{t('settings.privacySubtitle')}</T>
          <T variant="caption" tone="muted">
            {t('settings.privacyBody')}
          </T>
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.card}>
          {Platform.OS === 'web' || settings.mockMode ? null : (
            <Pressable
              onPress={() => {
                haptic.tap();
                router.push(LINK_HREF);
              }}
              accessibilityRole="button"
              accessibilityLabel={t('link.title')}
              style={styles.row}>
              <View style={styles.rowText}>
                <T variant="body">{t('link.title')}</T>
                <T variant="caption" tone="muted">
                  {t('link.settingsNote')}
                </T>
              </View>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </Pressable>
          )}
          <Pressable
            onPress={() => {
              haptic.tap();
              signOut();
            }}
            accessibilityRole="button"
            accessibilityLabel={t('settings.signOut')}
            style={[styles.row, Platform.OS === 'web' || settings.mockMode ? null : styles.rowDivider]}>
            <T variant="body" tone="peach">
              {t('settings.signOut')}
            </T>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
        </View>
      </View>

      {devTools ? (
        <View style={styles.section}>
          <T variant="caption" tone="muted" style={styles.sectionLabel}>
            {t('settings.devOn')}
          </T>
          <View style={styles.card}>
            <View style={styles.row}>
              <View style={styles.rowText}>
                <T variant="body">Demo puck</T>
                <T variant="caption" tone="muted">
                  Simulated puck and Bluetooth setup, labelled Demo on Home
                </T>
              </View>
              <Toggle
                value={settings.mockMode}
                onValueChange={(value) => {
                  haptic.tap();
                  updateSettings({ mockMode: value });
                }}
                accessibilityLabel="Demo puck"
              />
            </View>
            <Pressable
              onPress={() => {
                haptic.tap();
                setQrDeviceId(device.id);
                setQrOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel="Puck QR code"
              style={[styles.row, styles.rowDivider]}>
              <View style={styles.rowText}>
                <T variant="body">Puck QR code</T>
                <T variant="caption" tone="muted">
                  Print the setup code for an ESP32
                </T>
              </View>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </Pressable>
            <Pressable
              onPress={() => {
                haptic.tap();
                router.push('/setup/choose' as Href); // keep this Wi-Fi or change it: asked first
              }}
              accessibilityRole="button"
              accessibilityLabel="Set up a puck"
              style={[styles.row, styles.rowDivider]}>
              <T variant="body">Set up a puck</T>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </Pressable>
            {settings.mockMode ? (
              <Pressable
                onPress={() => {
                  haptic.confirm();
                  triggerGridRequest();
                  router.navigate('/');
                }}
                accessibilityRole="button"
                accessibilityLabel="Trigger grid request"
                style={[styles.row, styles.rowDivider]}>
                <T variant="body">Trigger a demo grid request</T>
                <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
              </Pressable>
            ) : null}
            {activeGridHelp ? (
              <Pressable
                onPress={() => {
                  haptic.confirm();
                  completeActiveGridHelp();
                }}
                accessibilityRole="button"
                accessibilityLabel="Complete active grid help"
                style={[styles.row, styles.rowDivider]}>
                <T variant="body">Complete active grid help</T>
                <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <Pressable
        onPress={() => {
          taps.current += 1;
          if (taps.current >= 7) {
            haptic.confirm();
            setDevTools((v) => !v);
            taps.current = 0;
          }
        }}
        accessibilityRole="text"
        style={styles.version}>
        <T variant="caption" tone="faint">
          {t('settings.version', { v: APP_VERSION })}
        </T>
      </Pressable>

      <BottomSheet visible={qrOpen} onClose={() => setQrOpen(false)} title="Puck QR code">
        <View style={styles.qrSheet}>
          <TextField
            label="Device ID"
            placeholder="TGPUCK-01"
            value={qrDeviceId}
            onChangeText={setQrDeviceId}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <PuckQrCode deviceId={qrDeviceId} />
        </View>
      </BottomSheet>
    </Screen>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.xs },
  sectionLabel: { paddingHorizontal: spacing.xs },
  card: {
    backgroundColor: colors.creamLight,
    borderRadius: radii.section,
    paddingHorizontal: spacing.lg,
  },
  textCard: { paddingVertical: spacing.md, gap: spacing.xs },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  stackRow: { paddingVertical: spacing.md, gap: spacing.sm },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.ink08,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  rowLabel: { flexShrink: 1 },
  unitControl: {
    flexShrink: 0,
    width: 120,
  },
  version: { alignItems: 'center', paddingVertical: spacing.xl, minHeight: 44 },
  qrSheet: {
    gap: spacing.lg,
    paddingBottom: spacing.md,
  },
});
