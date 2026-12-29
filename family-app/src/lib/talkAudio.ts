import { requireOptionalNativeModule, type NativeModule } from 'expo';

type TalkAudioEvents = {
  /** every 100 ms: the loudness of the mic (dBFS), and how much it sounds like a voice (0 to 1) */
  level(event: { level: number; tone?: number }): void;
  voice(event: { id: number; state: 'start' | 'end' | 'error'; message?: string | null }): void;
};

declare class TalkAudioModule extends NativeModule<TalkAudioEvents> {
  start(): Promise<boolean>;
  stop(): void;
  take(ms: number): Promise<string>;
  speak(id: number, url: string, text: string): void;
  pauseVoice(): void;
  resumeVoice(): void;
  stopVoice(): void;
}

/** Mic and voice at the same time (modules/talk-audio, Android). Null in a browser: there they take turns. */
export const TalkAudio = requireOptionalNativeModule<TalkAudioModule>('TalkAudio');
