import type { Language } from '../i18n/translate';

/**
 * Hears when the family has finished a sentence, from the loudness of the mic (dBFS, about -160 to 0).
 * A bedroom with an AC and a fan is never silent, so "quiet" is measured against the room itself, not a fixed number.
 */
export type TurnState = 'waiting' | 'speaking' | 'done' | 'nothing';

const LOUDER_BY = 10; // dB above the room's own noise that counts as a voice
const VOICE_MS = 250; // this much voice before it counts as talking (a click or a cough is shorter)
const PAUSE_MS = 1200; // a pause this long ends the turn
const NOTHING_MS = 9_000; // nobody spoke
const MAX_MS = 25_000; // whatever happens, Saathi answers after this long
const SETTLE_MS = 400; // a phone's mic starts with readings far quieter than the room
const SILENT = -100; // no sound at all: the mic is starting, or cancels everything
const QUIETEST = -60; // noise cancelling can make a room look dead silent: a rustle is still not a voice
const STEADY = 18; // readings (1.8 s) without the ups and downs of speech: that is a fan, not a voice
const WINDOW = 80; // readings (about 8 s) that say how loud the room is
const VOICED = 0.5; // how clear a tone is in the sound (0 to 1): a voice has one, a bang, a tap or a fan does not
const VOICED_READINGS = 2; // so many readings with a tone before a sound counts as somebody talking

/** The value that a share `q` (0 to 1) of the readings is below: one odd reading does not move it. */
const share = (list: number[], q: number) => {
  const sorted = [...list].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
};

/** Loud enough to be near the phone, and it sounds like a voice. Only for devices whose levels are known. */
export const isNearVoice = (level: number, tone: number, near: number): boolean => near !== -Infinity && tone >= VOICED && level > near;

interface TurnStart {
  /** what the room sounded like just before: the mic was already open */
  room?: number[];
  /** somebody is already talking, this loud */
  voice?: number[];
  nothingMs?: number;
  /** quieter than this is somebody or something further away (dBFS); left out when the device's levels are not known */
  near?: number;
}

export function createTurnDetector({ room: before = [], voice: talking = [], nothingMs = NOTHING_MS, near = -Infinity }: TurnStart = {}) {
  let recent: number[] = before.filter((level) => level > SILENT).slice(-WINDOW);
  let heard: number[] = [...recent]; // the same, with the near voice in it
  let voice: number[] = [...talking];
  let voiceMs = talking.length ? VOICE_MS : 0;
  let voiced = talking.length ? VOICED_READINGS : 0;
  let quietMs = 0;
  let lastAt = 0;
  let since = 0; // when the voice began
  let state: TurnState = talking.length ? 'speaking' : 'waiting';

  /**
   * `level` in dBFS, or undefined when the device gives none; `at` is ms since the recording started; `tone` says how
   * much the sound is like a voice (0 to 1), 1 when the device cannot tell.
   */
  return (level: number | undefined, at: number, tone = 1): TurnState => {
    if (state === 'done' || state === 'nothing') return state;
    const dt = Math.min(Math.max(at - lastAt, 0), 400);
    lastAt = at;
    // the 2 s: somebody who begins to talk at the very last moment is still heard
    if (state === 'speaking' ? at - since >= MAX_MS : at >= Math.max(MAX_MS, nothingMs) + 2_000) return (state = state === 'speaking' ? 'done' : 'nothing');
    // no loudness from this device: the family taps when finished
    if (level === undefined || Number.isNaN(level)) return state;

    // total silence (noise cancelling) is a pause, but says nothing about the room's own noise
    const silent = level <= SILENT;
    if (!silent && (before.length > 0 || at > SETTLE_MS)) {
      heard = [...heard.slice(1 - WINDOW), level];
      // somebody who talks from the first moment is not the room
      if (!isNearVoice(level, tone, near)) recent = [...recent.slice(1 - WINDOW), level];
    }
    const unknown = near === -Infinity ? -30 : near - LOUDER_BY;
    const room = recent.length ? Math.max(Math.min(share(recent, 0.15), -30), QUIETEST) : unknown;
    // Once somebody speaks, a pause is nearer to the room than to that voice. The phone turns its mic up in a pause,
    // so the room alone sounds louder then: a fixed step above it is not enough.
    const line = Math.max(near, voice.length ? Math.max(room + LOUDER_BY, room + (share(voice, 0.8) - room) * 0.6) : room + LOUDER_BY);

    if (!silent && level > line) {
      voice.push(level);
      voiceMs += dt;
      if (tone >= VOICED) voiced++;
      quietMs = Math.max(0, quietMs - 3 * dt); // one noise does not start the pause again, talking on does
      if (voiceMs >= VOICE_MS && voiced >= VOICED_READINGS && state === 'waiting') {
        state = 'speaking';
        since = at;
      }
    } else {
      quietMs += dt;
      if (state === 'waiting' && quietMs > 600) {
        quietMs = 600;
        voiceMs = 0;
        voiced = 0;
        voice = [];
      }
      if (state === 'speaking' && quietMs >= PAUSE_MS) return (state = 'done');
    }
    if (state === 'speaking' && voice.length > STEADY) {
      const last = heard.slice(-STEADY);
      const steady = share(last, 0.85) - share(last, 0.15) < 9 && share(last, 0.5) < share(voice, 0.8) - 4;
      if (steady) return (state = 'done');
    }
    if (state === 'waiting' && at >= nothingMs && !voice.length) return (state = 'nothing');
    return state;
  };
}

