// The second live line between the app and the puck, for routers that let only normal web traffic through (port 443) and
// block the MQTT ports. It is a Supabase Realtime channel. The channel's name is made from the pairing key, so only this
// home's phones and puck can know it, and every command on it is signed like on the other ways. Nothing is stored.
// The puck's side is firmware/ThandaPuck/tg_line.h.
import { fromHex, hmacSha256Hex } from './hmac';

export const LINE_LABEL = 'thandagrid line v1';
const HEARTBEAT_MS = 25_000;
const RETRY_MS = [500, 1000, 2000, 5000, 10_000];
const WAKE_MS = 1500; // back in the app: an open line answers within this, or it is opened again
const OPEN_MS = 5000; // a phone network can leave a new connection hanging without an error

/** The channel of one home's puck: 32 hex digits nobody can guess without the pairing key. */
export const lineTopic = (keyHex: string) => `realtime:tg-${hmacSha256Hex(fromHex(keyHex), LINE_LABEL).slice(0, 32)}`;

export interface LineSocket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
}

export interface LineHandlers {
  /** a reading of the puck, as in its MQTT telemetry */
  onReading: (data: unknown) => void;
  /** joined, or no longer */
  onUp: (up: boolean) => void;
}

export class LiveLine {
  up = false;
  private socket: LineSocket | null = null;
  private beat: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private opening: ReturnType<typeof setTimeout> | null = null;
  private fails = 0;
  private ref = 1;
  private lastHeard = 0;
  private wanted = false;

  constructor(
    private readonly baseUrl: string,
    private readonly anonKey: string,
    private readonly topic: string,
    private readonly handlers: LineHandlers,
    private readonly make: (url: string) => LineSocket = (url) => new WebSocket(url) as unknown as LineSocket,
  ) {}

  /** Opens the line and keeps it open until close(). */
  open() {
    this.wanted = true;
    if (!this.socket && !this.retry) this.connect();
  }

  /** The app is in front again: the line may have died meanwhile without a word. It is asked, and opened again at once if so. */
  wake() {
    if (!this.socket || (this.up && Date.now() - this.lastHeard > HEARTBEAT_MS + 5000)) return this.again();
    if (!this.up) return;
    const socket = this.socket;
    const asked = Date.now();
    this.write('phoenix', 'heartbeat', {});
    setTimeout(() => {
      if (this.wanted && socket === this.socket && this.lastHeard < asked) this.again();
    }, WAKE_MS);
  }

  private again() {
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.fails = 0;
    this.wanted = true;
    this.drop();
    this.connect();
  }

  close() {
    this.wanted = false;
    if (this.retry) clearTimeout(this.retry);
    this.retry = null;
    this.fails = 0;
    this.drop();
  }

  /** One signed command to the puck. False when the line is not open. */
  command(signed: string): boolean {
    if (!this.up) return false;
    return this.write(this.topic, 'broadcast', { type: 'broadcast', event: 'cmd', payload: JSON.parse(signed) as unknown });
  }

  private connect() {
    const socket = this.make(`${this.baseUrl.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${this.anonKey}&vsn=1.0.0`);
    this.socket = socket;
    this.lastHeard = Date.now();
    this.opening = setTimeout(() => this.lost(socket), OPEN_MS);
    this.beat = setInterval(() => {
      // two beats without any answer: the line is dead although the socket has not noticed
      if (Date.now() - this.lastHeard > 2 * HEARTBEAT_MS + 5000) this.lost(socket);
      else this.write('phoenix', 'heartbeat', {});
    }, HEARTBEAT_MS);
    socket.onopen = () =>
      this.write(this.topic, 'phx_join', { config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [], private: false } });
    socket.onmessage = (e) => {
      if (socket !== this.socket) return;
      this.lastHeard = Date.now();
      let m: { topic?: string; event?: string; payload?: { status?: string; event?: string; payload?: unknown } };
      try {
        m = JSON.parse(String(e.data)) as typeof m;
      } catch {
        return;
      }
      if (m.topic !== this.topic) return;
      if (m.event === 'phx_reply') {
        if (m.payload?.status === 'ok') {
          if (this.up) return;
          this.up = true;
          if (this.opening) clearTimeout(this.opening);
          this.opening = null;
          this.fails = 0;
          this.handlers.onUp(true);
        } else if (!this.up) this.lost(socket);
      } else if (m.event === 'broadcast' && m.payload?.event === 'telemetry') this.handlers.onReading(m.payload.payload);
      else if (m.event === 'phx_close' || m.event === 'phx_error') this.lost(socket);
    };
    socket.onclose = () => this.lost(socket);
    socket.onerror = () => this.lost(socket);
  }

  private write(topic: string, event: string, payload: unknown): boolean {
    try {
      if (!this.socket) return false;
      this.socket.send(JSON.stringify({ topic, event, payload, ref: String(this.ref++) }));
      return true;
    } catch {
      return false;
    }
  }

  private lost(socket: LineSocket) {
    if (socket !== this.socket) return;
    this.drop();
    if (!this.wanted) return;
    this.retry = setTimeout(() => {
      this.retry = null;
      if (this.wanted) this.connect();
    }, RETRY_MS[Math.min(this.fails++, RETRY_MS.length - 1)]);
  }

  private drop() {
    if (this.beat) clearInterval(this.beat);
    this.beat = null;
    if (this.opening) clearTimeout(this.opening);
    this.opening = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close();
      } catch {
        // already closed
      }
    }
    if (this.up) {
      this.up = false;
      this.handlers.onUp(false);
    }
  }
}
