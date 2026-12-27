import { router } from 'expo-router';
import { Check, ChevronLeft } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { formatClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import type { Telemetry } from '@/lib/types';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

/** The puck software with these comfort rules. */
const NEEDS_FW = [1, 1, 0];
/** how long a finished step stays on screen before the next one starts */
const DWELL_MS = 3000;
/** a step that the puck does not show in this time is marked "no change seen" and the demo goes on */
const STEP_TIMEOUT_MS = 28_000;
/** the puck must report the test within this time of the first command */
const START_TIMEOUT_MS = 9000;

type Mode = NonNullable<Telemetry['puckMode']>;
type TestPatch = { on: boolean; minute?: number; speed?: number; roomC?: number; event?: boolean };

interface Step {
  title: TranslationKey;
  body: TranslationKey;
  mode: Mode;
  /** the setting the rules choose here; `humid` is 1 when the room is very humid (the rules then go 1 °C lower) */
  setC: (humid: number) => number;
  /** what the app asks the puck for; `slot` is this home's minutes after 11 PM */
  test?: (slot: number) => TestPatch;
  choose?: number;
}

// One evening, in the order a family would live it. The puck runs its real rules; only the clock, the room
// temperature and the power company request are SIMULATED.
const STEPS: Step[] = [
  { title: 'demo.s1', body: 'demo.s1b', mode: 'NORMAL', setC: (h) => 24 - h, test: () => ({ on: true, minute: 17 * 60 + 20, speed: 60, roomC: 28, event: false }) },
  { title: 'demo.s2', body: 'demo.s2b', mode: 'COOL_FAST', setC: () => 16, choose: 16 },
  // nothing is sent: the puck itself ends the fast cooling when the (SIMULATED) room is cool
  { title: 'demo.s3', body: 'demo.s3b', mode: 'NORMAL', setC: (h) => 24 - h },
  { title: 'demo.s4', body: 'demo.s4b', mode: 'PEAK', setC: (h) => 26 - h, test: () => ({ on: true, minute: 18 * 60 + 58, roomC: 25.5 }) },
  { title: 'demo.s5', body: 'demo.s5b', mode: 'COMFORT_GUARD', setC: (h) => 24 - h, test: () => ({ on: true, roomC: 30 }) },
  { title: 'demo.s6', body: 'demo.s6b', mode: 'PEAK', setC: (h) => 26 - h, test: () => ({ on: true, roomC: 25.5 }) },
  { title: 'demo.s7', body: 'demo.s7b', mode: 'NORMAL', setC: (h) => 24 - h, test: (slot) => ({ on: true, minute: 23 * 60 + slot - 2, roomC: 24 }) },
  { title: 'demo.s8', body: 'demo.s8b', mode: 'EVENT', setC: (h) => 27 - h, test: () => ({ on: true, event: true }) },
  { title: 'demo.s9', body: 'demo.s9b', mode: 'USER_HOLD', setC: () => 22, choose: 22 },
];

type Phase = 'idle' | 'running' | 'done' | 'noStart' | 'lost';
type Result = { ok: boolean; setC?: number };

const fwAtLeast = (have: string | undefined, need: number[]) => {
  if (!have) return false;
  const parts = have.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < need.length; i++) {
    if ((parts[i] ?? 0) !== need[i]) return (parts[i] ?? 0) > need[i];
  }
  return true;
};

/**
 * Quick demo: one tap and the puck runs a whole evening on the family's real AC in about a minute, so every rule
 * can be seen and heard. Each step waits for the puck's own report; nothing here is pretended by the app.
 */
