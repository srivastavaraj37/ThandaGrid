// Public (browser) configuration. Secrets never go here: server-only keys are read in app/api routes.

/** Template placeholders from .env.example ("your-cluster", "your-project") count as not set. */
export const real = (v: string | undefined) => (v && !/your-/i.test(v) ? v : "");

/** True only in the DISCOM Android app build (scripts/build-app.mjs): it opens on the dashboard. */
export const isDiscomApp = process.env.NEXT_PUBLIC_DISCOM_APP === "1";

export const config = {
  /** The one real ThandaPuck. */
  deviceId: process.env.NEXT_PUBLIC_DEVICE_ID || "tgpuck-01",
  /** Feeder the real device is assigned to (simulated Feeder 1). */
  deviceFeeder: "f1",
  mqtt: {
    /** EMQX Cloud Serverless: wss://<deployment>.emqxsl.com:8084/mqtt */
    url: real(process.env.NEXT_PUBLIC_MQTT_URL),
    username: process.env.NEXT_PUBLIC_MQTT_USERNAME || "",
    password: process.env.NEXT_PUBLIC_MQTT_PASSWORD || "",
  },
  supabase: {
    url: real(process.env.NEXT_PUBLIC_SUPABASE_URL),
    anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "",
  },
  /** Base URL for API routes. Empty on the website (same origin); the Android app sets the deployed URL. */
  apiBase: real(process.env.NEXT_PUBLIC_API_BASE),
  /** The demo video (set when it is published). Empty hides the link. */
  demoVideo: real(process.env.NEXT_PUBLIC_DEMO_VIDEO_URL),
  repoUrl: process.env.NEXT_PUBLIC_REPO_URL || "",
} as const;

export const mqttConfigured = () => !!(config.mqtt.url && config.mqtt.username);
export const supabaseConfigured = () => !!(config.supabase.url && config.supabase.anonKey);
export const apiUrl = (path: string) => `${config.apiBase}${path}`;
