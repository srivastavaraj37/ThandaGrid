import { useCallback, useEffect, useMemo, useRef } from 'react';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  type RecordingOptions,
} from 'expo-audio';
import { useSharedValue } from 'react-native-reanimated';
import { deleteRecording } from '@/services/transcribe';
import { loudness } from '@/lib/voiceTurn';

/** Speech needs no more than this: a minute is about 240 KB, quick even on a slow phone connection. */
const SPEECH: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  isMeteringEnabled: true,
  web: { mimeType: 'audio/webm', bitsPerSecond: 32_000 },
};

const TICK_MS = 100;
export const LEVEL_BARS = 24;

export type MicStart = 'ok' | 'denied' | 'error' | 'cancelled';

/** One microphone for Saathi: start, then either stop (gives the recording) or cancel (throws it away). */
export function useMic() {
  const recorder = useAudioRecorder(SPEECH);
  /** the last loudness readings, newest at the end (0 to 1) */
  const levels = useSharedValue<number[]>(new Array(LEVEL_BARS).fill(0));
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const run = useRef(0);
  const recording = useRef(false);
  /** Android reports the app as "in the background" while its permission question is open */
  const asking = useRef(false);

  const clear = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    levels.set(new Array(LEVEL_BARS).fill(0));
  }, [levels]);

  const stop = useCallback(async (): Promise<string | null> => {
    run.current++;
    clear();
    if (!recording.current) return null;
    recording.current = false;
    try {
      await recorder.stop();
      return recorder.uri;
    } catch {
      return null;
    } finally {
      // give the speaker back at full volume (iOS)
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
    }
  }, [clear, recorder]);

  const cancel = useCallback(async () => deleteRecording(await stop()), [stop]);

  /** Asks for the microphone, if the family has not said yes before. */
  const allow = useCallback(async (): Promise<boolean> => {
    asking.current = true;
    try {
      return (await requestRecordingPermissionsAsync()).granted;
    } catch {
      return false;
    } finally {
      asking.current = false;
    }
  }, []);

  const start = useCallback(
    async (onTick?: (level: number | undefined, ms: number) => void): Promise<MicStart> => {
      const id = ++run.current;
      try {
        asking.current = true;
        const permission = await requestRecordingPermissionsAsync();
        asking.current = false;
        if (id !== run.current) return 'cancelled';
        if (!permission.granted) return 'denied';
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (id !== run.current) {
          await recorder.stop().catch(() => undefined); // let go of the microphone
          return 'cancelled';
        }
        recorder.record();
        recording.current = true;
      } catch {
        asking.current = false;
        return 'error';
      }
      const began = Date.now();
      timer.current = setInterval(() => {
        const level = recorder.getStatus().metering;
        levels.set((old) => [...old.slice(1), loudness(level)]);
        onTick?.(level, Date.now() - began);
      }, TICK_MS);
      return 'ok';
    },
    [levels, recorder],
  );

  useEffect(
    () => () => {
      run.current++;
      if (timer.current) clearInterval(timer.current);
    },
    [],
  );

  return useMemo(() => ({ allow, start, stop, cancel, levels, asking }), [allow, start, stop, cancel, levels]);
}

export type Mic = ReturnType<typeof useMic>;
