// The two push notifications the apps use. The text is fixed here, so callers cannot send arbitrary messages.
//  request:      family phones on the feeder: "DISCOM is asking for help this evening..."
//                (Expo tokens: the family app shows its grid request sheet; FCM tokens: opens /home)
//  feeder alert: DISCOM phones: "Feeder 2 above 90% loading"
import { isExpoToken, sendExpoPush } from "./expoPush";
import { fcmConfigured, sendPush } from "./fcm";
import { serverSelect } from "./supabaseAdmin";

const DR_TEXT = "DISCOM is asking for help this evening: your AC stays at 28 °C until about midnight and the fan goes up. Accept?";

async function sendAll(tokens: string[], title: string, body: string, route: string, expoData: Record<string, string | number>, channelId: string) {
  const expo = tokens.filter(isExpoToken);
  const fcm = tokens.filter((t) => !isExpoToken(t));
  const [a, b] = await Promise.all([
    expo.length ? sendExpoPush(expo, { title, body, data: { ...expoData, route }, channelId }) : 0,
    fcm.length && fcmConfigured() ? sendPush(fcm, { title, body, route }) : 0,
  ]);
  return { sent: a + b, expo: expo.length, fcm: fcm.length };
}

export async function notifyFamilies(feeder: string, start: number) {
  const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.family&feeder=eq.${feeder}`);
  // the family app turns this into the same request as the DISCOM topic (id dr-<start>), so it is shown once
  return sendAll(rows.map((x) => x.token), "ThandaGrid", DR_TEXT, "/home?help=1", { kind: "grid-request", id: `dr-${start}`, message: DR_TEXT, credits: 0 }, "grid-requests");
}

export async function notifyDiscom(feeder: string, loading: number) {
  const text = `Feeder ${feeder.slice(1)} above 90% loading (${loading}%, simulated)`;
  const rows = await serverSelect<{ token: string }>(`push_tokens?select=token&role=eq.discom`);
  return sendAll(rows.map((x) => x.token), "ThandaGrid DISCOM", text, `/discom?feeder=${feeder}`, { kind: "feeder-alert", feeder }, "alerts");
}
