import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { TalkAudio } from '@/lib/talkAudio';
import type { Mic } from '@/lib/useMic';
import type { SpokenReply, TalkNote, TalkPhase } from '@/lib/useTalk';
import { createInterruptDetector, createNearVoice, createTurnDetector, isEcho, isNearVoice, loudness, type TurnState } from '@/lib/voiceTurn';
import { transcribeAudio } from '@/services/transcribe';
import { holdVoice, playVoice, resumeVoice, stopVoice } from '@/services/voice';
import { haptic } from '@/lib/haptics';

const KEEP_AWAKE = 'saathi-talk';
const TICK_MS = 100;
/** Sound from just before the voice was noticed: the first word starts earlier than that. */
const LEAD_MS = 900;
/** A sound right now may be the same sentence going on: this long is enough to know. */
const GOES_ON_MS = 400;
const LONGEST_MS = 29_000;
/** Nobody has said anything for this long: the mic closes until the family taps. */
const IDLE_MS = 30_000;
/** After this long without words a softer voice counts again: the person may have moved away from the phone. */
const RELAX_MS = 15_000;

/**
 * Talking with Saathi with the mic open all the time: the family can speak the moment Saathi has finished,
 * or cut in while Saathi is still speaking.
 */
export function useLiveTalk(mic: Mic, appLocale: string, style: 'mix' | 'pure', ask: (question: string) => Promise<SpokenReply | null>) {
  const [phase, setPhase] = useState<TalkPhase>('off');
  const [note, setNote] = useState<TalkNote>('none');
  const askRef = useRef(ask);
  useEffect(() => {
    askRef.current = ask;
  }, [ask]);

  // The conversation itself. It lives outside of React's drawing: the mic reports ten times a second.
  const engine = useRef<ReturnType<typeof createEngine> | null>(null);
  const options = useRef({ appLocale, style });
  useEffect(() => {
    options.current = { appLocale, style };
  }, [appLocale, style]);

  const begin = useCallback(() => {
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => undefined);
    engine.current?.end();
    engine.current = createEngine({
      mic,
      options: () => options.current,
      ask: (q) => askRef.current(q),
      show: (p, n) => {
        setPhase(p);
        setNote(n);
      },
    });
    engine.current.open();
  }, [mic]);

  const end = useCallback(() => {
    engine.current?.end();
    engine.current = null;
    void deactivateKeepAwake(KEEP_AWAKE).catch(() => undefined);
    setNote('none');
    setPhase('off');
  }, []);

  const tap = useCallback(() => engine.current?.tap(), []);
  const answered = useCallback(() => engine.current?.answered(), []);
  useEffect(() => () => engine.current?.end(), []);

  return useMemo(() => ({ phase, note, begin, end, tap, answered }), [phase, note, begin, end, tap, answered]);
}

interface EngineParts {
  mic: Mic;
  options: () => { appLocale: string; style: 'mix' | 'pure' };
  ask: (question: string) => Promise<SpokenReply | null>;
  show: (phase: TalkPhase, note: TalkNote) => void;
}

