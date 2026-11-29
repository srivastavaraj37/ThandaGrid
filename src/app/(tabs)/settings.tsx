import { useState } from 'react';
import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Switch, View } from 'react-native';
import { colors, radii, spacing } from '@/theme';
import { haptic } from '@/lib/haptics';
import { SETUP_HREF } from '@/lib/routes';
import { useApp } from '@/state/AppProvider';
import { Screen } from '@/components/layout/Screen';
import { PuckQrCode } from '@/components/setup/PuckQrCode';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';

const UNIT_OPTIONS = [
  { value: 'celsius', label: '°C' },
  { value: 'fahrenheit', label: '°F' },
] as const;

export default function SettingsScreen() {
  const {
    device,
    settings,
    totalCredits,
    activeGridHelp,
    updateSettings,
    triggerGridRequest,
    completeActiveGridHelp,
    signOut,
  } = useApp();
  const [qrOpen, setQrOpen] = useState(false);
  const [qrDeviceId, setQrDeviceId] = useState(device.id);

  return (
    <Screen scroll>
      <T variant="title">Settings</T>

      <View style={styles.section}>
        <View style={styles.card}>
          <Pressable
            onPress={() => {
              haptic.tap();
              router.push('/grid-requests');
            }}
            accessibilityRole="button"
            accessibilityLabel="Grid help"
            style={styles.row}>
            <View style={styles.rowText}>
              <T variant="body">Grid help</T>
              <T variant="caption" tone="muted">
                History and credits earned
              </T>
            </View>
            <View style={styles.rowRight}>
              <T variant="caption" tone="blue">
                {totalCredits} credits
              </T>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </View>
          </Pressable>
        </View>
      </View>

      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          Preferences
        </T>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <T variant="body">Notifications</T>
              <T variant="caption" tone="muted">
                Grid requests and cooling boost alerts
              </T>
            </View>
            <Switch
              value={settings.notifications}
              onValueChange={(value) => {
                haptic.tap();
                updateSettings({ notifications: value });
              }}
              trackColor={{ false: colors.ink20, true: colors.blue }}
              thumbColor={colors.creamLight}
              accessibilityLabel="Notifications"
            />
          </View>

          <View style={[styles.row, styles.rowDivider]}>
            <T variant="body">Temperature unit</T>
            <View style={styles.unitControl}>
              <SegmentedControl
                options={UNIT_OPTIONS}
                value={settings.unit}
                onChange={(unit) => updateSettings({ unit })}
                accessibilityLabel="Temperature unit"
              />
            </View>
          </View>
        </View>
      </View>

      <View style={styles.section}>
        <T variant="caption" tone="muted" style={styles.sectionLabel}>
          Developer
        </T>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <T variant="body">Mock mode</T>
              <T variant="caption" tone="muted">
                Simulate puck telemetry and BLE setup
              </T>
            </View>
            <Switch
              value={settings.mockMode}
              onValueChange={(value) => {
                haptic.tap();
                updateSettings({ mockMode: value });
              }}
              trackColor={{ false: colors.ink20, true: colors.blue }}
              thumbColor={colors.creamLight}
              accessibilityLabel="Mock mode"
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
                Generate a scannable QR for your ESP32
              </T>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>

          <Pressable
            onPress={() => {
              haptic.tap();
              router.push(SETUP_HREF);
            }}
            accessibilityRole="button"
            accessibilityLabel="Set up a puck"
            style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowText}>
              <T variant="body">Set up a puck</T>
              <T variant="caption" tone="muted">
                Scan QR, connect Bluetooth and Wi-Fi
              </T>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>

          <Pressable
            onPress={() => {
              haptic.confirm();
              triggerGridRequest();
              router.navigate('/');
            }}
            accessibilityRole="button"
            accessibilityLabel="Trigger grid request"
            style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowText}>
              <T variant="body">Trigger grid request</T>
              <T variant="caption" tone="muted">
                Show the peach bottom sheet on Home
              </T>
            </View>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>

          {activeGridHelp ? (
            <Pressable
              onPress={() => {
                haptic.confirm();
                completeActiveGridHelp();
              }}
              accessibilityRole="button"
              accessibilityLabel="Complete active grid help"
              style={[styles.row, styles.rowDivider]}>
              <View style={styles.rowText}>
                <T variant="body">Complete active grid help</T>
                <T variant="caption" tone="muted">
                  End session now and add +{activeGridHelp.credits} credits
                </T>
              </View>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </Pressable>
          ) : null}

          <Pressable
            onPress={() => {
              haptic.tap();
              signOut();
            }}
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            style={[styles.row, styles.rowDivider]}>
            <T variant="body" tone="peach">
              Sign out
            </T>
            <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
          </Pressable>
        </View>
      </View>

      <BottomSheet visible={qrOpen} onClose={() => setQrOpen(false)} title="Puck QR code">
        <View style={styles.qrSheet}>
          <TextField
            label="Device ID"
            placeholder="PUCK-LIVING"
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

const styles = StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.xs },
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
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  unitControl: {
    width: 120,
  },
  qrSheet: {
    gap: spacing.lg,
    paddingBottom: spacing.md,
  },
});
