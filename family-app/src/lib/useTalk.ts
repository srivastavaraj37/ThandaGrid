import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import type { Mic } from '@/lib/useMic';
import { createTurnDetector } from '@/lib/voiceTurn';
import { transcribeRecording } from '@/services/transcribe';
import { playVoice, stopVoice } from '@/services/voice';
import { haptic } from '@/lib/haptics';

/** off, or where the conversation is. `paused` waits for a tap: nobody spoke, an error, or a Yes / No to answer. */
export type TalkPhase = 'off' | 'listening' | 'writing' | 'thinking' | 'speaking' | 'paused';
export type TalkNote = 'none' | 'quiet' | 'denied' | 'text' | 'error' | 'answer';

export interface SpokenReply {
  /** in letters the voice reads well */
  text: string;
  /** as it stands in the chat */
  written: string;
  /** the reply has a Yes / No card: only a tap can answer it, so Saathi does not listen on by itself */
  needsTap: boolean;
}

const KEEP_AWAKE = 'saathi-talk';

/** Talking with Saathi: listen, write down what was said, answer, read the answer aloud, listen again. */
export function useTalk(mic: Mic, appLocale: string, style: 'mix' | 'pure', ask: (question: string) => Promise<SpokenReply | null>) {
  const [phase, setPhase] = useState<TalkPhase>('off');
  const [note, setNote] = useState<TalkNote>('none');
  const run = useRef(0); // every step checks it: an ended or interrupted conversation never comes back by itself
  const askRef = useRef(ask);
  const listenRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    askRef.current = ask;
  }, [ask]);

  const pause = useCallback((why: TalkNote) => {
    setNote(why);
    setPhase('paused');
  }, []);

  const finish = useCallback(
    async (heard: boolean) => {
      const id = ++run.current;
      if (!heard) {
        await mic.cancel();
        if (id === run.current) pause('quiet');
        return;
      }
      setPhase('writing');
      let text: string;
      try {
        const uri = await mic.stop();
        if (!uri) throw new Error('no recording');
        text = await transcribeRecording(uri, style);
      } catch (e) {
        console.warn(`[saathi] talk: ${(e as Error).message}`);
        if (id === run.current) pause('text');
        return;
      }
      if (id !== run.current) return;
      if (!text) return pause('quiet');
      setPhase('thinking');
      const reply = await askRef.current(text);
      if (id !== run.current) return;
      if (!reply) return pause('error');

      setPhase('speaking');
      playVoice(reply.text, appLocale, () => {
        if (id !== run.current) return;
        if (reply.needsTap) pause('answer');
        else listenRef.current();
      });
    },
    [appLocale, style, mic, pause],
  );

  const listen = useCallback(async () => {
    const id = ++run.current;
    setNote('none');
    setPhase('listening');
    stopVoice();
    const turn = createTurnDetector();
    const started = await mic.start((level, ms) => {
      if (id !== run.current) return;
      const state = turn(level, ms);
      if (state === 'done') void finish(true);
      else if (state === 'nothing') void finish(false);
    });
    if (id !== run.current) return;
    if (started === 'denied') pause('denied');
    else if (started !== 'ok') pause('error');
    else void haptic.tap();
  }, [finish, mic, pause]);

  useEffect(() => {
    listenRef.current = () => void listen();
  }, [listen]);

  const begin = useCallback(() => {
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    void listen();
  }, [listen]);

  const end = useCallback(() => {
    run.current++;
    stopVoice();
    void mic.cancel();
    void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
    setNote('none');
    setPhase('off');
  }, [mic]);

  /** The big round button: finish now, interrupt Saathi, or talk again. */
  const tap = useCallback(() => {
    if (phase === 'listening') void finish(true);
    else if (phase === 'speaking' || phase === 'paused') void listen();
  }, [finish, listen, phase]);

  /** Yes or No was tapped: the conversation goes on. */
  const answered = useCallback(() => {
    if (phase === 'paused') void listen();
  }, [listen, phase]);

  return useMemo(() => ({ phase, note, begin, end, tap, answered }), [phase, note, begin, end, tap, answered]);
}
