import { config } from '@/lib/config';
import type { ConnectionState, Telemetry } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';
import { asDemoReading } from '@/lib/liveState';
import { Controller, Mode } from '@/lib/tg-logic';
import {
  type DrMessage,
  FAN_FROM_PUCK,
  FEEDER_ID,
  fromPuckTelemetry,
  isPuckTelemetry,
  type PuckCmd,
  type PuckMode,
  topicId,
  topics,
} from '@/lib/thandaContract';

export interface TransportHandlers {
  onTelemetry: (telemetry: Telemetry) => void;
  onConnection: (state: ConnectionState, error?: string | null) => void;
  /** DISCOM help request for the puck's feeder (null when cleared). */
  onGridRequest?: (dr: DrMessage | null) => void;
}

export interface TransportStartOptions {
  initialTelemetry?: Telemetry;
  online?: boolean;
}

export interface PuckTransport {
  start(deviceId: string, handlers: TransportHandlers, options?: TransportStartOptions): Promise<void>;
  /** Sends one command to the puck. Resolves false when it could not be sent (offline). */
  command(deviceId: string, cmd: PuckCmd): Promise<boolean>;
  stop(): void;
}

const MODE_NAMES: Record<Mode, PuckMode> = {
  [Mode.OFF]: 'OFF',
  [Mode.NORMAL]: 'NORMAL',
  [Mode.PRE_COOL]: 'PRE_COOL',
  [Mode.PEAK]: 'PEAK',
  [Mode.EVENT]: 'EVENT',
  [Mode.COMFORT_GUARD]: 'COMFORT_GUARD',
  [Mode.USER_HOLD]: 'USER_HOLD',
};

const minuteOfDay = (ms = Date.now()) => {
  const d = new Date(ms);
  return d.getHours() * 60 + d.getMinutes();
};

/**
 * Demo puck. It runs the real comfort rules (tg-logic.ts, the same code as the firmware) against a simulated room,
 * so the app behaves exactly like it will with hardware. Everything it reports is SIMULATED and the app labels it so.
 */
export class MockPuckTransport implements PuckTransport {
  private ctrl = new Controller(1);
  private state: Telemetry = { ...INITIAL_TELEMETRY };
  private handlers: TransportHandlers | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private online = true;
  private acWanted = true;
  private pendingUserSet = -1;
  private eventUntil = 0;
  private lastStep = 0;
  private rh = 60;

  async start(_deviceId: string, handlers: TransportHandlers, options?: TransportStartOptions): Promise<void> {
    this.handlers = handlers;
    this.online = options?.online ?? true;
    this.state = asDemoReading({ ...(options?.initialTelemetry ?? INITIAL_TELEMETRY), overrideUntil: null });
    this.acWanted = this.state.acOn;
    this.rh = this.state.humidity;
    handlers.onConnection(this.online ? 'online' : 'offline');
    this.step();
    this.timer = setInterval(() => this.tick(), 2500);
  }

  /** One minute of the comfort rules. */
  private step() {
    const now = Date.now();
    this.lastStep = now;
    const out = this.ctrl.step({
      roomC: this.state.temp,
      roomRH: Math.round(this.rh),
      acWanted: this.acWanted,
      userSet: this.pendingUserSet,
      eventSignal: now < this.eventUntil,
      minuteOfDay: minuteOfDay(now),
    });
    // the family's choice is held for 2 hours (the comfort rules count it down in minutes)
    const overrideUntil =
      out.mode !== Mode.USER_HOLD
        ? null
        : this.pendingUserSet >= 16
          ? now + 2 * 3600_000
          : (this.state.overrideUntil ?? now + 2 * 3600_000);
    this.pendingUserSet = -1;
    this.state = {
      ...this.state,
      acOn: out.acOn,
      setTemp: out.setC,
      fan: FAN_FROM_PUCK[out.fanSpeed] ?? 'low',
      puckMode: MODE_NAMES[out.mode],
      slot: this.ctrl.spreadSlot(),
      overrideUntil,
      sensor: 'Simulated',
      ts: now,
    };
  }

  private tick() {
    const now = Date.now();
    // simulated room: drifts toward the AC setting when it runs, warms up when it is off
    const target = this.state.acOn ? this.state.setTemp - 0.3 : 31.2;
    const temp = this.state.temp + (target - this.state.temp) * (this.state.acOn ? 0.08 : 0.04) + Math.sin(now / 18_000) * 0.04;
    this.rh = Math.min(72, Math.max(45, this.rh + Math.sin(now / 24_000) * 0.2));
    this.state = { ...this.state, temp: Number(Math.min(34, Math.max(22, temp)).toFixed(1)), humidity: Math.round(this.rh), ts: now };
    if (now - this.lastStep >= 60_000) this.step();
    if (this.online) this.handlers?.onTelemetry({ ...this.state });
  }

  async command(_deviceId: string, cmd: PuckCmd): Promise<boolean> {
    if (!this.online) return false;
    if (cmd.type === 'FEEL_HOT') {
      this.acWanted = true;
      this.pendingUserSet = Math.max(16, (this.state.acOn ? this.state.setTemp : 27) - 2);
    } else if (cmd.type === 'AC') {
      this.acWanted = cmd.on;
    } else if (cmd.type === 'SET') {
      this.acWanted = true;
      this.pendingUserSet = Math.min(30, Math.max(16, Math.round(cmd.setC)));
    } else if (cmd.type === 'EVENT_REPLY') {
      // like a real DISCOM request: on until 12:45 AM, the comfort rules decide when 28 °C applies (6:30 PM to midnight)
      const m = minuteOfDay(Date.now());
      const toEnd = (24 * 60 + 45 - m + 24 * 60) % (24 * 60);
      this.eventUntil = cmd.accept ? Date.now() + toEnd * 60_000 : 0;
    }
    this.step();
    this.handlers?.onTelemetry({ ...this.state });
    return true;
  }

