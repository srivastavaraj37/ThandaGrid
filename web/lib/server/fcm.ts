// Firebase Cloud Messaging (HTTP v1) without extra libraries: sign a service-account JWT, swap it for an
// access token, send one message per device token. Credentials: FIREBASE_SERVICE_ACCOUNT (JSON or base64 JSON).

import { googleAccessToken, serviceAccount } from "./google";

export const fcmConfigured = () => !!serviceAccount();

export interface PushMessage {
  title: string;
  body: string;
  route: string; // screen to open when tapped
}

/** Sends to each token; returns how many succeeded. */
export async function sendPush(tokens: string[], msg: PushMessage): Promise<number> {
  const sa = serviceAccount();
  if (!sa || tokens.length === 0) return 0;
  const token = await googleAccessToken(sa, "https://www.googleapis.com/auth/firebase.messaging");
  const results = await Promise.all(
    tokens.map((t) =>
      fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
        signal: AbortSignal.timeout(10_000),
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            token: t,
            notification: { title: msg.title, body: msg.body },
            data: { route: msg.route },
            android: { priority: "high", notification: { channel_id: "alerts", click_action: "OPEN_APP" } },
          },
        }),
      }).then((r) => r.ok),
    ),
  );
  return results.filter(Boolean).length;
}
