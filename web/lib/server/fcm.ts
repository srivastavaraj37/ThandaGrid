// Firebase Cloud Messaging (HTTP v1) without extra libraries: sign a service-account JWT, swap it for an
// access token, send one message per device token. Credentials: FIREBASE_SERVICE_ACCOUNT (JSON or base64 JSON).

import { createSign } from "node:crypto";

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function account(): ServiceAccount | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const text = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const fcmConfigured = () => !!account();

let cached: { token: string; exp: number } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const unsigned = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = createSign("RSA-SHA256").update(unsigned).sign(sa.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  if (!res.ok) throw new Error(`Google auth ${res.status}`);
  const data = await res.json();
  cached = { token: data.access_token, exp: Date.now() + data.expires_in * 1000 };
  return cached.token;
}

export interface PushMessage {
  title: string;
  body: string;
  route: string; // screen to open when tapped
}

/** Sends to each token; returns how many succeeded. */
export async function sendPush(tokens: string[], msg: PushMessage): Promise<number> {
  const sa = account();
  if (!sa || tokens.length === 0) return 0;
  const token = await accessToken(sa);
  const results = await Promise.all(
    tokens.map((t) =>
      fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST",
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
