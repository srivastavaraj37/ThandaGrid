/**
 * All environment reads live here so Expo's `EXPO_PUBLIC_` inlining stays explicit.
 * Mock mode is the default: the whole app works without a puck or a Firebase project.
 */
/** Template placeholders from .env.example ("your-cluster", "your-site") count as not set. */
const real = (v: string | undefined) => {
  const s = (v ?? '').trim();
  return /your-/i.test(s) ? '' : s;
};

export const config = {
  useMock: process.env.EXPO_PUBLIC_USE_MOCK !== 'false',
  mqttUrl: real(process.env.EXPO_PUBLIC_MQTT_URL),
  mqttUsername: (process.env.EXPO_PUBLIC_MQTT_USERNAME ?? '').trim(),
  mqttPassword: (process.env.EXPO_PUBLIC_MQTT_PASSWORD ?? '').trim(),
  /** Base URL for web API routes (e.g. Saathi). Empty means same-origin/not configured. */
  apiBase: real(process.env.EXPO_PUBLIC_API_BASE).replace(/\/$/, ''),
  /** the live line over port 443 (lib/liveLine.ts); both values are public ones, and without them it stays off */
  lineUrl: real(process.env.EXPO_PUBLIC_SUPABASE_URL).replace(/\/$/, ''),
  lineKey: (process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '').trim(),
  firebase: {
    apiKey: (process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '').trim(),
    authDomain: (process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '').trim(),
    projectId: (process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '').trim(),
    appId: (process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '').trim(),
    messagingSenderId: (process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    storageBucket: (process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '').trim(),
  },
} as const;

/**
 * Address of a ThandaGrid website API route. On the website the app is served next to the API (same origin);
 * native builds need EXPO_PUBLIC_API_BASE. Returns '' when there is no server to call.
 */
export function apiUrl(path: string): string {
  if (config.apiBase) return `${config.apiBase}${path}`;
  return typeof window !== 'undefined' && typeof document !== 'undefined' ? path : '';
}

export const firebaseConfigured = Boolean(
  config.firebase.apiKey && config.firebase.projectId && config.firebase.appId,
);
