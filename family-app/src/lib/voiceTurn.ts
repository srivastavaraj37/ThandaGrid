import type { Language } from '@/i18n/translate';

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
const STEADY = 18; // readings (1.8 s) without the ups and downs of speech: that is a fan, not a voice
const WINDOW = 80; // readings (about 8 s) that say how loud the room is

/** The value that a share `q` (0 to 1) of the readings is below: one odd reading does not move it. */
const share = (list: number[], q: number) => {
  const sorted = [...list].sort((x, y) => x - y);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
};

export function createTurnDetector() {
  let recent: number[] = [];
  let voice: number[] = [];
  let voiceMs = 0;
  let quietMs = 0;
  let lastAt = 0;
  let state: TurnState = 'waiting';

  /** `level` in dBFS, or undefined when the device gives none; `at` is ms since the recording started. */
  return (level: number | undefined, at: number): TurnState => {
    if (state === 'done' || state === 'nothing') return state;
    const dt = Math.min(Math.max(at - lastAt, 0), 400);
    lastAt = at;
    if (at >= MAX_MS) return (state = state === 'speaking' ? 'done' : 'nothing');
    // no loudness from this device: the family taps when finished
    if (level === undefined || Number.isNaN(level)) return state;

    // total silence (noise cancelling) is a pause, but says nothing about the room's own noise
    const silent = level < -100;
    if (!silent && at > SETTLE_MS) recent = [...recent.slice(1 - WINDOW), level];
    const room = recent.length ? Math.min(share(recent, 0.15), -30) : -30;
    // Once somebody speaks, a pause is nearer to the room than to that voice. The phone turns its mic up in a pause,
    // so the room alone sounds louder then: a fixed step above it is not enough.
    const line = voice.length ? Math.max(room + LOUDER_BY, room + (share(voice, 0.8) - room) * 0.6) : room + LOUDER_BY;

    if (!silent && level > line) {
      voice.push(level);
      voiceMs += dt;
      quietMs = Math.max(0, quietMs - 3 * dt); // one noise does not start the pause again, talking on does
      if (voiceMs >= VOICE_MS) state = 'speaking';
    } else {
      quietMs += dt;
      if (state === 'waiting' && quietMs > 600) {
        quietMs = 600;
        voiceMs = 0;
        voice = [];
      }
      if (state === 'speaking' && quietMs >= PAUSE_MS) return (state = 'done');
    }
    if (state === 'speaking' && voice.length > STEADY) {
      const last = recent.slice(-STEADY);
      const steady = share(last, 0.85) - share(last, 0.15) < 9 && share(last, 0.5) < share(voice, 0.8) - 4;
      if (steady) return (state = 'done');
    }
    if (state === 'waiting' && at >= NOTHING_MS) return (state = 'nothing');
    return state;
  };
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
