import { requireOptionalNativeModule, type NativeModule } from 'expo';

type TalkAudioEvents = {
  /** loudness of the mic every 100 ms (dBFS) */
  level(event: { level: number }): void;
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
