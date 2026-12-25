import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { apiUrl } from '@/lib/config';

/** The words in a recording, in the language they were said. The recording is deleted from the phone afterwards. */
export async function transcribeRecording(uri: string, style: 'mix' | 'pure'): Promise<string> {
  let audio: string;
  let mime = 'audio/m4a';
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    mime = blob.type || 'audio/webm';
    audio = toBase64(await blob.arrayBuffer());
    URL.revokeObjectURL(uri);
  } else {
    try {
      audio = toBase64(await new File(uri).arrayBuffer());
    } finally {
      deleteRecording(uri);
    }
  }
  return transcribeAudio(audio, mime, style);
}

/** The words in a sound (base64), in the language they were said. */
export async function transcribeAudio(audio: string, mime: string, style: 'mix' | 'pure'): Promise<string> {
  const url = apiUrl('/api/saathi/transcribe');
  if (!url) throw new Error('no server');
  const body = JSON.stringify({ audio, mime, style });
  const post = async () => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    if (!res.ok) throw new Error(`transcribe ${res.status}`);
    return String((await res.json()).text ?? '').trim();
  };
  try {
    return await post();
  } catch {
    await new Promise((r) => setTimeout(r, 800));
    return post();
  }
}

export function deleteRecording(uri: string | null) {
  if (!uri) return;
  try {
    if (Platform.OS === 'web') URL.revokeObjectURL(uri);
    else new File(uri).delete();
  } catch {
    // already gone: it was only in the cache folder
  }
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  return btoa(parts.join(''));
}
