import { config } from '@/lib/config';
import type { ConnectionState, PuckCommand, Telemetry } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';

export interface TransportHandlers {
  onTelemetry: (telemetry: Telemetry) => void;
  onConnection: (state: ConnectionState, error?: string | null) => void;
}

export interface TransportStartOptions {
  initialTelemetry?: Telemetry;
  online?: boolean;
}

export interface PuckTransport {
  start(deviceId: string, handlers: TransportHandlers, options?: TransportStartOptions): Promise<void>;
  send(deviceId: string, command: PuckCommand): Promise<void>;
  stop(): void;
}

/** A simulated puck: the app is fully usable with no hardware and no network. */
export class MockPuckTransport implements PuckTransport {
  private state: Telemetry = { ...INITIAL_TELEMETRY };
  private handlers: TransportHandlers | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private restoreTemp: number | null = null;
  private online = true;

  async start(
    _deviceId: string,
    handlers: TransportHandlers,
    options?: TransportStartOptions,
  ): Promise<void> {
    this.handlers = handlers;
    this.online = options?.online ?? true;
    this.state = { ...(options?.initialTelemetry ?? INITIAL_TELEMETRY) };
    handlers.onConnection(this.online ? 'online' : 'offline');
    handlers.onTelemetry({ ...this.state, ts: this.online ? Date.now() : this.state.ts });

    this.timer = setInterval(() => this.tick(), 2500);
  }

  private tick() {
    const now = Date.now();

    if (this.restoreTemp !== null && this.state.overrideUntil !== null && now >= this.state.overrideUntil) {
      this.state = {
        ...this.state,
        setTemp: this.restoreTemp,
        fan: 'low',
        overrideUntil: null,
      };
      this.restoreTemp = null;
    }

    const target = this.state.acOn ? this.state.setTemp - 0.4 : 31.2;
    const step = this.state.acOn ? 0.11 : 0.06;
    const drift = Math.sin(now / 18_000) * 0.06;
    const temp = this.state.temp + (target - this.state.temp) * step + drift;

    this.state = {
      ...this.state,
      temp: Number(Math.min(34, Math.max(22, temp)).toFixed(1)),
      humidity: Number(
        Math.min(72, Math.max(48, this.state.humidity + Math.sin(now / 24_000) * 0.25)).toFixed(0),
      ),
      ts: now,
    };

    if (this.online) this.handlers?.onTelemetry({ ...this.state });
  }

  async send(_deviceId: string, command: PuckCommand): Promise<void> {
    const now = Date.now();
    if (command.override !== null && command.override !== this.state.overrideUntil) {
      this.restoreTemp = this.state.setTemp;
    }
    if (command.override === null && this.restoreTemp !== null) {
      this.restoreTemp = null;
    }

    this.state = {
      ...this.state,
      acOn: command.power,
      setTemp: command.setTemp,
      fan: command.fan,
      mode: command.mode,
      overrideUntil: command.override,
      ts: now,
    };
    this.handlers?.onTelemetry({ ...this.state });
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

/** MQTT over WebSockets. Only created in live mode; mock mode never imports mqtt.js. */
export class MqttPuckTransport implements PuckTransport {
  private client: import('mqtt').MqttClient | null = null;
  private handlers: TransportHandlers | null = null;
  private activeTopicDeviceId: string | null = null;

  async start(deviceId: string, handlers: TransportHandlers): Promise<void> {
    if (!config.mqttUrl) {
      handlers.onConnection('offline');
      return;
    }
    this.handlers = handlers;
    this.activeTopicDeviceId = deviceId;
    handlers.onConnection('connecting');

    try {
      // Static require ensures Metro bundles the self-contained browser/RN build.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mqttMod = require('mqtt/dist/mqtt.esm') as typeof import('mqtt') & {
        default?: typeof import('mqtt');
      };
      const connect = mqttMod.connect ?? mqttMod.default?.connect;
      if (!connect) {
        handlers.onConnection('offline', 'MQTT client missing connect()');
        return;
      }
      const client = connect(config.mqttUrl, {
        username: config.mqttUsername || undefined,
        password: config.mqttPassword || undefined,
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
            const msg = (event as { message?: string } | null)?.message || 'WebSocket error';
            handlers.onConnection('offline', msg);
          });
          ws.addEventListener('close', (event) => {
            const e = event as { code?: number; reason?: string } | null;
            if (e?.code && e.code !== 1000) {
              handlers.onConnection('offline', `WS closed ${e.code}${e.reason ? `: ${e.reason}` : ''}`);
            }
          });
          return ws as unknown as ReturnType<NonNullable<import('mqtt').IClientOptions['createWebsocket']>>;
        },
      });
      this.client = client;

      const upperId = deviceId.toUpperCase();
      const topics =
        upperId !== deviceId
          ? [`thanda/${deviceId}/telemetry`, `thanda/${upperId}/telemetry`]
          : [`thanda/${deviceId}/telemetry`];

      client.on('connect', () => {
        handlers.onConnection('online', null);
        for (const topic of topics) {
          client.subscribe(topic, { qos: 0 });
        }
      });
      client.on('reconnect', () => handlers.onConnection('connecting'));
      client.on('offline', () => handlers.onConnection('offline'));
      client.on('close', () => handlers.onConnection('offline'));
      client.on('error', (err) => handlers.onConnection('offline', err?.message ?? 'MQTT error'));

      client.on('message', (topic, payload) => {
        if (!topics.includes(topic)) return;
        const parts = topic.split('/');
        if (parts[1]) this.activeTopicDeviceId = parts[1];
        try {
          const data = JSON.parse(payload.toString()) as Partial<Telemetry>;
          if (typeof data.temp !== 'number' || typeof data.humidity !== 'number') return;
          handlers.onTelemetry({
            temp: data.temp,
            humidity: data.humidity,
            acOn: Boolean(data.acOn),
            setTemp: data.setTemp ?? 28,
            fan: data.fan ?? 'low',
            mode: data.mode ?? 'cool',
            overrideUntil: data.overrideUntil ?? null,
            ts: data.ts ?? Date.now(),
          });
        } catch {
          // Ignore malformed telemetry; the last known values stay on screen.
        }
      });
    } catch (err) {
      handlers.onConnection('offline', err instanceof Error ? err.message : 'MQTT init failed');
    }
  }

  async send(deviceId: string, command: PuckCommand): Promise<void> {
    if (!this.client?.connected) return;
    const targetId = this.activeTopicDeviceId ?? deviceId;
    this.client.publish(`thanda/${targetId}/cmd`, JSON.stringify(command), { qos: 0 });
  }

  stop() {
    this.client?.end(true);
    this.client = null;
    this.handlers = null;
  }
}

export function createPuckTransport(useMock = config.useMock): PuckTransport {
  return useMock ? new MockPuckTransport() : new MqttPuckTransport();
}