export default function DemoScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { telemetry, connection, settings, runTest, setPower, setSetTemp } = useApp();
  const [phase, setPhase] = useState<Phase>('idle');
  const [index, setIndex] = useState(0);
  const [results, setResults] = useState<Result[]>([]);
  const sentAt = useRef(0);
  const doneAt = useRef(0);
  const phaseRef = useRef<Phase>('idle');
  const runTestRef = useRef(runTest);

  useEffect(() => {
    phaseRef.current = phase;
    runTestRef.current = runTest;
  }, [phase, runTest]);

  // leaving the screen ends the test: the AC is never left on a pretend clock
  useEffect(
    () => () => {
      if (phaseRef.current === 'running') runTestRef.current({ on: false });
    },
    [],
  );

  const deg = (celsius: number) =>
    settings.unit === 'fahrenheit' ? `${Math.round(celsius * 1.8 + 32)} °F` : `${celsius} °C`;
  const online = !settings.mockMode && connection === 'online' && !!telemetry.live;
  const updated = fwAtLeast(telemetry.firmware, NEEDS_FW);
  const blocker = !online ? 'puck' : !updated ? 'update' : !telemetry.acOn && phase !== 'running' ? 'ac' : null;

  // The engine reads the newest values through this ref, so one steady timer can drive the whole run.
  const live = useRef({ telemetry, connection, runTest, setSetTemp });
  const indexRef = useRef(0);
  useEffect(() => {
    live.current = { telemetry, connection, runTest, setSetTemp };
  }, [telemetry, connection, runTest, setSetTemp]);

  useEffect(() => {
    if (phase !== 'running') return;
    const tick = () => {
      const { telemetry: tel, connection: link, runTest: test, setSetTemp: choose } = live.current;
      const i = indexRef.current;
      const step = STEPS[i];
      if (!sentAt.current) {
        sentAt.current = Date.now();
        doneAt.current = 0;
        if (step.test) test(step.test(tel.slot ?? 0));
        else if (step.choose) choose(step.choose);
        return;
      }
      const waited = Date.now() - sentAt.current;
      if (link !== 'online' && waited > 6000) return setPhase('lost');
      if (i === 0 && !tel.test && waited > START_TIMEOUT_MS) {
        test({ on: false });
        return setPhase('noStart');
      }
      const finish = (result: Result) => {
        setResults((prev) => [...prev.slice(0, i), result]);
        doneAt.current = Date.now();
      };
      if (!doneAt.current) {
        const humid = tel.humidity >= 80 ? 1 : 0;
        const shown =
          tel.test === true && tel.acOn && tel.pendingSet === undefined && tel.puckMode === step.mode && tel.setTemp === step.setC(humid);
        if (shown) {
          haptic.confirm();
          finish({ ok: true, setC: tel.setTemp });
        } else if (waited > STEP_TIMEOUT_MS) {
          finish({ ok: false });
        }
        return;
      }
      if (Date.now() - doneAt.current < DWELL_MS) return;
      sentAt.current = 0;
      doneAt.current = 0;
      if (i + 1 < STEPS.length) {
        indexRef.current = i + 1;
        setIndex(i + 1);
      } else {
        test({ on: false });
        setPhase('done');
      }
    };
    const timer = setInterval(tick, 400);
    return () => clearInterval(timer);
  }, [phase]);

  const start = () => {
    haptic.confirm();
    sentAt.current = 0;
    doneAt.current = 0;
    setResults([]);
    indexRef.current = 0;
    setIndex(0);
    setPhase('running');
  };
  const stop = () => {
    haptic.tap();
    runTest({ on: false });
    setPhase('idle');
  };

  const running = phase === 'running';
  const message: TranslationKey | null =
    phase === 'done' ? 'demo.done' : phase === 'noStart' ? 'demo.noStart' : phase === 'lost' ? 'demo.lost' : null;

  return (
    <Screen scroll tabBar={false}>
      <Pressable onPress={() => router.back()} accessibilityLabel={t('common.back')} hitSlop={12} style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>

      <View style={styles.titleBlock}>
        <T variant="title">{t('demo.title')}</T>
        <T variant="body" tone="muted">
          {t('demo.intro')}
        </T>
      </View>

      {/* the stage: the test clock and what the AC is set to, straight from the puck */}
      <View style={[styles.stage, running && styles.stageOn]} accessibilityLiveRegion="polite">
        <View style={styles.stageRow}>
          <View style={styles.stageCell}>
            <T variant="caption" tone="muted">
              {t('demo.clock')}
            </T>
            <T variant="title">{running && telemetry.test ? formatClock(telemetry.minute ?? 0) : '--:--'}</T>
          </View>
          <View style={[styles.stageCell, styles.stageRight]}>
            <T variant="caption" tone="muted">
              {t('demo.ac')}
            </T>
            <T variant="title">{!online ? '--' : telemetry.acOn ? deg(telemetry.setTemp) : t('demo.acOff')}</T>
          </View>
        </View>
        {running && telemetry.test && typeof telemetry.simC === 'number' ? (
          <T variant="caption" tone="peach">
            {t('demo.simRoom', { temp: deg(telemetry.simC) })}
          </T>
        ) : null}
        {running && telemetry.testEvent ? (
          <T variant="caption" tone="peach">
            {t('demo.simEvent')}
          </T>
        ) : null}
        {running && telemetry.held ? (
          <T variant="caption" tone="peach">
            {t('puckNow.held')}
          </T>
        ) : null}
      </View>

      <View style={styles.steps}>
        {STEPS.map((step, i) => {
          const result = results[i];
          const active = running && i === index && !result;
          const state = result ? (result.ok ? 'ok' : 'miss') : active ? 'active' : 'todo';
          return (
            <View key={step.title} style={styles.step}>
              <View style={[styles.marker, state === 'ok' && styles.markerOk, state === 'active' && styles.markerActive, state === 'miss' && styles.markerMiss]}>
                {state === 'ok' ? (
                  <Check size={14} strokeWidth={2.5} color={colors.onBlue} />
                ) : (
                  <T variant="caption" style={state === 'active' ? styles.markerTextActive : styles.markerText}>
                    {i + 1}
                  </T>
                )}
              </View>
              <View style={styles.stepText}>
                <T variant="body" tone={state === 'todo' && running ? 'muted' : 'ink'}>
                  {t(step.title)}
                </T>
                <T variant="caption" tone={state === 'miss' ? 'peach' : state === 'ok' ? 'blue' : 'muted'}>
                  {state === 'ok'
                    ? t('demo.resultOk', { temp: deg(result?.setC ?? 0) })
                    : state === 'miss'
                      ? t('demo.resultMiss')
                      : state === 'active'
                        ? `${t(step.body)} ${t('demo.waiting')}`
                        : t(step.body)}
                </T>
              </View>
            </View>
          );
        })}
      </View>

      <View style={styles.footer}>
        {message ? (
          <T variant="body" tone={phase === 'done' ? 'blue' : 'peach'} accessibilityLiveRegion="polite">
            {t(message)}
          </T>
        ) : null}
        {!running && blocker ? (
          <T variant="body" tone="peach">
            {blocker === 'puck'
              ? t('demo.needPuck')
              : blocker === 'update'
                ? t('demo.needUpdate', { have: telemetry.firmware ?? '?' })
                : t('demo.needAc')}
          </T>
        ) : null}
        {!running && blocker === 'ac' ? (
          <Button
            label={t('demo.acOn')}
            variant="quiet"
            fullWidth
            onPress={() => {
              haptic.tap();
              setPower(true);
            }}
          />
        ) : null}
        {running ? (
          <Button label={t('demo.stop')} variant="quiet" fullWidth onPress={stop} />
        ) : (
          <Button label={t(phase === 'idle' ? 'demo.start' : 'demo.again')} fullWidth disabled={blocker !== null} onPress={start} />
        )}
        <T variant="caption" tone="faint">
          {t('demo.note')}
        </T>
      </View>
    </Screen>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    back: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, alignSelf: 'flex-start', minHeight: 44 },
    titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
    stage: {
      marginTop: spacing.lg,
      padding: spacing.lg,
      borderRadius: radii.section,
      backgroundColor: colors.creamLight,
      borderWidth: 1.5,
      borderColor: colors.creamLight,
      gap: spacing.xs,
    },
    stageOn: { borderColor: colors.peachDeep, borderStyle: 'dashed' },
    stageRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    stageCell: { flex: 1, gap: 2 },
    stageRight: { alignItems: 'flex-end' },
    steps: { marginTop: spacing.lg, gap: spacing.md },
    step: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
    marker: {
      width: 26,
      height: 26,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.ink08,
      marginTop: 1,
    },
    markerOk: { backgroundColor: colors.blue },
    markerActive: { backgroundColor: colors.peach },
    markerMiss: { backgroundColor: colors.peachSoft },
    markerText: { color: colors.ink60 },
    markerTextActive: { color: colors.onPeach },
    stepText: { flex: 1, gap: 2 },
    footer: { marginTop: spacing.xl, gap: spacing.sm },
  });
