import Constants from 'expo-constants';
import { useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { Bell, ChevronRight, Disc3, DoorOpen, Languages, LogOut, MessageCircle, Monitor, Moon, ShieldCheck, Thermometer, Wifi, Zap } from 'lucide-react-native';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { puckView } from '@/lib/liveState';
import { useNow } from '@/lib/useNow';
import { LINK_HREF, PUCK_HREF, WIFI_HREF } from '@/lib/routes';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { PuckQrCode } from '@/components/setup/PuckQrCode';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { ChoiceSheet } from '@/components/ui/ChoiceSheet';
import { ListGroup, ListRow } from '@/components/ui/List';
import { Toggle } from '@/components/ui/Toggle';
import { Logo } from '@/components/ui/Logo';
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

const labelOf = (options: readonly { value: string; label: string }[], value: string) => options.find((o) => o.value === value)?.label;

export default function SettingsScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const {
    device,
    telemetry,
    connection,
    settings,
    totalCredits,
    activeGridHelp,
    updateSettings,
    triggerGridRequest,
    completeActiveGridHelp,
    signOut,
  } = useApp();
  const { t } = useTranslation();
  const [choice, setChoice] = useState<'language' | 'talk' | 'theme' | 'unit' | null>(null);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDeviceId, setQrDeviceId] = useState(device.id);
  // Demo and test tools stay out of a family's way: tap the version line 7 times to show them.
  const [devTools, setDevTools] = useState(false);
  const taps = useRef(0);

  const now = useNow(5_000);
  const online = !settings.mockMode && (connection === 'online' || puckView(false, telemetry, connection, now) === 'saved');

  return (
    <Screen scroll>
      <View style={styles.page}>
      <T variant="title">{t('settings.title')}</T>

      <ListGroup title={t('settings.home')}>
        <ListRow Icon={DoorOpen} title={t('settings.rooms')} value={device.room} onPress={() => router.push('/rooms')} />
        <ListRow
          Icon={Disc3}
          title={t('settings.puck')}
          value={settings.mockMode ? t('home.demoBadge') : t(online ? 'common.online' : 'common.offline')}
          valueTone={online ? 'blue' : 'muted'}
          onPress={() => router.push(PUCK_HREF)}
        />
        <ListRow
          Icon={Wifi}
          title={t('wifi.title')}
          // a puck with older firmware keeps no list: its Wi-Fi is changed over Bluetooth
          onPress={() => router.push(!settings.mockMode && olderThan(telemetry.firmware, 1, 5) ? '/setup/bluetooth?mode=wifi' : WIFI_HREF)}
        />
        <ListRow Icon={Zap} title={t('placeholders.gridRequestsTitle')} value={String(totalCredits)} valueTone="blue" onPress={() => router.push('/grid-requests')} />
      </ListGroup>

      <ListGroup title={t('settings.app')}>
        <ListRow Icon={Languages} title={t('settings.language')} value={labelOf(LANGUAGE_OPTIONS, settings.language)} onPress={() => setChoice('language')} />
        <ListRow
          Icon={MessageCircle}
          title={t('settings.saathiTalk')}
          value={t((settings.talkStyle ?? 'mix') === 'pure' ? 'settings.talkPure' : 'settings.talkMix')}
          onPress={() => setChoice('talk')}
        />
        <ListRow
          Icon={Moon}
          title={t('settings.theme')}
          value={t(settings.theme === 'dark' ? 'settings.themeDark' : 'settings.themeLight')}
          onPress={() => setChoice('theme')}
        />
        <ListRow Icon={Thermometer} title={t('settings.temperatureUnit')} value={labelOf(UNIT_OPTIONS, settings.unit)} onPress={() => setChoice('unit')} />
        <ListRow
          Icon={Bell}
          title={t('settings.notifications')}
          right={
            <Toggle
              value={settings.notifications}
              onValueChange={(value) => {
                haptic.tap();
                updateSettings({ notifications: value });
              }}
              accessibilityLabel={t('settings.notifications')}
            />
          }
        />
      </ListGroup>

      <ListGroup title={t('settings.account')}>
        {Platform.OS === 'web' || settings.mockMode ? null : (
          <ListRow Icon={Monitor} title={t('link.title')} onPress={() => router.push(LINK_HREF)} />
        )}
        <ListRow Icon={ShieldCheck} title={t('settings.privacy')} onPress={() => setPrivacyOpen(true)} />
        <ListRow Icon={LogOut} title={t('settings.signOut')} titleTone="peach" opens={false} onPress={signOut} />
      </ListGroup>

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
        <Logo size={28} />
        <T variant="caption" tone="faint">
          {t('settings.version', { v: APP_VERSION })}
        </T>
      </Pressable>

      </View>

      <ChoiceSheet
        visible={choice === 'language'}
        title={t('settings.language')}
        options={LANGUAGE_OPTIONS}
        value={settings.language}
        onChoose={(language) => updateSettings({ language })}
        onClose={() => setChoice(null)}
      />
      <ChoiceSheet
        visible={choice === 'talk'}
        title={t('settings.saathiTalk')}
        options={[
          { value: 'mix', label: t('settings.talkMix'), note: t('settings.talkMixExample') },
          { value: 'pure', label: t('settings.talkPure'), note: t('settings.talkPureExample') },
        ]}
        value={settings.talkStyle ?? 'mix'}
        onChoose={(talkStyle) => updateSettings({ talkStyle })}
        onClose={() => setChoice(null)}
      />
      <ChoiceSheet
        visible={choice === 'theme'}
        title={t('settings.theme')}
        options={THEME_OPTIONS.map((o) => ({ value: o.value, label: t(o.labelKey) }))}
        value={settings.theme === 'dark' ? 'dark' : 'light'}
        onChoose={(theme) => updateSettings({ theme })}
        onClose={() => setChoice(null)}
      />
      <ChoiceSheet
        visible={choice === 'unit'}
        title={t('settings.temperatureUnit')}
        options={UNIT_OPTIONS}
        value={settings.unit}
        onChoose={(unit) => updateSettings({ unit })}
        onClose={() => setChoice(null)}
      />
      <BottomSheet visible={privacyOpen} onClose={() => setPrivacyOpen(false)} title={t('settings.privacySubtitle')} closeLabel={t('common.close')}>
        <T variant="body" tone="muted">
          {t('settings.privacyBody')}
        </T>
      </BottomSheet>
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
  page: { gap: spacing.lg },
  section: { gap: spacing.xs },
  sectionLabel: { paddingHorizontal: spacing.xs },
  card: {
    backgroundColor: colors.creamLight,
    borderRadius: radii.section,
    paddingHorizontal: spacing.lg,
  },
  row: {
    minHeight: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.ink08,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  version: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm, minHeight: 44 },
  qrSheet: {
    gap: spacing.lg,
    paddingBottom: spacing.md,
  },
});
