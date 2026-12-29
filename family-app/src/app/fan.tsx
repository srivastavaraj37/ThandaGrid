import { router, useLocalSearchParams } from 'expo-router';
import { Check, ChevronLeft } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { fanPresses, fanTaught, type FanPress } from '@/lib/acFan';
import { haptic } from '@/lib/haptics';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

const SAVE_TIMEOUT_MS = 8000;

const ANSWERS: Record<string, TranslationKey> = {
  same: 'fan.resSame',
  temp: 'fan.resTemp',
  unclear: 'fan.resUnclear',
  none: 'fan.resNone',
  storage: 'fan.resStorage',
  busy: 'fan.resBusy',
};

/**
 * The AC's own fan with a taught remote. A few extra presses, each with the fan set on the remote; the signals the
 * family already taught are not touched. The puck listens only while this screen is open, over the normal link.
 */
export default function FanScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { telemetry, connection, settings, fanCommand } = useApp();
  // the wish can move by a degree with the humidity: the list stays as it was when the screen was opened
  const params = useLocalSearchParams<{ t?: string; f?: string }>();
  const [asked] = useState<FanPress | null>(() => {
    const temp = Number(params.t);
    return temp >= 16 && temp <= 30 ? { t: temp, f: params.f === '1' ? 1 : 3 } : null;
  });
  const [presses] = useState<FanPress[]>(() => fanPresses(telemetry.wish ?? 24, asked ?? undefined));
  const [picked, setPicked] = useState<number | null>(null);
  const [saving, setSaving] = useState<{ seq: number; press: FanPress } | null>(null);
  const [message, setMessage] = useState<TranslationKey | null>(null);

  const online = !settings.mockMode && connection === 'online' && !!telemetry.live;
  const firstOpen = presses.findIndex((p) => !fanTaught(telemetry, p));
  const index = picked ?? firstOpen;
  const current = index >= 0 ? presses[index] : null;
  const allDone = firstOpen < 0;
  const heard = telemetry.fanHeard ?? 0;
  const listening = telemetry.fanHeard !== undefined;

  const send = useRef(fanCommand);
  useEffect(() => {
    send.current = fanCommand;
  }, [fanCommand]);

  // the puck listens for 3 minutes at a time; closing the screen ends it
  useEffect(() => {
    if (!online) return;
    send.current({ type: 'FAN_TEACH', on: true });
    const again = setInterval(() => send.current({ type: 'FAN_TEACH', on: true }), 60_000);
    return () => {
      clearInterval(again);
      send.current({ type: 'FAN_TEACH', on: false });
    };
  }, [online]);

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
    // the speed they tapped on Home: it is used at once
    if (ok && asked && saving.press.t === asked.t && saving.press.f === asked.f) send.current({ type: 'FAN', f: asked.f });
  }, [seq, result, saving, asked]);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => {
      setSaving(null);
      setMessage('fan.resNoAnswer');
    }, SAVE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [saving]);

  const deg = (c: number) => (settings.unit === 'fahrenheit' ? `${c} °C (${Math.round(c * 1.8 + 32)} °F)` : `${c} °C`);
  const speed = (p: FanPress) => t(p.f === 3 ? 'fan.high' : 'fan.low');
  const why = (p: FanPress): TranslationKey =>
    asked && p.t === asked.t && p.f === asked.f ? 'fan.whyAsked' : p.f === 1 ? 'fan.whyDamp' : p.t === 16 ? 'fan.whyFast' : p.t === (telemetry.wish ?? 24) ? 'fan.whyOwn' : 'fan.whyPeak';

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
        {presses.map((p, i) => {
          const done = fanTaught(telemetry, p);
          const on = i === index;
          return (
            <Pressable
              key={`${p.t}-${p.f}`}
              onPress={() => {
                haptic.tap();
                setPicked(i);
                setMessage(null);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on, checked: done }}
              accessibilityLabel={`${deg(p.t)}, ${speed(p)}`}
              style={[styles.item, on && styles.itemOn]}>
              <View style={styles.itemText}>
                <T variant="section">{`${deg(p.t)}, ${speed(p)}`}</T>
                <T variant="caption" tone="muted">
                  {t(why(p))}
                </T>
              </View>
              {done ? <Check size={20} strokeWidth={2} color={colors.blue} accessibilityLabel={t('fan.saved')} /> : null}
            </Pressable>
          );
        })}
      </View>

      {!online ? (
        <T variant="body" tone="peach" style={styles.note} accessibilityLiveRegion="polite">
          {t('fan.offline')}
        </T>
      ) : current ? (
        <View style={styles.now}>
          <T variant="body">{t('fan.how', { temp: deg(current.t), speed: speed(current) })}</T>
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
              setSaving({ seq, press: current });
              fanCommand({ type: 'FAN_SAVE', t: current.t, f: current.f });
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
      minHeight: 68,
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
    itemText: { flex: 1, gap: 2 },
    now: { marginTop: spacing.xl, marginBottom: spacing.sm, gap: spacing.md },
    note: { marginVertical: spacing.lg },
  });
