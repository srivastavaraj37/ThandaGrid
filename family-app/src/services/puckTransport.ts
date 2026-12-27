import { AppState, Platform, type NativeEventSubscription } from 'react-native';
import { apiUrl, config } from '@/lib/config';
import { readJson, writeJson } from '@/services/storage';
import type { ConnectionState, Telemetry } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';
import { asDemoReading, CONNECTION_BLIP_MS, HOLD_MS, REQUEST_GRACE_MS } from '@/lib/liveState';
import { Controller, Mode } from '@/lib/tg-logic';
import { blendOffset, ComfortLearner, type CloudProfile } from '@/lib/tg-learn';
import { loadPuckKeys, signForPuck } from './puckKeys';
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
  [Mode.COOL_FAST]: 'COOL_FAST',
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
  // personal comfort, the same learning as the puck (tg-learn.ts), from the demo family's own choices
  private learner = new ComfortLearner();
  private profile: CloudProfile | null = null;
  // Learned 10 s after the last press, like the puck: 23, 22 ... 16 on the way to "cool me fast" is one wish, not eight.
  private choice: { at: number; want: number; base: number; temp: number; rh: number; minute: number; target?: number } | null = null;
  private nudge = 0; // "Too cold" / "Too warm", C on the setting, until learned or the plan moves on
  private acTimer: { at: number; on: boolean } | null = null;   // the family's timer, like the puck's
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

  /** What the demo family likes in this room, C against the 24 C start. */
  private pref() {
    return blendOffset(this.learner, this.profile, this.state.temp, Math.round(this.rh), minuteOfDay(Date.now()));
  }

  /** One minute of the comfort rules. `extra`: the family pressed something, so no minute is counted (as on the puck). */
  private step(extra = false) {
    const now = Date.now();
    if (!extra) this.lastStep = now;
    const minute = minuteOfDay(now);
    const rh = Math.round(this.rh);
    const userSet = this.pendingUserSet;
    this.pendingUserSet = -1;
    if (userSet >= 16) this.nudge = 0;
    const out = this.ctrl.step(
      { roomC: this.state.temp, roomRH: rh, acWanted: this.acWanted, userSet, eventSignal: now < this.eventUntil, minuteOfDay: minute, prefOffset: this.pref(), nudge: this.nudge },
      extra,
    );
    if (this.ctrl.nudgeOver()) this.nudge = 0;
    const held = out.mode === Mode.USER_HOLD;
    if (userSet >= 16) {
      const want = this.ctrl.lessonC();
      if (want >= 0 && out.acOn) this.choice = { at: now, want, base: this.ctrl.baseSet(), temp: this.state.temp, rh, minute };
      else if (held && this.choice) this.choice.at = now; // 16, then 17: still the same wish
      else this.choice = null;
    }
    this.state = {
      ...this.state,
      acOn: out.acOn,
      setTemp: out.setC,
      fan: FAN_FROM_PUCK[out.fanSpeed] ?? 'low',
      puckMode: MODE_NAMES[out.mode],
      slot: this.ctrl.spreadSlot(),
      // the family's choice is held for 2 hours (the comfort rules count it down in minutes)
      overrideUntil: !held ? null : userSet >= 16 ? now + HOLD_MS : (this.state.overrideUntil ?? now + HOLD_MS),
      learnN: this.learner.examples(),
      learnC: this.learner.examples() || this.profile ? this.pref() : undefined,
      wish: this.ctrl.wishSet(),
      profAt: this.profile?.at,
      profN: this.profile?.n,
      nudge: this.nudge || undefined,
      lim: !out.acOn ? undefined : out.setC <= 16 || out.mode === Mode.COOL_FAST ? 1 : out.setC >= 30 ? 2 : undefined,
      sensor: 'Simulated',
      ts: now,
    };
  }

  /** The family stopped pressing: their choice is learned. A tap shrinks by what was learned, so the AC stays put. */
  private learnChoice() {
    const c = this.choice!;
    this.choice = null;
    this.learner.learn(c.temp, c.rh, c.minute, c.want - c.base);
    if (c.target !== undefined && this.state.acOn) this.nudge = c.target - this.ctrl.planFor(this.pref());
    this.step(true);
  }

  private tick() {
    const now = Date.now();
    if (this.choice && now - this.choice.at > 10_000) this.learnChoice();
    // simulated room: drifts toward the AC setting when it runs, warms up when it is off
    const target = this.state.acOn ? this.state.setTemp - 0.3 : 31.2;
    const temp = this.state.temp + (target - this.state.temp) * (this.state.acOn ? 0.08 : 0.04) + Math.sin(now / 18_000) * 0.04;
    this.rh = Math.min(72, Math.max(45, this.rh + Math.sin(now / 24_000) * 0.2));
    this.state = { ...this.state, temp: Number(Math.min(34, Math.max(16, temp)).toFixed(1)), humidity: Math.round(this.rh), ts: now };
    if (this.acTimer && now >= this.acTimer.at) {
      this.acWanted = this.acTimer.on;
      this.acTimer = null;
      this.step();
    }
    // the simulated room cools within minutes, so the end of a fast cooling is checked on every tick
    if (now - this.lastStep >= 60_000 || (this.state.puckMode === 'COOL_FAST' && this.state.temp <= (this.state.wish ?? 24) + 0.3)) this.step();
    this.state = { ...this.state, timerAt: this.acTimer?.at, timerOn: this.acTimer?.on };
    if (this.online) this.handlers?.onTelemetry({ ...this.state });
  }

  async command(_deviceId: string, cmd: PuckCmd): Promise<boolean> {
    if (!this.online) return false;
    if (cmd.type === 'FEEL_HOT') {
      this.acWanted = true;
      this.pendingUserSet = Math.max(16, (this.state.acOn ? this.state.setTemp : this.ctrl.wishSet()) - 2);
    } else if (cmd.type === 'AC') {
      this.acWanted = cmd.on;
    } else if (cmd.type === 'SET') {
      this.acWanted = true;
      this.pendingUserSet = Math.min(30, Math.max(16, Math.round(cmd.setC)));
    } else if (cmd.type === 'PLAN') {
      if (this.choice?.target !== undefined) this.choice = null; // a tap undone at once is not learned
      if (this.ctrl.endHold() || this.nudge) this.ctrl.sendNow();
      this.nudge = 0;
    } else if (cmd.type === 'FEEDBACK') {
      if (!this.state.acOn) return true;
      const tapped = this.ctrl.tap(cmd.dir, this.pref(), this.nudge, this.choice?.want ?? -1);
      this.nudge = tapped.nudge;
      this.choice =
        tapped.wanted < 0
          ? null
          : {
              at: Date.now(),
              want: tapped.wanted,
              base: this.ctrl.baseSet(),
              temp: this.state.temp,
              rh: Math.round(this.rh),
              minute: minuteOfDay(Date.now()),
              target: Math.max(16, Math.min(30, this.ctrl.planFor(this.pref()) + this.nudge)),
            };
    } else if (cmd.type === 'LEARN_RESET') {
      this.learner.reset();
      this.choice = null;
      this.profile = null;
      this.nudge = 0;
    } else if (cmd.type === 'PROFILE') {
      this.profile = { v: 2, at: cmd.at, n: cmd.n, w: cmd.w, band: cmd.band };
    } else if (cmd.type === 'PROFILE_CLEAR') {
      this.profile = null;
    } else if (cmd.type === 'TIMER') {
      if (cmd.inMin >= 1 && cmd.inMin <= 24 * 60) this.acTimer = { at: Date.now() + cmd.inMin * 60_000, on: cmd.on };
    } else if (cmd.type === 'TIMER_CANCEL') {
      this.acTimer = null;
    } else if (cmd.type === 'EVENT_REPLY') {
      // like a real DISCOM request: on until 12:45 AM, the comfort rules decide when it counts (6:30 PM to midnight)
      const m = minuteOfDay(Date.now());
      const toEnd = (24 * 60 + 45 - m + 24 * 60) % (24 * 60);
      this.eventUntil = cmd.accept ? Date.now() + toEnd * 60_000 : 0;
      if (cmd.accept && this.ctrl.helpWindow(m)) {
        if (this.choice?.target !== undefined) this.choice = null;
        this.ctrl.endHold(); // "Help" is their newest choice
        this.nudge = 0;
      }
      this.ctrl.sendNow();
    }
    this.step(true);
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
const LOCAL_POLL_MS = 1000; // direct link: one reading a second while the app is open
const LOCAL_TIMEOUT_MS = 900;
const LOCAL_IDLE_MS = 10_000; // not on the puck's network (or the app is hidden): check now and then
const LOCAL_FAILS_BEFORE_SLOW = 3;
const LOCAL_FRESH_MS = 5000;
const SAVED_POLL_MS = 15_000; // website copy: the newest reading saved in the cloud, while MQTT is blocked

export class MqttPuckTransport implements PuckTransport {
  private client: import('mqtt').MqttClient | null = null;
  private handlers: TransportHandlers | null = null;
  private brokerUp = false;
  private puckOnline: boolean | null = null;
  private statusTimer: ReturnType<typeof setTimeout> | null = null;
  private overrideUntil: number | null = null;
  private holdAskedAt = 0;
  /** when the broker link dropped after the puck had been online (0 while it is up) */
  private droppedAt = 0;
  private blipTimer: ReturnType<typeof setTimeout> | null = null;
  private appStateSub: NativeEventSubscription | null = null;
  private shownOnline = false;
  // Direct link: the puck serves its latest reading at http://<ip>/t on the home Wi-Fi or the phone's hotspot.
  private localIp: string | null = null;
  private localTimer: ReturnType<typeof setTimeout> | null = null;
  private localFails = 0;
  private lastLocalAt = 0;
  private newestTs = 0;   // the puck's time of the newest reading shown
  private deviceKey = '';
  private drTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDrText = '-';
  private drDevice = '';
  private savedTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * DISCOM grid help request from the website over HTTPS, every 3 s while the app is open, only while MQTT is not
   * connected (some networks block the MQTT ports). The same handler as the MQTT message; a change is passed on once,
   * and handed to the puck at once over Wi-Fi (signed), so it reacts in seconds too.
   */
  private async pollDr() {
    this.drTimer = null;
    if (!this.handlers) return;
    const url = apiUrl(`/api/dr?feeder=${FEEDER_ID}`);
    if (url && !this.client?.connected && AppState.currentState === 'active') {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (res.ok) {
          const body = (await res.json()) as { dr?: DrMessage | null };
          const dr = body.dr && typeof body.dr.active === 'boolean' ? body.dr : null;
          const text = JSON.stringify(dr);
          if (text !== this.lastDrText && this.handlers) {
            this.lastDrText = text;
            this.handlers.onGridRequest?.(dr);
            // goes to the puck at once too (sending the same request twice does no harm)
            if (dr && this.drDevice) void this.command(this.drDevice, { type: 'DR', active: dr.active, start: dr.start, end: dr.end });
          }
        }
      } catch {
        // not reached: asked again next minute
      } finally {
        clearTimeout(timeout);
      }
    }
    if (this.handlers) this.drTimer = setTimeout(() => void this.pollDr(), 3000);
  }

  /**
   * Website copy only. A browser cannot use the puck's Wi-Fi link, so when the network also blocks MQTT it shows the
   * newest reading the puck saved over HTTPS (one a minute), with the puck's own time. It is never a way to send
   * commands: the connection stays "offline" for those.
   */
  private async pollSaved() {
    this.savedTimer = null;
    if (!this.handlers) return;
    const url = apiUrl(`/api/telemetry?device=${encodeURIComponent(topicId(this.drDevice))}`);
    if (url && !this.client?.connected && AppState.currentState === 'active') {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        const reading = res.ok ? ((await res.json()) as { reading?: unknown }).reading : null;
        if (this.handlers && isPuckTelemetry(reading) && reading.ts > this.newestTs) {
          this.newestTs = reading.ts;
          const t = fromPuckTelemetry(reading, null);
          this.handlers.onTelemetry({ ...t, receivedAt: Math.min(Date.now(), t.ts), saved: true });
        }
      } catch {
        // not reached: asked again soon; the last reading gets old by itself
      } finally {
        clearTimeout(timeout);
      }
    }
    if (this.handlers) this.savedTimer = setTimeout(() => void this.pollSaved(), SAVED_POLL_MS);
  }

  private localFresh() {
    return Date.now() - this.lastLocalAt < LOCAL_FRESH_MS;
  }

  /** One reading from the puck, from the cloud or the direct link: the same handling for both. */
  private takeReading(data: unknown, retained: boolean) {
    if (!this.handlers || !isPuckTelemetry(data)) return;
    // The same reading comes over Wi-Fi and through the cloud: a late cloud copy must never replace a newer
    // reading (the app showed an old temperature for a while). The puck's own clock orders them.
    if (typeof data.ts === 'number' && data.ts > 0) {
      if (data.ts < this.newestTs) return;
      this.newestTs = data.ts;
    }
    // a reading sent before the puck's next minute step does not cancel the choice just made
    if (data.mode !== 'USER_HOLD' && Date.now() - this.holdAskedAt >= REQUEST_GRACE_MS) this.overrideUntil = null;
    this.puckOnline = true;
    this.emitConnection();
    const reading = fromPuckTelemetry(data, this.overrideUntil);
    // A retained reading (sent when the app connects) may be old: it counts from the puck's own time,
    // never as just received, so an old value is not shown as live.
    const receivedAt = retained ? Math.min(Date.now(), reading.ts) : Date.now();
    this.handlers.onTelemetry({ ...reading, receivedAt });
    if (reading.ip && reading.ip !== this.localIp) {
      this.localIp = reading.ip;
      this.localFails = 0;
      void writeJson(this.deviceKey, reading.ip);
      this.scheduleLocal(0);
    }
  }

  private scheduleLocal(delay: number) {
    if (this.localTimer) clearTimeout(this.localTimer);
    this.localTimer = setTimeout(() => void this.pollLocal(), delay);
  }

  private async pollLocal() {
    this.localTimer = null;
    if (!this.handlers || !this.localIp) return;
    // only while the app is on screen; it starts again when the app comes back
    if (AppState.currentState !== 'active') return this.scheduleLocal(LOCAL_IDLE_MS);
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), LOCAL_TIMEOUT_MS);
    try {
      const res = await fetch(`http://${this.localIp}/t`, { signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      this.localFails = 0;
      this.lastLocalAt = Date.now();
      this.takeReading(data, false);
    } catch {
      this.localFails++;
      if (this.localFails === LOCAL_FAILS_BEFORE_SLOW) this.emitConnection();
    } finally {
      clearTimeout(timeout);
    }
    if (this.handlers) this.scheduleLocal(this.localFails >= LOCAL_FAILS_BEFORE_SLOW ? LOCAL_IDLE_MS : LOCAL_POLL_MS);
  }

  private emitConnection(error?: string | null) {
    if (!this.handlers) return;
    // the direct Wi-Fi link alone is enough to show the puck as connected
    if (this.localFresh() && this.puckOnline !== false) {
      this.droppedAt = 0;
      this.shownOnline = true;
      this.handlers.onConnection('online', null);
      return;
    }
    // A short drop (the phone put the app in the background, a network hand-over) reconnects by itself:
    // the family keeps seeing their puck as connected instead of a "Connecting" screen each time.
    if (!this.brokerUp && this.shownOnline && this.puckOnline !== false) {
      if (!this.droppedAt) this.droppedAt = Date.now();
      if (Date.now() - this.droppedAt < CONNECTION_BLIP_MS) {
        if (!this.blipTimer) {
          this.blipTimer = setTimeout(() => {
            this.blipTimer = null;
            this.emitConnection(error);
          }, CONNECTION_BLIP_MS - (Date.now() - this.droppedAt) + 50);
        }
        return;
      }
    }
    if (this.brokerUp) {
      this.droppedAt = 0;
      if (this.blipTimer) clearTimeout(this.blipTimer);
      this.blipTimer = null;
    }
    this.shownOnline = this.brokerUp && this.puckOnline === true;
    if (!this.brokerUp) this.handlers.onConnection('offline', error);
    else if (this.puckOnline === false) this.handlers.onConnection('offline', null);
    // the broker alone says nothing about the puck: wait for its status or a reading
    else if (this.puckOnline === null) this.handlers.onConnection('connecting', null);
    else this.handlers.onConnection('online', null);
  }

  async start(deviceId: string, handlers: TransportHandlers): Promise<void> {
    void loadPuckKeys(); // pairing keys for signed Wi-Fi commands
    if (!config.mqttUrl) {
      handlers.onConnection('offline', 'live connection not set up');
      return;
    }
    this.handlers = handlers;
    handlers.onConnection('connecting');
    this.lastDrText = '-';
    this.drDevice = deviceId;
    this.drTimer = setTimeout(() => void this.pollDr(), 3000);
    const id = topicId(deviceId);
    // the direct link starts at once from the address the puck reported last time
    this.deviceKey = `tg.puckIp.${id}`;
    this.newestTs = 0;
    if (Platform.OS === 'web') this.savedTimer = setTimeout(() => void this.pollSaved(), 1000);
    void readJson<string | null>(this.deviceKey, null).then((ip) => {
      if (ip && !this.localIp && this.handlers) {
        this.localIp = ip;
        this.scheduleLocal(0);
      }
    });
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
      client.on('reconnect', () => {
        if (!this.shownOnline) handlers.onConnection('connecting');
      });
      // back in front: reconnect at once instead of waiting for the next retry
      this.appStateSub = AppState.addEventListener('change', (state) => {
        if (state !== 'active') return;
        if (this.client && !this.client.connected) this.client.reconnect();
        if (this.localIp) {
          this.localFails = 0;
          this.scheduleLocal(0);
        }
      });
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

      client.on('message', (topic, payload, packet) => {
        const text = payload.toString();
        try {
          if (topic === topics.status(id)) {
            // the cloud may still say "offline" while the puck answers on the home Wi-Fi (no internet there)
            this.puckOnline = text.trim().toLowerCase() !== 'offline' || this.localFresh();
            this.emitConnection();
          } else if (topic === topics.telemetry(id)) {
            this.takeReading(JSON.parse(text), !!packet?.retain);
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

  /**
   * A command goes to the puck both ways at once: straight over Wi-Fi (same network, no internet needed, the
   * fastest) and through the cloud. The puck acts on the first copy and ignores the second (same id).
   */
  async command(deviceId: string, cmd: PuckCmd): Promise<boolean> {
    const cloudUp = this.client?.connected === true && this.puckOnline !== false;
    const wifiUp = this.localIp !== null && this.localFresh();
    if (!cloudUp && !wifiUp) return false;
    if (cmd.type === 'FEEL_HOT' || cmd.type === 'SET') {
      this.holdAskedAt = Date.now();
      this.overrideUntil = this.holdAskedAt + HOLD_MS;
    } else if (cmd.type === 'PLAN') {
      this.holdAskedAt = 0;
      this.overrideUntil = null;
    }
    const body = JSON.stringify({ ...cmd, id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` });
    // signed with this phone's pairing key, over Wi-Fi (firmware 0.9.2+) and through the cloud (0.9.9+): the puck
    // obeys only a paired phone, whichever way the command comes
    const signed = signForPuck(deviceId, JSON.parse(body) as Record<string, unknown>);
    const overWifi = signed && wifiUp ? this.commandOverWifi(signed) : Promise.resolve(false);
    const overCloud =
      cloudUp && this.client
        ? this.client.publishAsync(topics.cmd(topicId(deviceId)), signed ?? body, { qos: 1 }).then(
            () => true,
            () => false,
          )
        : Promise.resolve(false);
    const [wifiOk, cloudOk] = await Promise.all([overWifi, overCloud]);
    return wifiOk || cloudOk;
  }

  private async commandOverWifi(body: string): Promise<boolean> {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), LOCAL_TIMEOUT_MS);
    try {
      const res = await fetch(`http://${this.localIp}/cmd`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain' },
        body,
        signal: ctrl.signal,
      });
      if (res.ok) this.scheduleLocal(250);   // show the puck's answer at once, not at the next second
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  stop() {
    if (this.statusTimer) clearTimeout(this.statusTimer);
    if (this.blipTimer) clearTimeout(this.blipTimer);
    if (this.localTimer) clearTimeout(this.localTimer);
    this.localTimer = null;
    if (this.drTimer) clearTimeout(this.drTimer);
    this.drTimer = null;
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.savedTimer = null;
    this.appStateSub?.remove();
    this.appStateSub = null;
    this.client?.end(true);
    this.client = null;
    this.handlers = null;
  }
}

export function createPuckTransport(useMock = config.useMock): PuckTransport {
  return useMock ? new MockPuckTransport() : new MqttPuckTransport();
}
