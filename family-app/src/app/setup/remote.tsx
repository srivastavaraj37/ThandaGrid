import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { BackHandler, StyleSheet, View } from 'react-native';
import { remoteErrorKey } from '@/components/setup/errorKeys';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { TeachRemote } from '@/components/setup/TeachRemote';
import { WaitingPulse } from '@/components/setup/WaitingPulse';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import {
  type BrandTry,
  chooseAcBrand,
  isSetupCancelled,
  type RemoteSignal,
  setPuckRoom,
  tryAcBrand,
  waitForRemote,
} from '@/services/puckSetup';
import { nextRoomFor } from '@/lib/rooms';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';
import { spacing } from '@/theme';

// Any AC works: the puck reads the brand from the remote, or finds it by trying brands
// (the family taps when their AC beeps), or copies the remote's own signal.
type Mode = 'listen' | 'search' | 'teach';

export default function SetupRemoteScreen() {
  const { t } = useTranslation();
  const { deviceId, bleDeviceId, setRemote, addingRoom, room, setRoom } = useSetup();
  const { devices } = useApp();
  const puckId = bleDeviceId ?? deviceId ?? '';
  const [attempt, setAttempt] = useState(0);
  // teach=keep: opened from "teach more temperatures": go straight to teaching and keep what is stored
  const { teach } = useLocalSearchParams<{ teach?: string }>();
  const [keepTaught, setKeepTaught] = useState(teach === 'keep');
  const [mode, setMode] = useState<Mode>(teach === 'keep' ? 'teach' : 'listen');
  const [learned, setLearned] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // what the puck's receiver hears, live, so the family can see it works even before the brand is learned
  const [heard, setHeard] = useState<RemoteSignal | null>(null);
  const [trying, setTrying] = useState<BrandTry | null>(null);
  const [busy, setBusy] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);
  const actionRef = useRef<AbortController | null>(null);

  const finish = useCallback(
    async (code: string) => {
      setRemote(code);
      setLearned(true);
      haptic.confirm();
      await new Promise<void>((resolve) => setTimeout(resolve, 700));
      router.push('/setup/test');
    },
    [setRemote],
  );

  // Add room: before anything is taught, the puck switches to a new room number, so the remote signals and the
  // learning of the rooms it already has stay as they are.
  const [roomReady, setRoomReady] = useState(!addingRoom || room !== null);
  useEffect(() => {
    if (roomReady || !deviceId) return;
    const n = nextRoomFor(devices, deviceId);
    const controller = new AbortController();
    if (n === null) {
      queueMicrotask(() => setError(t('setup.roomsFull')));
      return;
    }
    void setPuckRoom(puckId, n, controller.signal).then(
      (inUse) => {
        if (controller.signal.aborted) return;
        setRoom(inUse);
        setRoomReady(true);
      },
      (setupError) => {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setError(t('setup.roomFailed'));
      },
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomReady, attempt]);

  /* eslint-disable react-hooks/set-state-in-effect -- retrying the remote walk intentionally resets the screen state */
  useEffect(() => {
    if (mode !== 'listen' || !roomReady) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    setLearned(false);
    setError(null);

    void (async () => {
      try {
        const code = await waitForRemote(puckId, controller.signal, (signal) => {
          if (controller.signal.aborted) return;
          setHeard(signal);
          haptic.tap();
        });
        if (controller.signal.aborted) return;
        await finish(code);
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setError(t(remoteErrorKey(setupError)));
      }
    })();

    return () => controller.abort();
  }, [attempt, mode, puckId, finish, t, roomReady]);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => () => actionRef.current?.abort(), []);

  const run = useCallback(
    async (work: (signal: AbortSignal) => Promise<void>) => {
      actionRef.current?.abort();
      const controller = new AbortController();
      actionRef.current = controller;
      setBusy(true);
      setError(null);
      try {
        await work(controller.signal);
      } catch (setupError) {
        if (isSetupCancelled(setupError) || controller.signal.aborted) return;
        setError(t(remoteErrorKey(setupError)));
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    },
    [t],
  );

  const tryBrand = useCallback(
    (index: number) =>
      run(async (signal) => {
        const result = await tryAcBrand(puckId, index, signal);
        if (!signal.aborted) setTrying(result);
      }),
    [puckId, run],
  );

  const startSearch = () => {
    controllerRef.current?.abort();
    haptic.tap();
    setMode('search');
    void tryBrand(0);
  };

  const copyRemote = () => {
    controllerRef.current?.abort();
    haptic.tap();
    actionRef.current?.abort();
    setBusy(false);
    setError(null);
    setMode('teach');
  };

  const backToListening = () => {
    actionRef.current?.abort();
    setTrying(null);
    setBusy(false);
    setKeepTaught(false);
    setMode('listen');
    setAttempt((value) => value + 1);
  };

  // In "Find my AC brand" the phone's back key returns to listening instead of leaving the remote step.
  useEffect(() => {
    if (mode !== 'search') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backToListening();
      return true;
    });
    return () => sub.remove();
  }, [mode]);

  const skip = (
    <Button
      label={t('setup.remoteSkip')}
      variant="quiet"
      fullWidth
      onPress={() => {
        controllerRef.current?.abort();
        actionRef.current?.abort();
        haptic.tap();
        setRemote('SKIPPED');
        router.push('/setup/test');
      }}
    />
  );

  if (mode === 'teach') {
    return <TeachRemote puckId={puckId} onDone={finish} onBack={backToListening} skip={skip} keep={keepTaught} />;
  }

  if (mode === 'search') {
    const done = trying?.done === true;
    return (
      <SetupScreen
        step={4}
        title={t('setup.brandTitle')}
        body={t('setup.brandBody')}
        onBack={backToListening}
        footer={
          <View style={styles.footer}>
            {error ? (
              <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
                {error}
              </T>
            ) : null}
            {trying && !done ? (
              <>
                <Button
                  label={t('setup.brandYes')}
                  fullWidth
                  disabled={busy}
                  onPress={() =>
                    void run(async (signal) => {
                      const code = await chooseAcBrand(puckId, trying.index, signal);
                      if (!signal.aborted) await finish(code);
                    })
                  }
                />
                <Button
                  label={t('setup.brandNext')}
                  variant="peach"
                  fullWidth
                  disabled={busy}
                  onPress={() => {
                    haptic.tap();
                    void tryBrand(trying.index + 1);
                  }}
                />
                <Button
                  label={t('setup.brandAgain')}
                  variant="quiet"
                  fullWidth
                  disabled={busy}
                  onPress={() => void tryBrand(trying.index)}
                />
              </>
            ) : null}
            {!trying && error ? (
              <Button label={t('setup.remoteTryAgain')} fullWidth onPress={() => void tryBrand(0)} />
            ) : null}
            {done ? (
              <Button label={t('setup.copyRemote')} fullWidth disabled={busy} onPress={copyRemote} />
            ) : null}
            <Button label={t('setup.brandBack')} variant="quiet" fullWidth onPress={backToListening} />
            {skip}
          </View>
        }>
        <View style={styles.waiting}>
          <WaitingPulse tone="peach" label={t('setup.brandTitle')} />
          <T variant="body" tone="muted" style={styles.status} accessibilityLiveRegion="polite">
            {learned
              ? t('setup.remoteLearned')
              : done
                ? t('setup.brandDone')
                : trying?.name
                  ? t('setup.brandTrying', {
                      brand: trying.name,
                      n: trying.index + 1,
                      count: trying.count,
                    })
                  : t('setup.brandStarting')}
          </T>
          {trying && !done && !learned ? (
            <T
              variant="caption"
              tone={trying.echo === true ? 'blue' : 'muted'}
              style={styles.status}
              accessibilityLiveRegion="polite">
              {trying.echo === true ? t('setup.irLedOk') : t('setup.irLedHint')}
            </T>
          ) : null}
        </View>
      </SetupScreen>
    );
  }

  const unknownHeard = heard !== null && !heard.known;

  return (
    <SetupScreen
      step={4}
      title={t('setup.remoteTitle')}
      body={t('setup.remoteBody')}
      footer={
        <View style={styles.footer}>
          {error ? (
            <>
              <T variant="caption" tone="peach" accessibilityLiveRegion="polite">
                {error}
              </T>
              <Button
                label={t('setup.remoteTryAgain')}
                fullWidth
                onPress={() => setAttempt((value) => value + 1)}
              />
            </>
          ) : null}
          {unknownHeard && !learned ? (
            <>
              <Button label={t('setup.findBrand')} fullWidth disabled={busy} onPress={startSearch} />
              <Button
                label={t('setup.copyRemote')}
                variant="peach"
                fullWidth
                disabled={busy}
                onPress={copyRemote}
              />
            </>
          ) : !learned ? (
            // both ways are always offered, so coming back to this screen never leaves the family without a next step
            <>
              <Button label={t('setup.findBrand')} variant="quiet" fullWidth onPress={startSearch} />
              <Button label={t('setup.copyRemote')} variant="quiet" fullWidth onPress={copyRemote} />
            </>
          ) : null}
          {skip}
        </View>
      }>
      <View style={styles.waiting}>
        <WaitingPulse tone="peach" label={learned ? t('setup.remoteLearned') : t('setup.remoteWaiting')} />
        <T variant="body" tone="muted" style={styles.status}>
          {learned ? t('setup.remoteLearned') : t('setup.remoteWaiting')}
        </T>
        {!learned ? (
          <T
            variant="caption"
            tone={heard ? (heard.known ? 'blue' : 'peach') : 'muted'}
            style={styles.status}
            accessibilityLiveRegion="polite">
            {heard
              ? heard.known
                ? t('setup.remoteHeardSetup', { brand: heard.proto })
                : t('setup.remoteHeardSetupUnknown')
              : t('setup.remoteNothingYet')}
          </T>
        ) : null}
      </View>
    </SetupScreen>
  );
}

const styles = StyleSheet.create({
  waiting: { alignItems: 'center', gap: spacing.lg, paddingTop: spacing.xxl },
  status: { textAlign: 'center' },
  footer: { gap: spacing.sm },
});