/** Exported for the tests. */
export function createEngine({ mic, options, ask, show }: EngineParts) {
  let phase: TalkPhase = 'off';
  let ended = false;
  let run = 0; // every answer checks it: one that was overtaken is never spoken
  let subscription: { remove(): void } | null = null;
  let room: number[] = []; // the last readings without a voice
  let lately: number[] = [];
  let turn = createTurnDetector();
  let turnMs = 0;
  let saidFrom: number | null = null; // where in this turn the voice began
  let cutIn = createInterruptDetector([]);
  let held = false; // Saathi's voice waits: is somebody really cutting in?
  let voiceOver = true; // Saathi has said it all
  let writingMs = 0; // how long the part is that is being written down
  let spoken: SpokenReply | null = null;
  let asking: Promise<unknown> = Promise.resolve();
  let answering: Promise<SpokenReply | null> | null = null;
  const near = createNearVoice(); // how loud the person talking is: a TV or people further away are quieter
  let said: number[] = []; // the loudness of what is being said in this turn
  let idleMs = 0; // since the last words; noises do not count
  let overtaken: Promise<SpokenReply | null> | null = null; // an answer that a sound got in the way of

  const go = (next: TalkPhase, note: TalkNote = 'none') => {
    phase = next;
    if (!ended) show(next, note);
  };

  const newTurn = (voice: number[] = []) => {
    turn = createTurnDetector({ room, voice, near: near.line(), nothingMs: Math.max(IDLE_MS - idleMs, 3_000) });
    turnMs = 0;
    said = [...voice];
    saidFrom = voice.length ? -voice.length * TICK_MS : null;
  };

  const listen = (note: TalkNote = 'none') => {
    newTurn();
    go('listening', note);
  };

  const close = (note: TalkNote) => {
    run++;
    held = false;
    stopVoice();
    subscription?.remove();
    subscription = null;
    TalkAudio?.stop();
    mic.levels.set((old) => old.map(() => 0));
    go('paused', note);
  };

  const open = async () => {
    const id = ++run;
    idleMs = 0;
    overtaken = null;
    room = [];
    go('listening');
    if (!(await mic.allow())) {
      if (id === run && !ended) go('paused', 'denied');
      return;
    }
    if (id !== run || ended) return;
    stopVoice();
    const ok = await TalkAudio?.start().catch(() => false);
    if (id !== run || ended) {
      if (ended) TalkAudio?.stop();
      return;
    }
    if (!ok) return go('paused', 'error');
    subscription?.remove();
    subscription = TalkAudio?.addListener('level', ({ level, tone }) => hear(level, tone)) ?? null;
    listen();
    void haptic.tap();
  };

  const hear = (level: number, tone?: number) => {
    if (ended) return;
    mic.levels.set((old) => [...old.slice(1), phase === 'speaking' ? 0 : loudness(level)]);
    lately = [...lately.slice(-9), level];

    if (phase === 'speaking') {
      if (!cutIn(level, tone)) return;
      // hold Saathi at once; whether it was a word is known a moment later
      held = holdVoice();
      newTurn(lately.slice(-6));
      return go('listening');
    }
    if (phase !== 'listening' && phase !== 'writing' && phase !== 'thinking') return;

    turnMs += TICK_MS;
    const state: TurnState = turn(level, turnMs, tone);
    if (state === 'waiting') {
      if (!isNearVoice(level, tone ?? 1, near.line())) room = [...room.slice(-79), level];
      if (phase === 'listening') {
        idleMs += TICK_MS;
        if (idleMs === RELAX_MS) {
          near.relax();
          newTurn();
        }
      }
    }
    if (state === 'speaking') {
      if (saidFrom === null) {
        saidFrom = turnMs - 300;
        said = lately.slice(-3);
      } else said.push(level);
    }
    if (phase === 'listening') {
      if (state === 'done') void finish();
      else if (state === 'nothing') close('quiet');
    } else if (state === 'speaking') {
      // The family goes on while Saathi writes or thinks: the answer will only be written, and Saathi listens again.
      run++;
      // the first part was not written yet: both parts belong together
      if (phase === 'writing') saidFrom = -writingMs;
      // the answer is on its way: should this be only a noise, it is still spoken
      else overtaken = answering;
      go('listening');
    } else if (state === 'nothing' || state === 'done') {
      newTurn();
    }
  };

  /** Something is louder than the room at this moment. */
  const soundNow = () => {
    const usual = [...room].sort((a, b) => a - b)[Math.floor(room.length / 2)] ?? -50;
    return lately.slice(-3).some((level) => level > Math.max(usual, -60) + 10);
  };

  const finish = async () => {
    const id = ++run;
    writingMs = turnMs - (saidFrom ?? 0);
    const ms = Math.min(writingMs + LEAD_MS, LONGEST_MS);
    const levels = said;
    newTurn();
    go('writing');
    let text: string;
    try {
      const audio = await TalkAudio?.take(ms);
      if (id !== run || ended) return;
      if (!audio) throw new Error('no sound');
      text = await transcribeAudio(audio, 'audio/aac', options().style);
    } catch (e) {
      console.warn(`[saathi] talk: ${(e as Error).message}`);
      if (id === run && !ended) close('text');
      return;
    }
    if (id !== run || ended) return;
    if (text && soundNow()) await new Promise((resolve) => setTimeout(resolve, GOES_ON_MS));
    if (id !== run || ended) return;
    if (!text || (held && spoken && isEcho(text, spoken.text, spoken.written))) return noWords(text ? [] : levels);
    near.words(levels);
    idleMs = 0;
    overtaken = null;
    if (held) stopVoice();
    held = false;

    go('thinking');
    // an answer that was overtaken is still written first; what was said is always asked, whatever is heard meanwhile
    const answer = asking.catch(() => undefined).then(() => (ended ? null : ask(text)));
    asking = answer;
    answering = answer;
    const reply = await answer;
    if (id !== run || ended) return;
    if (!reply) return close('error');
    speak(reply);
  };

  /** A noise, or Saathi's own voice: go on as if nothing was heard. */
  const noWords = (levels: number[]) => {
    near.noWords(levels);
    if (held && !voiceOver) {
      held = false;
      cutIn = createInterruptDetector(room, near.line());
      go('speaking');
      return resumeVoice();
    }
    if (held) {
      held = false;
      return listen();
    }
    if (overtaken) return void speakLater(overtaken);
    listen();
  };

  /** It was only a noise that came in while Saathi was thinking: the answer is spoken all the same. */
  const speakLater = async (answer: Promise<SpokenReply | null>) => {
    const id = ++run;
    overtaken = null;
    answering = answer;
    newTurn();
    go('thinking');
    const reply = await answer.catch(() => null);
    if (id !== run || ended) return;
    if (!reply) return close('error');
    speak(reply);
  };

  const speak = (reply: SpokenReply) => {
    spoken = reply;
    held = false;
    idleMs = 0;
    cutIn = createInterruptDetector(room, near.line());
    voiceOver = false;
    go('speaking');
    playVoice(reply.text, options().appLocale, () => {
      voiceOver = true;
      // somebody cut in at the very last word: that turn goes on
      if (!ended && phase === 'speaking') listen(reply.needsTap ? 'answer' : 'none');
    });
  };

  return {
    open: () => void open(),
    end: () => {
      ended = true;
      run++;
      subscription?.remove();
      stopVoice();
      TalkAudio?.stop();
    },
    /** Yes or No was tapped: the conversation goes on. */
    answered: () => {
      if (phase === 'listening') go('listening');
      else if (phase === 'paused') void open();
    },
    /** The big round button: finish now, interrupt Saathi, or talk again. */
    tap: () => {
      if (phase === 'listening') {
        if (saidFrom !== null) void finish();
        else close('quiet');
      } else if (phase === 'speaking') {
        run++;
        stopVoice();
        listen();
      } else if (phase === 'paused') {
        void open();
      }
    },
  };
}
