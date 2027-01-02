// Expo push service, for the family app (family-app, expo-notifications). Free, no server key needed;
// set EXPO_ACCESS_TOKEN only if "enhanced push security" is turned on for the Expo project.

export const isExpoToken = (t: string) => /^Expo(nent)?PushToken\[[^\]]+\]$/.test(t);

export interface ExpoMessage {
  title: string;
  body: string;
  data: Record<string, string | number>;
  channelId?: string;
}

/** Sends one message to each token (in batches of 100, Expo's limit). Returns how many were accepted. */
export async function sendExpoPush(tokens: string[], msg: ExpoMessage): Promise<number> {
  let ok = 0;
  for (let i = 0; i < tokens.length; i += 100) {
    const batch = tokens.slice(i, i + 100).map((to) => ({ to, sound: "default", priority: "high", ...msg }));
    const res = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(process.env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${process.env.EXPO_ACCESS_TOKEN}` } : {}),
      },
      body: JSON.stringify(batch),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) continue;
    const data = (await res.json()) as { data?: { status?: string }[] };
    ok += (data.data ?? []).filter((d) => d.status === "ok").length;
  }
  return ok;
}