  /** Available for demos of the offline state. */
  setOnline(online: boolean) {
    this.online = online;
    this.handlers?.onConnection(online ? 'online' : 'offline');
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.handlers = null;
  }
}

/**
 * The real ThandaPuck over MQTT (EMQX Cloud Serverless: WebSockets + TLS on port 8084, path /mqtt).
 * "online" means the broker is connected AND the puck itself reports online; otherwise the app shows offline
 * with the last reading and when it arrived. Commands are not sent while offline.
 */
export class MqttPuckTransport implements PuckTransport {
  private client: import('mqtt').MqttClient | null = null;
  private handlers: TransportHandlers | null = null;
  private brokerUp = false;
  private puckOnline: boolean | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private overrideUntil: number | null = null;

  private emitConnection(error?: string | null) {
    if (!this.handlers) return;
    if (!this.brokerUp) this.handlers.onConnection('offline', error);
    else if (this.puckOnline === false) this.handlers.onConnection('offline', null);
    // the broker alone says nothing about the puck: wait for its status or a reading
    else if (this.puckOnline === null) this.handlers.onConnection('connecting', null);
    else this.handlers.onConnection('online', null);
  }

  async start(deviceId: string, handlers: TransportHandlers): Promise<void> {
    if (!config.mqttUrl) {
      handlers.onConnection('offline', 'live connection not set up');
      return;
    }
    this.handlers = handlers;
    handlers.onConnection('connecting');
    const id = topicId(deviceId);
    const subs = [topics.telemetry(id), topics.status(id), topics.dr(FEEDER_ID)];

    try {
      // Static require ensures Metro bundles the self-contained browser/RN build.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mqttMod = require('mqtt/dist/mqtt.esm') as typeof import('mqtt') & { default?: typeof import('mqtt') };
      const connect = mqttMod.connect ?? mqttMod.default?.connect;
      if (!connect) {
        handlers.onConnection('offline', 'MQTT client missing connect()');
        return;
      }
      const client = connect(config.mqttUrl, {
        username: config.mqttUsername || undefined,
        password: config.mqttPassword || undefined,
        clientId: `tg-app-${Math.random().toString(16).slice(2, 10)}`,
        keepalive: 30,
        clean: true,
        connectTimeout: 10_000,
        reconnectPeriod: 4000,
        protocolVersion: 4,
        forceNativeWebSocket: true,
        createWebsocket: (url, protocols) => {
          const ws = new WebSocket(url, protocols);
          ws.binaryType = 'arraybuffer';
          ws.addEventListener('error', (event) => {
            this.brokerUp = false;
            this.emitConnection((event as { message?: string } | null)?.message || 'WebSocket error');
          });
          return ws as unknown as ReturnType<NonNullable<import('mqtt').IClientOptions['createWebsocket']>>;
        },
      });
      this.client = client;

      client.on('connect', () => {
        this.brokerUp = true;
        this.emitConnection(null);
        client.subscribe(subs, { qos: 1 });
        if (this.statusTimer) clearTimeout(this.statusTimer);
        this.statusTimer = setTimeout(() => {
          if (this.puckOnline !== null) return;
          this.puckOnline = false;
          this.emitConnection();
        }, 12_000);
      });
      client.on('reconnect', () => handlers.onConnection('connecting'));
      client.on('offline', () => {
        this.brokerUp = false;
        this.emitConnection();
      });
      client.on('close', () => {
        this.brokerUp = false;
        this.emitConnection();
      });
      client.on('error', (err) => {
        this.brokerUp = false;
        this.emitConnection(err?.message ?? 'MQTT error');
      });

      client.on('message', (topic, payload) => {
        const text = payload.toString();
        try {
          if (topic === topics.status(id)) {
            this.puckOnline = text.trim().toLowerCase() !== 'offline';
            this.emitConnection();
          } else if (topic === topics.telemetry(id)) {
            const data = JSON.parse(text);
            if (!isPuckTelemetry(data)) return;
            if (data.mode !== 'USER_HOLD') this.overrideUntil = null;
            this.puckOnline = true;
            this.emitConnection();
            handlers.onTelemetry({ ...fromPuckTelemetry(data, this.overrideUntil), receivedAt: Date.now() });
          } else if (topic === topics.dr(FEEDER_ID)) {
            handlers.onGridRequest?.(text ? (JSON.parse(text) as DrMessage) : null);
          }
        } catch {
          // Malformed messages are ignored; the last real reading stays on screen with its time.
        }
      });
    } catch (err) {
      handlers.onConnection('offline', err instanceof Error ? err.message : 'MQTT init failed');
    }
  }

  async command(deviceId: string, cmd: PuckCmd): Promise<boolean> {
    if (!this.client?.connected || this.puckOnline === false) return false;
    if (cmd.type === 'FEEL_HOT' || cmd.type === 'SET') this.overrideUntil = Date.now() + 2 * 3600_000;
    await this.client.publishAsync(topics.cmd(topicId(deviceId)), JSON.stringify(cmd), { qos: 1 });
    return true;
  }

  stop() {
    if (this.statusTimer) clearTimeout(this.statusTimer);
    this.client?.end(true);
    this.client = null;
    this.handlers = null;
  }
}

export function createPuckTransport(useMock = config.useMock): PuckTransport {
  return useMock ? new MockPuckTransport() : new MqttPuckTransport();
}
