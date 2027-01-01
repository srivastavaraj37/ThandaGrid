import { router } from 'expo-router';
import { Bluetooth, BrainCircuit, CloudCog, PlayCircle, RefreshCw, Signal, Thermometer } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Linking, Platform, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { PuckVersion } from '@/components/settings/PuckVersion';
import { BackButton } from '@/components/ui/BackButton';
import { ListGroup, ListRow } from '@/components/ui/List';
import { T } from '@/components/ui/T';
import { Toggle } from '@/components/ui/Toggle';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { puckView } from '@/lib/liveState';
import { DEMO_HREF, SETUP_AGAIN_HREF } from '@/lib/routes';
import { useNow } from '@/lib/useNow';
import { useApp } from '@/state/AppProvider';
import { spacing } from '@/theme';

/** The puck itself: how it is connected, what it has learned, a quick demo, and setting it up again. */
export default function PuckScreen() {
  const { t } = useTranslation();
  const { telemetry, connection, puckLink, settings, updateSettings, resetLearning } = useApp();
  const now = useNow(5_000);
  const online = !settings.mockMode && (connection === 'online' || puckView(false, telemetry, connection, now) === 'saved');
  // forgetting what the puck learned needs a second tap within 5 s: it cannot be undone
  const [forgetArmed, setForgetArmed] = useState(false);
  useEffect(() => {
    if (!forgetArmed) return;
    const timer = setTimeout(() => setForgetArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [forgetArmed]);
  const learns = typeof telemetry.learnN === 'number';

  return (
    <Screen scroll tabBar={false}>
      <BackButton />
      <View style={styles.page}>
        <T variant="title">{t('settings.puck')}</T>

        <ListGroup>
          <ListRow
            Icon={Signal}
            title={t('settings.connection')}
            value={settings.mockMode ? t('home.demoBadge') : online ? t(puckLink ? `home.link_${puckLink}` : 'common.online') : t('common.offline')}
            valueTone={online ? 'blue' : 'muted'}
          />
          <PuckVersion />
          {telemetry.sensor ? <ListRow Icon={Thermometer} title={t('settings.sensor')} value={telemetry.sensor} /> : null}
        </ListGroup>

        {/* one tap: the puck shows its rules on the real AC in about a minute (marked TEST there) */}
        <ListGroup title={t('settings.checkPuck')}>
          <ListRow Icon={PlayCircle} title={t('settings.quickDemo')} note={t('settings.quickDemoNote')} onPress={() => router.push(DEMO_HREF)} />
          {learns ? (
            <ListRow
              Icon={BrainCircuit}
              title={t('settings.learnTitle')}
              note={
                telemetry.learnN === 0
                  ? t('settings.learnNone')
                  : forgetArmed
                    ? t('settings.learnConfirm')
                    : t('settings.learnForget', { count: telemetry.learnN ?? 0 })
              }
              noteTone={forgetArmed ? 'peach' : 'muted'}
              disabled={!telemetry.learnN}
              opens={false}
              onPress={() => {
                if (forgetArmed) resetLearning();
                setForgetArmed(!forgetArmed);
              }}
            />
          ) : null}
          {learns ? (
            <ListRow
              Icon={CloudCog}
              title={t('settings.cloudTitle')}
              note={
                settings.cloudComfort === false
                  ? t('settings.cloudOff')
                  : telemetry.profN
                    ? t('settings.cloudInUse', { count: telemetry.profN })
                    : t('settings.cloudWaiting')
              }
              right={
                <Toggle
                  value={settings.cloudComfort !== false}
                  onValueChange={(value) => {
                    haptic.tap();
                    updateSettings({ cloudComfort: value });
                  }}
                  accessibilityLabel={t('settings.cloudTitle')}
                />
              }
            />
          ) : null}
        </ListGroup>

        <ListGroup title={t('settings.puckConnection')} note={t('settings.puckBluetoothHint')}>
          <ListRow Icon={RefreshCw} title={t('settings.setupAgain')} onPress={() => router.push(SETUP_AGAIN_HREF)} />
          <ListRow
            Icon={Bluetooth}
            title={t('settings.phoneBluetooth')}
            onPress={() => {
              // apps cannot switch Bluetooth on or off themselves; open the phone's own Bluetooth page
              if (Platform.OS === 'android') {
                void Linking.sendIntent('android.settings.BLUETOOTH_SETTINGS').catch(() => Linking.openSettings());
              } else {
                void Linking.openSettings();
              }
            }}
          />
        </ListGroup>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({ page: { gap: spacing.lg, marginTop: spacing.lg } });
