/**
 * All environment reads live here so Expo's `EXPO_PUBLIC_` inlining stays explicit.
 * Mock mode is the default: the whole app works without a puck or a Firebase project.
 */
export const config = {
  useMock: process.env.EXPO_PUBLIC_USE_MOCK !== 'false',
  mqttUrl: (process.env.EXPO_PUBLIC_MQTT_URL ?? '').trim(),
  mqttUsername: (process.env.EXPO_PUBLIC_MQTT_USERNAME ?? '').trim(),
  mqttPassword: (process.env.EXPO_PUBLIC_MQTT_PASSWORD ?? '').trim(),
  /** Base URL for web API routes (e.g. Saathi). Empty means same-origin/not configured. */
  apiBase: (process.env.EXPO_PUBLIC_API_BASE ?? '').trim().replace(/\/$/, ''),
  firebase: {
    apiKey: (process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '').trim(),
    authDomain: (process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '').trim(),
    projectId: (process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '').trim(),
    appId: (process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '').trim(),
    messagingSenderId: (process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
    storageBucket: (process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '').trim(),
  },
} as const;

export const firebaseConfigured = Boolean(
  config.firebase.apiKey && config.firebase.projectId && config.firebase.appId,
);
