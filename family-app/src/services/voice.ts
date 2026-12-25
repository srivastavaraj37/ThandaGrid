import { Platform } from 'react-native';
import * as Speech from 'expo-speech';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { apiUrl } from '@/lib/config';
import { voiceLocale } from '@/lib/voiceTurn';

/** No sound by then (slow network, no internet): the phone's own voice reads it instead. */
const START_BY_MS = 6_000;

let player: AudioPlayer | null = null;
let blobUrl: string | null = null;
let run = 0;

/** Silence, whoever is speaking. */
export function stopVoice() {
  run++;
  release();
  void Speech.stop();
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

/** The phone plays while the sound still arrives; a browser cannot send the text along, so it gets the whole sound. */
async function soundSource(url: string, text: string) {
  if (Platform.OS !== 'web') return { uri: url, headers: { 'x-saathi-text': base64(text) } };
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
  if (!res.ok) throw new Error(`voice ${res.status}`);
  blobUrl = URL.createObjectURL(await res.blob());
  return { uri: blobUrl };
}

function release() {
  const p = player;
  player = null;
  if (p) {
    p.pause();
    p.remove();
  }
  if (blobUrl) URL.revokeObjectURL(blobUrl);
  blobUrl = null;
}

function base64(text: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}