const ECHO_START = 4; // readings (0.4 s) in which the phone learns to take Saathi's voice out of the mic
const CUT_IN_WINDOW = 8; // readings
const CUT_IN = 4; // this many of them must be loud (echo cancelling cuts holes into a voice)
const CLEARLY = 10; // dB above the line: a voice this strong is the family, two readings in a row are enough
const CUT_IN_LEVEL = -46; // measured on a phone: Saathi's own voice leaves -69 or less, a voice across the desk -28 to -45

/**
 * Hears the family talk while Saathi is speaking. The phone takes Saathi's own voice out of the mic, but a little of it
 * can remain: a voice counts only when it is clearly louder than what was left over so far.
 */
export function createInterruptDetector(room: number[], near = -Infinity) {
  let left: number[] = [];
  let last: { loud: boolean; voiced: boolean }[] = [];
  let clear = 0; // strong voice readings in a row
  let count = 0;
  const quiet = room.length ? Math.max(share(room, 0.5), -60) : -50;

  return (level: number, tone = 1): boolean => {
    count++;
    const line = Math.max(quiet + 10, CUT_IN_LEVEL, near, left.length ? share(left, 0.9) + 8 : SILENT);
    const loud = level > line;
    if (!loud || count <= ECHO_START) left = [...left.slice(-39), level];
    if (count <= ECHO_START) return false;
    clear = tone >= VOICED && level > line + CLEARLY ? clear + 1 : 0;
    if (clear >= 2) return true;
    last = [...last.slice(1 - CUT_IN_WINDOW), { loud, voiced: loud && tone >= VOICED }];
    return last.filter((r) => r.loud).length >= CUT_IN && last.filter((r) => r.voiced).length >= VOICED_READINGS;
  };
}

const NEAR_START = -46; // measured on a phone: a voice across the desk is -28 to -45
const NEAR_LOUDEST = -32; // the line never goes higher: somebody who speaks softly must still get through
const QUIETER_BY = 12; // so much below the family's own voice is somebody further away, a TV or the kitchen

/**
 * Knows how loud the person talking with Saathi is. The phone is near them, so a TV or people further away are quieter.
 * Sounds that turned out to be no words push the line up, but never close to that person's own voice.
 */
export function createNearVoice() {
  let own: number | null = null;
  let noise = -Infinity;
  const loudOf = (levels: number[]) => share(levels, 0.8);
  return {
    /** Quieter than this is not the person talking with Saathi. */
    line: (): number => {
      const top = own === null ? NEAR_LOUDEST : Math.min(NEAR_LOUDEST, own - 6);
      return Math.max(NEAR_START, Math.min(top, Math.max(own === null ? NEAR_START : own - QUIETER_BY, noise + 3)));
    },
    /** These readings were words said to Saathi. */
    words: (levels: number[]) => {
      if (!levels.length) return;
      own = own === null ? loudOf(levels) : (own + loudOf(levels)) / 2;
      noise = -Infinity;
    },
    /** These readings were only noise. */
    noWords: (levels: number[]) => {
      if (levels.length) noise = Math.max(noise, loudOf(levels));
    },
    /** A long time without words: the person may have moved away from the phone, so softer voices count again. */
    relax: () => {
      own = null;
    },
  };
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}]+|\d+/gu) ?? [];

/** The mic only heard Saathi's own sentence: nearly all the words, in the same order, one after the other. */
export function isEcho(heard: string, ...said: string[]): boolean {
  const words = wordsOf(heard);
  if (words.length < 3) return false;
  return said.some((text) => {
    const own = wordsOf(text);
    let longest = 0;
    for (let i = 0; i < words.length; i++)
      for (let j = 0; j < own.length; j++) {
        let n = 0;
        while (i + n < words.length && words[i + n] === own[j + n]) n++;
        longest = Math.max(longest, n);
      }
    return longest >= words.length * 0.8;
  });
}

/** The phone voice that can read this text: chosen by its letters, else the app's language. */
export function voiceLocale(text: string, appLocale: string): string {
  const byLetters: [RegExp, string][] = [
    [/[\u0900-\u097F]/, 'hi-IN'],
    [/[\u0B80-\u0BFF]/, 'ta-IN'],
    [/[\u0980-\u09FF]/, 'bn-IN'],
    [/[\u0C00-\u0C7F]/, 'te-IN'],
    [/[\u0C80-\u0CFF]/, 'kn-IN'],
    [/[\u0D00-\u0D7F]/, 'ml-IN'],
    [/[\u0A80-\u0AFF]/, 'gu-IN'],
    [/[\u0A00-\u0A7F]/, 'pa-IN'],
  ];
  return byLetters.find(([re]) => re.test(text))?.[1] ?? appLocale;
}

/** Mic loudness as 0 to 1, for the moving bars. */
export const loudness = (level: number | undefined): number =>
  level === undefined || !Number.isFinite(level) ? 0 : Math.min(1, Math.max(0, (level + 50) / 42));

/** The app language nearest to a text, by its letters. English letters are English, or Hinglish that reads the same. */
export function languageOf(text: string, appLanguage: Language): Language {
  if (/[\u0900-\u097F]/.test(text)) return 'hindi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'tamil';
  return /[A-Za-z]{3}/.test(text) ? 'english' : appLanguage;
}
