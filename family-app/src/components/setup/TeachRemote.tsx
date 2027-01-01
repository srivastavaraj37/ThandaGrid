import { Check } from 'lucide-react-native';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { remoteErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import {
  isSetupCancelled,
  teachDone,
  teachSlot,
  teachStart,
  watchRemoteSignals,
} from '@/services/puckSetup';
import type { LinkState } from '@/lib/bleLink';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

// For an AC brand the puck cannot read: the family presses their own remote for power on, each temperature
// and power off, and the puck stores each signal. After that the puck can set any taught temperature.
type Step = 'on' | 'temp' | 'off';

const MIN_C = 16;
const MAX_C = 30;
const TEMPS = Array.from({ length: MAX_C - MIN_C + 1 }, (_, i) => MIN_C + i);
const SLOT_OFF = 0;
const SLOT_ON = 1;

interface Props {
  puckId: string;
  onDone: (code: string) => Promise<void>;
  onBack: () => void;
  skip: ReactNode;
  /** teach more temperatures: keep what the puck already has */
  keep?: boolean;
}

// the puck's own rules choose between these, so they matter most
const RULE_TEMPS = [23, 24, 25, 26, 27];

export function TeachRemote({ puckId, onDone, onBack, skip, keep = false }: Props) {
  const { t } = useTranslation();
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [step, setStep] = useState<Step>('on');
  const [temp, setTemp] = useState(MIN_C);
  const [learned, setLearned] = useState<number[]>([]);
  const [fresh, setFresh] = useState(false); // a signal was heard since the last one stored
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // good news (saved, connected again) is green with a tick; red is only for a problem
  const [good, setGood] = useState<string | null>(null);
  const [odd, setOdd] = useState<number[]>([]); // saved, but their signal differs from the other temperatures
  const [warnedFew, setWarnedFew] = useState(false);
  const [link, setLink] = useState<LinkState>('back'); // the connection to the puck: 'lost' while it is opened again
  const [attempt, setAttempt] = useState(0);
  const startedRef = useRef(false); // once teaching has started, starting again always keeps what is saved
  const actionRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const again = startedRef.current;
        const start = await teachStart(puckId, controller.signal, keep || again);
        if (controller.signal.aborted) return;
        startedRef.current = true;
        setLink('back');
        if (again) {
          setLearned(start.have);
          setFresh(false);
          setNote(null);
          setGood(t('setup.teachLinkBack'));
        } else if (start.have.length > 0) {
          setLearned(start.have);
          setTemp(RULE_TEMPS.find((c) => !start.have.includes(c)) ?? MIN_C);
          if (start.on) setStep('temp');   // power is already taught: straight to the temperatures
        }
        setReady(true);
        await watchRemoteSignals(
          puckId,
          () => {
            setFresh(true);
            setNote(null);
            setGood(null);
            haptic.tap();
          },
          controller.signal,
          (state) => {
            if (controller.signal.aborted) return;
            if (state === 'back') {
              // the puck may have restarted meanwhile: start teaching again, keeping everything it has stored
              setAttempt((value) => value + 1);
              return;
            }
            setLink(state);
            setFresh(false);
            setNote(state === 'gone' ? t('setup.teachLinkGone') : null);
          },
        );
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setLink('gone');
        setNote(t('setup.teachLinkGone'));
      }
    })();
    return () => {
      controller.abort();
      actionRef.current?.abort();
    };
  }, [attempt, keep, puckId, t]);

  const store = useCallback(
    async (slot: number, after: (odd: number[]) => void | Promise<void>) => {
      actionRef.current?.abort();
      const controller = new AbortController();
      actionRef.current = controller;
      setBusy(true);
      setNote(null);
      setGood(null);
      try {
        const result = await teachSlot(puckId, slot, controller.signal);
        if (controller.signal.aborted) return;
        setFresh(false);
        if (result.ok) {
          haptic.confirm();
          await after(result.odd);
        } else if (result.why === 'none') {
          setNote(t('setup.teachPressFirst'));
        } else if (result.why === 'same') {
          setNote(t('setup.teachSame'));
        } else if (result.why === 'unclear') {
          setNote(t('setup.teachUnclear', { temp: slot }));
        } else {
          setNote(t('setup.remoteFailed'));
        }
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setNote(t(remoteErrorKey(setupError)));
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [puckId, t],
  );

  const finish = useCallback(async () => {
    actionRef.current?.abort();
    const controller = new AbortController();
    actionRef.current = controller;
    setBusy(true);
    setNote(null);
    setGood(null);
    try {
      // Every temperature was already checked when it was saved, so finishing never sends the family back.
      const result = await teachDone(puckId, true, controller.signal);
      if (controller.signal.aborted) return;
      if (result.code) {
        await onDone(result.code);
        return;
      }
      setNote(t('setup.remoteFailed'));
      setBusy(false);
    } catch (setupError) {
      if (isSetupCancelled(setupError) || controller.signal.aborted) return;
      setNote(t(remoteErrorKey(setupError)));
      setBusy(false);
    }
  }, [onDone, puckId, t]);

  // Back (the arrow, the button and the phone's own back key) goes one step back inside teaching and keeps what
  // is saved. Only from the first step does it leave teaching.
  const stepBack = useCallback(() => {
    actionRef.current?.abort();
    setBusy(false);
    setNote(null);
    setGood(null);
    setWarnedFew(false);
    if (step === 'on') onBack();
    else setStep(step === 'off' ? 'temp' : 'on');
  }, [onBack, step]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      stepBack();
      return true;
    });
    return () => sub.remove();
  }, [stepBack]);

  const linked = link === 'back';
  const title =
    step === 'on' ? t('setup.teachOnTitle') : step === 'temp' ? t('setup.teachTempTitle', { temp }) : t('setup.teachOffTitle');
  const body =
    step === 'on' ? t('setup.teachOnBody') : step === 'temp' ? t('setup.teachTempBody', { temp }) : t('setup.teachOffBody');

  return (
    <SetupScreen
      step={4}
      title={title}
      body={body}
      onBack={stepBack}
      footer={
        <View style={styles.footer}>
          {note ? (
            <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
              {note}
            </T>
          ) : good ? (
            <View style={styles.good}>
              <Check size={18} strokeWidth={2.25} color={colors.blueDeep} />
              <T variant="caption" tone="blue" style={styles.goodText} accessibilityLiveRegion="polite">
                {good}
              </T>
            </View>
          ) : null}
          {link === 'gone' ? (
            <Button
              label={t('setup.retry')}
              fullWidth
              onPress={() => {
                setLink('lost');
                setNote(null);
                setGood(null);
                setAttempt((value) => value + 1);
              }}
            />
          ) : null}
          {step === 'on' ? (
            <Button
              label={t('setup.teachOnDone')}
              fullWidth
              disabled={busy || !ready || !linked}
              onPress={() => void store(SLOT_ON, () => setStep('temp'))}
            />
          ) : null}
          {step === 'temp' ? (
            <>
              <Button
                label={t('setup.teachTempSave', { temp })}
                fullWidth
                disabled={busy || !linked}
                onPress={() =>
                  void store(temp, (oddNow) => {
                    const saved = learned.includes(temp) ? learned : [...learned, temp];
                    setLearned(saved);
                    setOdd(oddNow);
                    setWarnedFew(false);
                    // straight on to the next temperature not saved yet (wrapping round to the lower ones); the
                    // page moves on to power off only when every temperature is saved, or when the family taps Finish
                    const next =
                      TEMPS.find((c) => c > temp && !saved.includes(c)) ?? TEMPS.find((c) => !saved.includes(c));
                    if (oddNow.length > 0) {
                      setNote(t('setup.teachCheck', { temps: oddNow.join(', ') }));
                      if (next !== undefined) setTemp(next);
                    } else if (next !== undefined) {
                      setGood(t('setup.teachSaved', { temp }));
                      setTemp(next);
                    } else {
                      setNote(null);
                      setGood(null);
                      setStep('off');
                    }
                  })
                }
              />
              <Button
                label={
                  warnedFew
                    ? t('setup.teachFinishAnyway')
                    : t('setup.teachFinishCount', { count: learned.length })
                }
                variant="quiet"
                fullWidth
                disabled={busy || !linked || learned.length === 0}
                onPress={() => {
                  // one or two temperatures give almost no control: say so once before moving on
                  if (learned.length < 3 && !warnedFew) {
                    setWarnedFew(true);
                    setNote(t('setup.teachFew', { count: learned.length }));
                    return;
                  }
                  setNote(null);
                  setGood(null);
                  setStep('off');
                }}
              />
            </>
          ) : null}
          {step === 'off' ? (
            <>
              <Button
                label={t('setup.teachOffDone')}
                fullWidth
                disabled={busy || !linked}
                onPress={() => void store(SLOT_OFF, finish)}
              />
              <Button
                label={t('setup.teachOffSkip')}
                variant="quiet"
                fullWidth
                disabled={busy || !linked}
                onPress={() => void finish()}
              />
            </>
          ) : null}
          {step === 'on' ? (
            <Button label={t('setup.brandBack')} variant="quiet" fullWidth onPress={onBack} />
          ) : (
            // one step back inside teaching: nothing already saved is lost
            <Button
              label={t('setup.teachBackStep')}
              variant="quiet"
              fullWidth
              onPress={stepBack}
            />
          )}
          {skip}
        </View>
      }>
      <View style={styles.waiting}>
        {/* smaller beside the temperatures, so Save and its answer stay close */}
        <WaitingPulse size={step === 'temp' ? 72 : undefined} label={title} />
        <T
          variant="body"
          tone={fresh ? 'blue' : 'muted'}
          style={styles.status}
          accessibilityLiveRegion="polite">
          {!linked ? t('setup.teachLinkLost') : fresh ? t('setup.teachHeard') : t('setup.teachWaiting')}
        </T>
        {step === 'temp' ? (
          <View style={styles.grid}>
            {TEMPS.map((value) => {
              const saved = learned.includes(value);
              const doubtful = odd.includes(value);
              return (
                <Pressable
                  key={value}
                  disabled={busy}
                  onPress={() => {
                    haptic.tap();
                    setTemp(value);
                    setNote(null);
                    setGood(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: value === temp }}
                  accessibilityLabel={`${value} °C${saved ? ', ' + t('setup.teachSavedShort') : ''}`}
                  style={[
                    styles.chip,
                    !saved && RULE_TEMPS.includes(value) && styles.chipNeeded,
                    saved && styles.chipSaved,
                    doubtful && styles.chipOdd,
                    value === temp && styles.chipSelected,
                  ]}>
                  <T variant="body" style={saved && !doubtful ? styles.chipSavedText : undefined}>
                    {doubtful ? `${value} !` : saved ? `${value} ✓` : String(value)}
                  </T>
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {step === 'temp' ? (
          <T variant="caption" tone="muted" style={styles.status}>
            {t('setup.teachRuleTemps')}
          </T>
        ) : null}
        {learned.length > 0 ? (
          <T variant="caption" tone="muted" style={styles.status}>
            {t('setup.teachLearned', {
              from: Math.min(...learned),
              to: Math.max(...learned),
              count: learned.length,
            })}
          </T>
        ) : null}
      </View>
    </SetupScreen>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.lg },
    status: { textAlign: 'center' },
    footer: { gap: spacing.sm },
    good: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, padding: spacing.sm, borderRadius: radii.control, backgroundColor: colors.blueSoft },
    goodText: { flex: 1 },
    grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm },
    chip: {
      minWidth: 58,
      minHeight: 44,
      paddingHorizontal: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.control,
      borderWidth: 2,
      borderColor: colors.ink20,
      backgroundColor: colors.creamLight,
    },
    chipNeeded: { borderColor: colors.ink60 },
    chipSaved: { backgroundColor: colors.blue, borderColor: colors.blue },
    chipSavedText: { color: colors.onBlue },
    chipOdd: { backgroundColor: colors.peachSoft, borderColor: colors.peachDeep },
    chipSelected: { borderColor: colors.ink, borderWidth: 3 },
  });
