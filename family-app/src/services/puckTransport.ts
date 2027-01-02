import { AppState, Platform, type NativeEventSubscription } from 'react-native';
import { apiUrl, config } from '@/lib/config';
import { readTimers, withTimers, type AcTimer } from '@/lib/timers';
import { readJson, writeJson } from '@/services/storage';
import type { ConnectionState, PuckLink, Telemetry } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';
import { asDemoReading, connectionNow, directAnswer, directPollMs, firstDelivered, HOLD_MS, puckHeard, REQUEST_GRACE_MS } from '@/lib/liveState';
import { autoFan } from '@/lib/acFan';
import { Controller, Mode } from '@/lib/tg-logic';
import { blendOffset, ComfortLearner, type CloudProfile } from '@/lib/tg-learn';
import { CommandRetry } from '@/lib/commandRetry';
import { LiveLine } from '@/lib/liveLine';
import { currentIdToken } from './phoneAuth';
import { lineTopicFor, loadPuckKeys, signForPuck } from './puckKeys';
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

export type PuckVersionNote = Pick<Telemetry, 'firmware' | 'ota' | 'upd' | 'updWhy'>;

export interface TransportHandlers {
  onTelemetry: (telemetry: Telemetry) => void;
  /** the sensor does not answer, but the puck still says which timers it keeps */
  onTimers?: (timers: AcTimer[], room?: number) => void;
  /** and (firmware 1.8.0+) which version runs and how an update goes */
  onVersion?: (version: PuckVersionNote) => void;
  onConnection: (state: ConnectionState, error?: string | null) => void;
  /** How the puck is reached now, sent when it changes (real puck only; null while it is not reached). */
  onLink?: (link: PuckLink | null) => void;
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
  /** Asks the website for the grid help request now. */
  askDr?(): Promise<void>;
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
  private timers: AcTimer[] = [];   // the family's timers, like the puck's
  private eventUntil = 0;
  private fanSet: 0 | 1 | 2 | 3 = 0; // the family's AC fan choice, 0 = auto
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
      fanCtl: 2,
      fanSet: this.fanSet,
      acFan: !out.acOn ? undefined : this.fanSet || autoFan(MODE_NAMES[out.mode], this.state.temp - out.setC, rh),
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
    while (this.timers.length && now >= this.timers[0].at) {
      this.acWanted = this.timers[0].on;
      this.timers = this.timers.slice(1);
      this.step();
    }
    // the simulated room cools within minutes, so the end of a fast cooling is checked on every tick
    if (now - this.lastStep >= 60_000 || (this.state.puckMode === 'COOL_FAST' && this.state.temp <= (this.state.wish ?? 24) + 0.3)) this.step();
    this.state = { ...this.state, timers: this.timers };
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
    } else if (cmd.type === 'FAN') {
      this.fanSet = cmd.f;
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
      const more = 'list' in cmd ? cmd.list.map(([at, on]) => ({ at: at * 1000, on: on === 1 })) : [{ at: Date.now() + cmd.inMin * 60_000, on: cmd.on }];
      this.timers = withTimers(this.timers, more) ?? this.timers;
      this.state = { ...this.state, timers: this.timers };
    } else if (cmd.type === 'TIMER_CANCEL') {
      this.timers = cmd.at ? this.timers.filter((x) => !cmd.at?.includes(Math.round(x.at / 1000))) : [];
      this.state = { ...this.state, timers: this.timers };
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
 * The real ThandaPuck, three ways: straight over Wi-Fi, over MQTT (EMQX, port 8084), and over the live line on port 443
 * (lib/liveLine.ts) when the puck's router blocks the MQTT ports.
 * "online" means the puck itself was heard a moment ago; otherwise the app shows offline with the last reading and when
 * it arrived. Commands are not sent while offline.
 */
// the direct link gives one reading a second while the app is open (directPollMs)
const LOCAL_TIMEOUT_MS = 900;
const LOCAL_IDLE_MS = 10_000; // the app is hidden: check now and then
const LOCAL_FAILS_BEFORE_SLOW = 3;
const LOCAL_FRESH_MS = 5000;
const HI_MS = 10_000; // tells the puck an app is open: it answers, and stays quick
const HI_FIRST_MS = 1500; // until the puck is heard, for the first half minute: one lost hello must not cost 10 s
const HI_FIRST_FOR_MS = 30_000;
const HI_LOST_MS = 3000; // the puck went silent: it may be starting again, and is found within seconds
const LINE_FRESH_MS = 12_000;
const SAVE_TURN_MS = 1500; // how long the website leaves a row to the phone
const SAVED_POLL_MS = 15_000; // website copy: the newest reading saved in the cloud, while MQTT is blocked

export class MqttPuckTransport implements PuckTransport {
  private client: import('mqtt').MqttClient | null = null;
  private handlers: TransportHandlers | null = null;
  private state: ConnectionState = 'connecting';
  private saving = 0; // the puck's row being saved just now
  private offered = 0; // the newest row the puck offered
  private overrideUntil: number | null = null;
  private holdAskedAt = 0;
  private appStateSub: NativeEventSubscription | null = null;
  // Direct link: the puck serves its latest reading at http://<ip>/t on the home Wi-Fi or the phone's hotspot.
  private localIp: string | null = null;
  private localTimer: ReturnType<typeof setTimeout> | null = null;
  private localFails = 0;
  private lastLocalAt = 0;
  private heardAt = 0;     // the puck itself was last heard, on any way (0: not yet)
  private askedAt = 0;     // when the app began to listen (or came back)
  private line: LiveLine | null = null;
  private lineHeardAt = 0; // last heard on the live line
  private hiTimer: ReturnType<typeof setInterval> | null = null;
  private retry = new CommandRetry();
  private confirms = false; // this puck says which commands it carried out (firmware 1.4.0+)
  private quietTimer: ReturnType<typeof setInterval> | null = null;
  private link: PuckLink | null = null; // what the family sees: direct Wi-Fi or through the cloud
  private newestTs = 0;   // the puck's time of the newest reading shown
  private deviceKey = '';
  private drTimer: ReturnType<typeof setTimeout> | null = null;
  private lastDrText = '-';
  private lastDr: DrMessage | null = null;
  private drDevice = '';
  private savedTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * DISCOM grid help request from the website over HTTPS, every 3 to 5 s while the app is open, also while MQTT is
   * connected: the website's own MQTT message can fail, and then neither the request nor its end would come that way.
   * The same handler as the MQTT message; a change is passed on once, and handed to the puck at once.
   */
  private async pollDr() {
    this.drTimer = null;
    if (!this.handlers) return;
    await this.askDr();
    if (this.handlers) this.drTimer = setTimeout(() => void this.pollDr(), this.client?.connected ? 5000 : 3000);
  }

  /** Asks the website for the request now (a push notification came, or the family answered one not heard of yet). */
  async askDr() {
    const url = apiUrl(`/api/dr?feeder=${FEEDER_ID}`);
    if (url && AppState.currentState === 'active') {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (res.ok) {
          const body = (await res.json()) as { dr?: DrMessage | null };
          const dr = body.dr && typeof body.dr.active === 'boolean' ? body.dr : null;
          if (this.handlers) this.takeGridRequest(dr);
        }
      } catch {
        // not reached: asked again next minute
      } finally {
        clearTimeout(timeout);
      }
    }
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
    if (url && !this.link && AppState.currentState === 'active') {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 8000);
      try {
        const token = await currentIdToken().catch(() => null); // only the family that owns the puck may read it
        const res = token ? await fetch(url, { signal: ctrl.signal, cache: 'no-store', headers: { Authorization: `Bearer ${token}` } }) : null;
        const reading = res?.ok ? ((await res.json()) as { reading?: unknown }).reading : null;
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

  private lineFresh() {
    return this.lineHeardAt > 0 && Date.now() - this.lineHeardAt < LINE_FRESH_MS;
  }

  /** Opens the live line once this phone has the puck's pairing key. Only while the app is on screen. */
  private openLine() {
    if (!this.handlers || AppState.currentState !== 'active') return;
    if (!this.line && config.lineUrl && config.lineKey) {
      const topic = lineTopicFor(this.drDevice);
      if (topic)
        this.line = new LiveLine(config.lineUrl, config.lineKey, topic, {
          onReading: (data) => {
            this.lineHeardAt = this.heardAt = Date.now();
            const row = (data as { save?: unknown } | null)?.save;
            if (row) void this.saveForPuck(row);
            if (isPuckTelemetry(data)) this.takeReading(data, false);
            else {
              this.takeNote(data);
              this.emitConnection(); // there, only its sensor has nothing to say
            }
          },
          onUp: (up) => {
            if (!up) return this.emitConnection();
            this.sayHi();
            this.retry.now();
          },
        });
    }
    this.line?.open();
  }

  private hiAt = 0;

  private sayHi() {
    if (!this.handlers || AppState.currentState !== 'active') return;
    this.hiAt = Date.now();
    this.openLine();
    // now: answer at once, this app has not heard the puck since it was opened
    const hi = signForPuck(this.drDevice, this.heardAt < this.askedAt ? { type: 'HI', now: true } : { type: 'HI' });
    if (!hi) return;
    this.line?.command(hi);
    if (this.client?.connected) this.client.publish(topics.cmd(topicId(this.drDevice)), hi, { qos: 0 });
  }

  /** No reading, but (firmware 1.7.3+) the commands it carried out and its timers: a tap still counts without a sensor. */
  private takeNote(data: unknown) {
    const note = (data ?? {}) as { ack?: unknown; timers?: unknown; room?: unknown; fw?: unknown; ota?: unknown; upd?: unknown; updWhy?: unknown };
    if (Array.isArray(note.ack)) {
      this.confirms = true;
      this.retry.confirmed(note.ack);
    }
    if (typeof note.fw === 'string') {
      this.handlers?.onVersion?.({
        firmware: note.fw,
        ota: note.ota === 1,
        upd: typeof note.upd === 'number' ? note.upd : undefined,
        updWhy: typeof note.updWhy === 'string' ? note.updWhy : undefined,
      });
    }
    const timers = readTimers(note.timers);
    if (timers) this.handlers?.onTimers?.(timers, typeof note.room === 'number' ? note.room : undefined);
  }

  /** One reading from the puck, from the cloud or the direct link: the same handling for both. */
  private takeReading(data: unknown, retained: boolean) {
    if (!this.handlers || !isPuckTelemetry(data)) return;
    if (Array.isArray(data.ack)) {
      this.confirms = true;
      if (!retained) this.retry.confirmed(data.ack);
    }
    // The same reading comes over Wi-Fi and through the cloud: a late cloud copy must never replace a newer
    // reading (the app showed an old temperature for a while). The puck's own clock orders them.
    if (typeof data.ts === 'number' && data.ts > 0) {
      if (data.ts < this.newestTs) return;
      this.newestTs = data.ts;
    }
    // a reading sent before the puck's next minute step does not cancel the choice just made
    if (data.mode !== 'USER_HOLD' && Date.now() - this.holdAskedAt >= REQUEST_GRACE_MS) this.overrideUntil = null;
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
      const data: unknown = await res.json();
      const answer = directAnswer(res.status, data);
      if (answer === 'notThere') throw new Error(String(res.status));
      if (!this.handlers) return;
      this.localFails = 0;
      this.lastLocalAt = Date.now();
      this.heardAt = this.lastLocalAt;
      if (answer === 'reading') this.takeReading(data, false);
      else {
        // the puck is there, only its sensor has nothing to say
        this.takeNote(data);
        this.emitConnection();
      }
    } catch {
      this.localFails++;
      if (this.localFails === LOCAL_FAILS_BEFORE_SLOW) this.emitConnection();
    } finally {
      clearTimeout(timeout);
    }
    if (this.handlers) this.scheduleLocal(directPollMs(this.localFails, this.state === 'online' && !this.localFresh()));
  }

  /**
   * A grid help request, by MQTT or from the website. The puck may be on a network that blocks MQTT and never hear it
   * itself, so the app always hands it over too (hearing the same request twice does no harm). An older one than the
   * one already known (a saved MQTT message can be old) is left out: an ended request has the time it ended as its start.
   */
  private takeGridRequest(dr: DrMessage | null) {
    if (dr && this.lastDr && dr.start < this.lastDr.start) return;
    const text = dr ? `${dr.active} ${dr.start} ${dr.end}` : 'none';
    if (text === this.lastDrText) return;
    this.lastDrText = text;
    this.lastDr = dr;
    this.handlers?.onGridRequest?.(dr);
    if (dr) void this.passGridRequest(this.drDevice);
  }

  private async passGridRequest(deviceId: string) {
    const dr = this.lastDr;
    if (!dr || !deviceId) return;
    const cmd: PuckCmd = { type: 'DR', active: dr.active, start: dr.start, end: dr.end };
    if (signForPuck(deviceId, cmd)) await this.command(deviceId, cmd); // the puck takes it only from a paired phone
  }

  /** The state comes from the puck itself being heard (connectionNow), so a line that opens again never shows as a disconnect. */
  private emitConnection(error?: string | null) {
    if (!this.handlers) return;
    const now = Date.now();
    this.state = connectionNow(this.heardAt, this.askedAt, now);
    const fresh: PuckLink | null = this.localFresh() ? 'wifi' : this.lineFresh() || puckHeard(this.heardAt, this.askedAt, now) === 'heard' ? 'cloud' : null;
    const link = this.state === 'online' ? (fresh ?? this.link ?? 'cloud') : null;
    if (link !== this.link) {
      this.link = link;
      this.handlers.onLink?.(link);
    }
    this.handlers.onConnection(this.state, this.state === 'online' ? null : error);
  }

  /**
   * The puck has no memory for a second secure connection, so saving a row on the website would close its live line. While
   * an app is open it hands the row over here instead, signed for the website, and this app saves it.
   */
  private async saveForPuck(row: unknown) {
    const { b, s, n } = row as { b?: unknown; s?: unknown; n?: unknown };
    const url = apiUrl('/api/telemetry');
    if (typeof b !== 'string' || typeof s !== 'string' || typeof n !== 'number' || !url || this.saving === n) return;
    this.saving = n;
    // With the phone and the website both open, the phone saves. The website steps in only when no other row followed.
    this.offered = n;
    if (Platform.OS === 'web') {
      await new Promise((r) => setTimeout(r, SAVE_TURN_MS));
      if (this.offered !== n) return;
    }
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 6000);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-tg-sign': s }, body: b, signal: ctrl.signal });
      // a row the website will never take is done too; "not allowed" (an older website) is not: the puck saves it itself later
      if (res.ok || res.status === 400 || res.status === 422) {
        const done = signForPuck(this.drDevice, { type: 'SAVED', n });
        if (done) this.line?.command(done);
        if (done && this.client?.connected) this.client.publish(topics.cmd(topicId(this.drDevice)), done, { qos: 0 });
      }
    } catch {
      // not reached: the puck offers it again
    } finally {
      clearTimeout(timeout);
      this.saving = 0;
    }
  }

  async start(deviceId: string, handlers: TransportHandlers): Promise<void> {
    // the pairing key signs every command and names the live line
    void loadPuckKeys().then(() => this.sayHi());
    if (!config.mqttUrl) {
      handlers.onConnection('offline', 'live connection not set up');
      return;
    }
    this.handlers = handlers;
    handlers.onConnection('connecting');
    this.lastDrText = '-';
    this.lastDr = null;
    this.drDevice = deviceId;
    this.drTimer = setTimeout(() => void this.pollDr(), 3000);
    this.askedAt = Date.now();
    this.quietTimer = setInterval(() => {
      if (connectionNow(this.heardAt, this.askedAt, Date.now()) !== this.state) this.emitConnection();
    }, 2000);
    this.hiTimer = setInterval(() => {
      const now = Date.now();
      const first = this.heardAt < this.askedAt && now - this.askedAt < HI_FIRST_FOR_MS;
      if (first || now - this.hiAt >= (this.state === 'online' ? HI_MS : HI_LOST_MS)) this.sayHi();
    }, HI_FIRST_MS);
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
            this.emitConnection((event as { message?: string } | null)?.message || 'WebSocket error');
          });
          return ws as unknown as ReturnType<NonNullable<import('mqtt').IClientOptions['createWebsocket']>>;
        },
      });
      this.client = client;

      client.on('connect', () => {
        this.emitConnection(null);
        client.subscribe(subs, { qos: 1 });
        this.sayHi();
        this.retry.now();
      });
      // back in front: reconnect at once instead of waiting for the next retry
      this.appStateSub = AppState.addEventListener('change', (state) => {
        // the line stays open: back within a minute, nothing has to connect again
        if (state !== 'active') return;
        this.askedAt = Date.now();
        this.line?.wake();
        this.sayHi();
        this.emitConnection();
        if (this.client && !this.client.connected) this.client.reconnect();
        if (this.localIp) {
          this.localFails = 0;
          this.scheduleLocal(0);
        }
      });
      client.on('offline', () => {
        this.emitConnection();
      });
      client.on('close', () => {
        this.emitConnection();
      });
      client.on('error', (err) => {
        this.emitConnection(err?.message ?? 'MQTT error');
      });

      client.on('message', (topic, payload, packet) => {
        const text = payload.toString();
        try {
          if (topic === topics.status(id)) {
            // the cloud may still say "offline" while the puck answers on the home Wi-Fi (no internet there)
            // and its saved note may be old: only the puck's own fresh word counts, silence says the rest
            if (!packet?.retain && text.trim().toLowerCase() !== 'offline') this.heardAt = Date.now();
            this.emitConnection();
          } else if (topic === topics.telemetry(id)) {
            if (!packet?.retain) this.heardAt = Date.now();
            const data = JSON.parse(text) as { save?: unknown } | null;
            if (data?.save) void this.saveForPuck(data.save);
            if (isPuckTelemetry(data)) this.takeReading(data, !!packet?.retain);
            else if (!packet?.retain) this.takeNote(data);
          } else if (topic === topics.dr(FEEDER_ID)) {
            const dr = text ? (JSON.parse(text) as DrMessage) : null;
            this.takeGridRequest(dr);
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
   * A command goes to the puck every open way at once: straight over Wi-Fi (same network, no internet needed, the
   * fastest), over MQTT and over the live line. The puck acts on the first copy and ignores the others (same id). It is
   * sent again until the puck says it has carried it out.
   */
  async command(deviceId: string, cmd: PuckCmd): Promise<boolean> {
    // yes or no belongs to a request: the puck is told which one first, but a slow answer never holds the tap up
    if (cmd.type === 'EVENT_REPLY') {
      const atMost = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
      if (!this.lastDr?.active) await Promise.race([this.askDr(), atMost(2500)]);
      await Promise.race([this.passGridRequest(deviceId), atMost(1200)]);
    }
    const cloudUp = this.client?.connected === true;
    const wifiUp = this.localIp !== null && this.localFresh();
    const lineUp = this.line?.up === true;
    // nothing open just now, but the puck was here a moment ago: the tap waits and goes when a way opens
    if (!cloudUp && !wifiUp && !lineUp && !(this.confirms && this.state === 'online')) return false;
    if (cmd.type === 'FEEL_HOT' || cmd.type === 'SET') {
      this.holdAskedAt = Date.now();
      this.overrideUntil = this.holdAskedAt + HOLD_MS;
    } else if (cmd.type === 'PLAN') {
      this.holdAskedAt = 0;
      this.overrideUntil = null;
    }
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const send = () => {
      // signed with this phone's pairing key: the puck obeys only a paired phone, whichever way the command comes
      const signed = signForPuck(deviceId, { ...cmd, id });
      const overWifi = signed && this.localIp !== null && this.localFresh() ? this.commandOverWifi(signed) : Promise.resolve(false);
      if (signed) this.line?.command(signed);
      const overCloud =
        this.client?.connected === true
          ? this.client.publishAsync(topics.cmd(topicId(deviceId)), signed ?? JSON.stringify({ ...cmd, id }), { qos: 1 }).then(
              () => true,
              () => false,
            )
          : Promise.resolve(false);
      return { overWifi, overCloud };
    };
    const { overWifi, overCloud } = send();
    // an older puck does not say what it carried out: delivered is all there is to know
    if (!this.confirms) return firstDelivered([overWifi, overCloud, Promise.resolve(lineUp)]);
    const confirmed = this.retry.wait(id, cmd, () => void send());
    void overWifi.then((ok) => ok && this.retry.confirmed([id])); // over Wi-Fi the answer comes after it was carried out
    return confirmed;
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
    this.retry.stop();
    if (this.hiTimer) clearInterval(this.hiTimer);
    this.hiTimer = null;
    if (this.localTimer) clearTimeout(this.localTimer);
    this.localTimer = null;
    if (this.drTimer) clearTimeout(this.drTimer);
    this.drTimer = null;
    if (this.quietTimer) clearInterval(this.quietTimer);
    this.quietTimer = null;
    if (this.savedTimer) clearTimeout(this.savedTimer);
    this.savedTimer = null;
    this.appStateSub?.remove();
    this.appStateSub = null;
    this.client?.end(true);
    this.client = null;
    this.handlers = null;
    this.line?.close();
    this.line = null;
  }
}

export function createPuckTransport(useMock = config.useMock): PuckTransport {
  return useMock ? new MockPuckTransport() : new MqttPuckTransport();
}
