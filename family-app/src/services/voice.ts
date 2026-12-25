import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { apiUrl } from '@/lib/config';
import { TalkAudio } from '@/lib/talkAudio';
import { voiceLocale } from '@/lib/voiceTurn';

/** No sound by then (slow network, no internet): the phone's own voice reads it instead. */
const START_BY_MS = 6_000;

let player: AudioPlayer | null = null;
let blobUrl: string | null = null;
let run = 0;
let listener: { remove(): void } | null = null;
/** our own voice is playing, so it can be held and go on */
let canHold = false;

/** Silence, whoever is speaking. */
export function stopVoice() {
  run++;
  release();
  void Speech.stop();
}

/** Holds the voice while the family may be cutting in. False when it cannot go on afterwards (it is then stopped). */
export function holdVoice(): boolean {
  if (!canHold || !TalkAudio) {
    stopVoice();
    return false;
  }
  TalkAudio.pauseVoice();
  return true;
}

/** It was only a noise: Saathi goes on where it stopped. */
export function resumeVoice() {
  TalkAudio?.resumeVoice();
}

/** Reads a text aloud with Saathi's Indian voice, from our server. `onDone` also comes when nothing could be played. */
export function playVoice(text: string, appLocale: string, onDone?: () => void) {
  stopVoice();
  const id = run;
  let over = false;
  const finish = () => {
    if (over || id !== run) return;
    over = true;
    release();
    onDone?.();
  };
  const phoneVoice = (why: string) => {
    if (over || id !== run) return;
    console.warn(`[saathi] voice: ${why}, using the phone's voice`);
    release();
    // a phone without this voice may never say it has finished
    const watchdog = setTimeout(finish, 8_000 + text.length * 150);
    const done = () => {
      clearTimeout(watchdog);
      finish();
    };
    Speech.speak(text, { language: voiceLocale(text, appLocale), rate: 0.95, onDone: done, onError: done });
  };

  const url = apiUrl('/api/saathi/voice');
  if (!url) return phoneVoice('no server');
  let started = false;
  const late = setTimeout(() => {
    if (!started) phoneVoice('no sound yet');
  }, START_BY_MS);

  if (TalkAudio) {
    listener = TalkAudio.addListener('voice', (event) => {
      if (event.id !== id || id !== run || over) return;
      if (event.state === 'start') {
        started = true;
        canHold = true;
        clearTimeout(late);
      } else if (event.state === 'end' || started) {
        clearTimeout(late);
        finish();
      } else {
        clearTimeout(late);
        phoneVoice(event.message ?? 'failed');
      }
    });
    TalkAudio.speak(id, url, text);
    return;
  }

  void (async () => {
    try {
      const source = await soundSource(url, text);
      if (over || id !== run) return;
      const p = createAudioPlayer(source, { updateInterval: 200 });
      player = p;
      p.addListener('playbackStatusUpdate', (status) => {
        if (player !== p) return;
        if (status.error && !started) {
          clearTimeout(late);
          phoneVoice(status.error);
        } else if (status.didJustFinish || status.error) {
          finish();
        } else if (status.playing && status.currentTime > 0 && !started) {
          started = true;
          clearTimeout(late);
          // the sound stopped coming in the middle: never leave the conversation hanging
          setTimeout(finish, 15_000 + text.length * 200);
        }
      });
      p.play();
    } catch (e) {
      clearTimeout(late);
      phoneVoice((e as Error).message);
    }
  })();
}

/** Without our own sound module the player gets the whole sound at once: only then does it know when it is over. */
async function soundSource(url: string, text: string) {
  if (Platform.OS !== 'web') throw new Error('no sound module');
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!res.ok) throw new Error(`voice ${res.status}`);
  blobUrl = URL.createObjectURL(await res.blob());
  return { uri: blobUrl };
}

function release() {
  listener?.remove();
  listener = null;
  canHold = false;
  TalkAudio?.stopVoice();
  const p = player;
  player = null;
  if (p) {
    p.pause();
    p.remove();
  }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = null;
}
