// Sends a grid help request to the pucks and phones on a feeder over MQTT, with the server's own EMQX account.
// Browsers have no right to publish on this topic (EMQX rules, see SETUP.md), so only a signed-in request gets here.
import "server-only";
import { type DrMessage, topics } from "../contract";

/** true only when the broker confirmed it. MQTT 5, because older versions stay silent when a rule refuses the message. */
export async function publishDr(feeder: string, dr: DrMessage): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_MQTT_URL;
  const username = process.env.MQTT_SERVER_USERNAME;
  const password = process.env.MQTT_SERVER_PASSWORD;
  if (!url || !username || !password) return false;
  const mqtt = (await import("mqtt")).default;
  const client = mqtt.connect(url, {
    username,
    password,
    protocolVersion: 5,
    clientId: `tg-server-${Math.random().toString(16).slice(2, 10)}`,
    reconnectPeriod: 0,
    connectTimeout: 6000,
  });
  try {
    return await new Promise<boolean>((done) => {
      const timer = setTimeout(() => done(false), 8000);
      const end = (ok: boolean) => {
        clearTimeout(timer);
        done(ok);
      };
      client.on("error", () => end(false));
      client.on("close", () => end(false));
      // retained, so a puck that reconnects still sees the request
      client.on("connect", () => client.publish(topics.dr(feeder), JSON.stringify(dr), { qos: 1, retain: true }, (err) => end(!err)));
    });
  } finally {
    client.end(true);
  }
}
