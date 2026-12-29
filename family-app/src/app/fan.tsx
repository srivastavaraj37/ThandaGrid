import { router, useLocalSearchParams } from 'expo-router';
import { Check, ChevronLeft } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { FAN_SPEEDS, type FanSpeed, fanTaught } from '@/lib/acFan';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

const SAVE_TIMEOUT_MS = 8000;

const ANSWERS: Record<string, TranslationKey> = {
  same: 'fan.resSame',
  unfit: 'fan.resUnfit',
  few: 'fan.resFew',
  unclear: 'fan.resUnclear',
  none: 'fan.resNone',
  storage: 'fan.resStorage',
  busy: 'fan.resBusy',
};

/**
 * The AC's own fan with a taught remote: the remote's fan button, once for each speed, at any temperature. The puck puts
 * the speed into every temperature it already knows. It listens only while this screen is open, over the normal link.
 */
export default function FanScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { telemetry, connection, settings, fanCommand } = useApp();
  // the speed they tapped on Home: it is used at once when it is saved
  const params = useLocalSearchParams<{ f?: string }>();
  const asked = FAN_SPEEDS.find((f) => String(f) === params.f && f > 0);
  const [picked, setPicked] = useState<number | null>(null);
  const [saving, setSaving] = useState<{ seq: number; speed: FanSpeed } | null>(null);
  const [message, setMessage] = useState<TranslationKey | null>(null);

  const online = !settings.mockMode && connection === 'online' && !!telemetry.live;
  // an older puck does not know this way of teaching yet
  const ready = telemetry.fanSaved !== undefined;
  const firstOpen = FAN_SPEEDS.findIndex((f) => !fanTaught(telemetry, f));
  const index = picked ?? firstOpen;
  const current = index >= 0 ? FAN_SPEEDS[index] : null;
  const allDone = firstOpen < 0;
  const heard = telemetry.fanHeard ?? 0;
  const listening = telemetry.fanHeard !== undefined;

  const send = useRef(fanCommand);
  useEffect(() => {
    send.current = fanCommand;
  }, [fanCommand]);

  // the puck listens for 3 minutes at a time; closing the screen ends it
  useEffect(() => {
    if (!online || !ready) return;
    send.current({ type: 'FAN_TEACH', on: true });
    const again = setInterval(() => send.current({ type: 'FAN_TEACH', on: true }), 60_000);
    return () => {
      clearInterval(again);
      send.current({ type: 'FAN_TEACH', on: false });
    };
  }, [online, ready]);

  const seq = telemetry.fanSeq ?? 0;
  const result = telemetry.fanRes;
  useEffect(() => {
    if (!saving || seq === saving.seq) return;
    const ok = result === 'ok';
    if (ok) haptic.confirm();
    // the puck's answer arrives with its next reading; this shows it once
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaving(null);
    setMessage(ok ? null : (ANSWERS[result ?? ''] ?? 'fan.resUnclear'));
    if (ok) setPicked(null);
    if (ok && asked && saving.speed === asked) send.current({ type: 'FAN', f: asked });
  }, [seq, result, saving, asked]);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => {
      setSaving(null);
      setMessage('fan.resNoAnswer');
    }, SAVE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [saving]);

  const names: Record<FanSpeed, TranslationKey> = { 0: 'home.fanAuto', 1: 'home.fanLow', 2: 'home.fanMedium', 3: 'home.fanHigh' };
  const speed = (f: FanSpeed) => t(names[f]);

  return (
    <Screen scroll tabBar={false}>
      <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('common.back')} hitSlop={12} style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>

      <View style={styles.titleBlock}>
        <T variant="title">{t('fan.title')}</T>
        <T variant="body" tone="muted">
          {t('fan.subtitle')}
        </T>
      </View>

      <View style={styles.list}>
        {FAN_SPEEDS.map((f, i) => {
          const done = fanTaught(telemetry, f);
          const on = online && ready && i === index;
          return (
            <Pressable
              key={f}
              onPress={() => {
                haptic.tap();
                setPicked(i);
                setMessage(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on, checked: done }}
              accessibilityLabel={speed(f)}
              style={[styles.item, on && styles.itemOn]}>
              <T variant="section" style={styles.itemText}>
                {speed(f)}
              </T>
              {done ? <Check size={20} strokeWidth={2} color={colors.blue} accessibilityLabel={t('fan.saved')} /> : null}
            </Pressable>
          );
        })}
      </View>

      {!online ? (
        <T variant="body" tone="peach" style={styles.note} accessibilityLiveRegion="polite">
          {t('fan.offline')}
        </T>
      ) : !ready ? (
        <T variant="body" tone="peach" style={styles.note}>
          {t('fan.oldPuck')}
        </T>
      ) : current !== null ? (
        <View style={styles.now}>
          <T variant="body">{t('fan.how', { speed: speed(current) })}</T>
          <T variant="caption" tone={message ? 'peach' : heard > 0 ? 'blue' : 'muted'} accessibilityLiveRegion="polite">
            {message ? t(message) : heard > 0 ? t('fan.heard') : t(listening ? 'fan.waiting' : 'fan.starting')}
          </T>
          <Button
            label={saving ? t('fan.saving') : t('fan.save')}
            fullWidth
            disabled={!listening || heard === 0 || !!saving}
            onPress={() => {
              haptic.tap();
              setMessage(null);
              setSaving({ seq, speed: current });
              fanCommand({ type: 'FAN_SAVE', f: current });
            }}
          />
        </View>
      ) : (
        <T variant="body" style={styles.note} accessibilityLiveRegion="polite">
          {t('fan.allDone')}
        </T>
      )}

      <Button label={t(allDone ? 'fan.finish' : 'fan.later')} variant="quiet" fullWidth onPress={() => router.back()} />
    </Screen>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 44 },
    titleBlock: { marginTop: spacing.lg, gap: spacing.xs },
    list: { marginTop: spacing.xl, gap: spacing.xs },
    item: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1.5,
      borderColor: 'transparent',
      backgroundColor: colors.creamLight,
    },
    itemOn: { borderColor: colors.blue },
    itemText: { flex: 1 },
    now: { marginTop: spacing.xl, marginBottom: spacing.sm, gap: spacing.md },
    note: { marginVertical: spacing.lg },
  });
