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
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';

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
}

export function TeachRemote({ puckId, onDone, onBack, skip }: Props) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const [step, setStep] = useState<Step>('on');
  const [temp, setTemp] = useState(MIN_C);
  const [learned, setLearned] = useState<number[]>([]);
  const [fresh, setFresh] = useState(false); // a signal was heard since the last one stored
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [checked, setChecked] = useState(false); // the puck has already listed the doubtful temperatures once
  const [warnedFew, setWarnedFew] = useState(false);
  const actionRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        await teachStart(puckId, controller.signal);
        if (controller.signal.aborted) return;
        setReady(true);
        await watchRemoteSignals(
          puckId,
          () => {
            setFresh(true);
            setNote(null);
            haptic.tap();
          },
          controller.signal,
        );
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setNote(t(remoteErrorKey(setupError)));
      }
    })();
    return () => {
      controller.abort();
      actionRef.current?.abort();
    };
  }, [puckId, t]);

  const store = useCallback(
    async (slot: number, after: () => void | Promise<void>) => {
      actionRef.current?.abort();
      const controller = new AbortController();
      actionRef.current = controller;
      setBusy(true);
      setNote(null);
      try {
        const result = await teachSlot(puckId, slot, controller.signal);
        if (controller.signal.aborted) return;
        setFresh(false);
        if (result.ok) {
          haptic.confirm();
          await after();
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
    try {
      const result = await teachDone(puckId, checked, controller.signal);
      if (controller.signal.aborted) return;
      if (result.code) {
        await onDone(result.code);
        return;
      }
      // some temperatures look badly heard: offer to teach them again; finishing a second time keeps them
      const doubtful = result.check ?? [];
      setChecked(true);
      setBusy(false);
      if (doubtful.length > 0) {
        setTemp(doubtful[0]);
        setStep('temp');
        setNote(t('setup.teachCheck', { temps: doubtful.join(', ') }));
      }
    } catch (setupError) {
      if (isSetupCancelled(setupError) || controller.signal.aborted) return;
      setNote(t(remoteErrorKey(setupError)));
      setBusy(false);
    }
  }, [checked, onDone, puckId, t]);

  // Back (the arrow, the button and the phone's own back key) goes one step back inside teaching and keeps what
  // is saved. Only from the first step does it leave teaching.
  const stepBack = useCallback(() => {
    actionRef.current?.abort();
    setBusy(false);
    setNote(null);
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
          ) : null}
          {step === 'on' ? (
            <Button
              label={t('setup.teachOnDone')}
              fullWidth
              disabled={busy || !ready}
              onPress={() => void store(SLOT_ON, () => setStep('temp'))}
            />
          ) : null}
          {step === 'temp' ? (
            <>
              <Button
                label={t('setup.teachTempSave', { temp })}
                fullWidth
                disabled={busy}
                onPress={() =>
                  void store(temp, () => {
                    setLearned((list) => (list.includes(temp) ? list : [...list, temp]));
                    setWarnedFew(false);
                    setNote(t('setup.teachSaved', { temp }));
                    if (temp < MAX_C) setTemp(temp + 1);
                  })
                }
              />
              <Button
                label={
                  warnedFew
                    ? t('setup.teachFinishAnyway')
                    : t('setup.teachFinishCount', { count: learned.length })
                }
                variant="peach"
                fullWidth
                disabled={busy || learned.length === 0}
                onPress={() => {
                  // one or two temperatures give almost no control: say so once before moving on
                  if (learned.length < 3 && !warnedFew) {
                    setWarnedFew(true);
                    setNote(t('setup.teachFew', { count: learned.length }));
                    return;
                  }
                  setNote(null);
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
                disabled={busy}
                onPress={() => void store(SLOT_OFF, finish)}
              />
              <Button
                label={t('setup.teachOffSkip')}
                variant="quiet"
                fullWidth
                disabled={busy}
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
        <WaitingPulse tone="peach" label={title} />
        <T
          variant="body"
          tone={fresh ? 'blue' : 'muted'}
          style={styles.status}
          accessibilityLiveRegion="polite">
          {fresh ? t('setup.teachHeard') : t('setup.teachWaiting')}
        </T>
        {step === 'temp' ? (
          <View style={styles.grid}>
            {TEMPS.map((value) => {
              const saved = learned.includes(value);
              return (
                <Pressable
                  key={value}
                  disabled={busy}
                  onPress={() => {
                    haptic.tap();
                    setTemp(value);
                    setNote(null);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: value === temp }}
                  accessibilityLabel={`${value} °C${saved ? ', ' + t('setup.teachSavedShort') : ''}`}
                  style={[styles.chip, saved && styles.chipSaved, value === temp && styles.chipSelected]}>
                  <T variant="body" style={saved ? styles.chipSavedText : undefined}>
                    {saved ? `${value} ✓` : String(value)}
                  </T>
                </Pressable>
              );
            })}
          </View>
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
    chipSaved: { backgroundColor: colors.blue, borderColor: colors.blue },
    chipSavedText: { color: colors.onBlue },
    chipSelected: { borderColor: colors.peachDeep, borderWidth: 3 },
  });
