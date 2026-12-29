import { useEffect, useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { ChevronLeft, ChevronRight, House, Plus, Smartphone } from 'lucide-react-native';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import type { PuckNetwork } from '@/lib/types';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';

const MAX_NETWORKS = 6;
const ASK_MS = 20_000; // the puck keeps the list in its readings for 40 s after each request
const ANSWER_MS = 22_000;

type Kind = 'home' | 'hotspot';

/** The Wi-Fi networks the puck knows: the home Wi-Fi and the family's hotspots. It moves between them by itself. */
export default function WifiNetworksScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { telemetry, connection, wifiList, wifiAdd, wifiForget, wifiKind } = useApp();
  const online = connection === 'online';

  // the list comes only with some readings: the last one stays on screen
  const [nets, setNets] = useState<PuckNetwork[] | null>(telemetry.nets ?? null);
  if (telemetry.nets && telemetry.nets !== nets) setNets(telemetry.nets);

  const ask = useRef(wifiList);
  useEffect(() => {
    ask.current = wifiList;
  }, [wifiList]);
  useEffect(() => {
    if (!online) return;
    ask.current();
    const timer = setInterval(() => ask.current(), ASK_MS);
    return () => clearInterval(timer);
  }, [online]);

  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const picked = nets?.find((n) => n.name === open) ?? null;
  const full = (nets?.length ?? 0) >= MAX_NETWORKS;
  const kindOptions = [
    { value: 'home' as Kind, label: t('setup.wifiHome') },
    { value: 'hotspot' as Kind, label: t('setup.wifiHotspot') },
  ];

  return (
    <Screen tabBar={false}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={12} style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>

      <View style={styles.titleBlock}>
        <T variant="title">{t('wifi.title')}</T>
        <T variant="body" tone="muted">
          {t('wifi.subtitle')}
        </T>
      </View>

      <ScrollView style={styles.listScroll} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {nets?.map((net) => {
          const Icon = net.home ? House : Smartphone;
          return (
            <Pressable
              key={net.name}
              disabled={!online}
              onPress={() => {
                haptic.tap();
                setOpen(net.name);
              }}
              accessibilityRole="button"
              accessibilityLabel={net.name}
              style={({ pressed }) => [styles.row, net.inUse && styles.rowActive, pressed && styles.rowPressed]}>
              <Icon size={20} strokeWidth={1.75} color={net.inUse ? colors.blueDeep : colors.ink60} />
              <View style={styles.rowText}>
                <T variant="body" numberOfLines={1}>
                  {net.name}
                </T>
                <T variant="caption" tone={net.wrongPassword ? 'peach' : net.inUse ? 'blue' : 'muted'}>
                  {net.wrongPassword ? t('wifi.wrongPassword') : net.inUse && online ? t('wifi.inUse') : t(net.home ? 'setup.wifiHome' : 'setup.wifiHotspot')}
                </T>
              </View>
              <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
            </Pressable>
          );
        })}
        {nets ? null : (
          <T variant="body" tone="muted" accessibilityLiveRegion="polite">
            {t(online ? 'wifi.loading' : 'wifi.offline')}
          </T>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {online ? (
          <Button
            label={t('wifi.add')}
            variant="blue"
            fullWidth
            disabled={!nets || full}
            icon={<Plus size={20} strokeWidth={1.75} color={colors.onBlue} />}
            onPress={() => {
              haptic.tap();
              setAdding(true);
            }}
          />
        ) : (
          <Button label={t('wifi.bluetooth')} variant="blue" fullWidth onPress={() => router.push('/setup/bluetooth?mode=wifi' as Href)} />
        )}
      </View>

      <BottomSheet visible={adding} title={t('wifi.add')} closeLabel={t('common.close')} onClose={() => setAdding(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <AddNetwork nets={nets ?? []} kindOptions={kindOptions} onAdd={wifiAdd} onDone={() => setAdding(false)} />
        </KeyboardAvoidingView>
      </BottomSheet>

      <BottomSheet visible={picked !== null} title={picked?.name ?? ''} closeLabel={t('common.close')} onClose={() => setOpen(null)}>
        {picked ? (
          <View style={styles.sheet}>
            <SegmentedControl
              options={kindOptions}
              value={picked.home ? 'home' : 'hotspot'}
              onChange={(kind) => wifiKind(picked.name, kind === 'home')}
              accessibilityLabel={t('setup.wifiNetworkLabel')}
            />
            <Button
              label={t(picked.inUse ? 'wifi.cannotRemove' : 'wifi.remove')}
              variant="peach"
              fullWidth
              disabled={picked.inUse}
              onPress={() => {
                haptic.confirm();
                wifiForget(picked.name);
                setNets((list) => list?.filter((n) => n.name !== picked.name) ?? null);
                setOpen(null);
              }}
            />
          </View>
        ) : null}
      </BottomSheet>
    </Screen>
  );
}

interface AddNetworkProps {
  nets: PuckNetwork[];
  kindOptions: { value: Kind; label: string }[];
  onAdd: (name: string, password: string, home: boolean) => boolean;
  onDone: () => void;
}

function AddNetwork({ nets, kindOptions, onAdd, onDone }: AddNetworkProps) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const [kind, setKind] = useState<Kind>('hotspot');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // done only when the puck itself shows the network in its list
  const saved = saving !== null && nets.some((n) => n.name === saving);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  useEffect(() => {
    if (saving === null) return;
    if (saved) {
      haptic.confirm();
      done.current();
      return;
    }
    const timer = setTimeout(() => {
      setSaving(null);
      setError(t('wifi.notSaved'));
    }, ANSWER_MS);
    return () => clearTimeout(timer);
  }, [saving, saved, t]);

  const submit = () => {
    const ssid = name.trim();
    const bytes = (s: string) => new TextEncoder().encode(s).length;
    if (!ssid || bytes(ssid) > 32) return setError(t('setup.wifiErrorName'));
    if (nets.some((n) => n.name === ssid)) return setError(t('wifi.already'));
    if (password && (bytes(password) < 8 || bytes(password) > 63)) return setError(t('wifi.shortPassword'));
    setError(null);
    if (onAdd(ssid, password, kind === 'home')) setSaving(ssid);
    else setError(t('wifi.notSaved'));
  };

  return (
    <View style={styles.sheet}>
      <SegmentedControl options={kindOptions} value={kind} onChange={setKind} accessibilityLabel={t('setup.wifiNetworkLabel')} />
      <TextField
        label={t(kind === 'home' ? 'setup.wifiHomeLabel' : 'setup.wifiHotspotLabel')}
        placeholder={t(kind === 'home' ? 'setup.wifiHomePlaceholder' : 'wifi.hotspotPlaceholder')}
        value={name}
        onChangeText={setName}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="next"
      />
      <View>
        <TextField
          label={t(kind === 'home' ? 'setup.wifiPasswordLabel' : 'setup.wifiHotspotPassword')}
          placeholder={t('setup.wifiPasswordPlaceholder')}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!show}
          textContentType="none"
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="done"
          onSubmitEditing={submit}
        />
        <Pressable onPress={() => setShow((v) => !v)} accessibilityRole="button" accessibilityLabel={t(show ? 'setup.wifiHide' : 'setup.wifiShow')} hitSlop={8} style={styles.show}>
          <T variant="caption" tone="blue">
            {t(show ? 'setup.wifiHide' : 'setup.wifiShow')}
          </T>
        </Pressable>
      </View>
      <T variant="caption" tone={error ? 'peach' : 'muted'} accessibilityLiveRegion="polite">
        {error ?? t('setup.wifiNote24')}
      </T>
      <Button label={t(saving ? 'wifi.saving' : 'common.save')} fullWidth disabled={saving !== null} onPress={submit} />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 44 },
    titleBlock: { marginTop: spacing.md, gap: spacing.xxs },
    listScroll: { flex: 1, marginTop: spacing.lg },
    listContent: { gap: spacing.xs, paddingBottom: spacing.md },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      minHeight: 72,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.control,
      backgroundColor: colors.creamLight,
    },
    rowActive: { backgroundColor: colors.blueSoft },
    rowPressed: { opacity: 0.75 },
    rowText: { flex: 1, gap: 2 },
    footer: { paddingTop: spacing.md },
    sheet: { gap: spacing.md },
    show: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  });
