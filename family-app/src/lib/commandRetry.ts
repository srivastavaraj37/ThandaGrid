// A command is only done when the puck itself says so (firmware 1.4.0+ lists the last commands it carried out in "ack").
// Until then it is sent again, the same one with the same id: the puck carries it out once.

export const RESEND_MS = 1200;
export const GIVE_UP_MS = 20_000;

/** An older waiting command that the newer one makes pointless. Sent again later, it would undo the newer choice. */
export function supersedes(newer: { type: string; on?: boolean; at?: unknown }, older: string): boolean {
  if (newer.type === 'TIMER') return false; // a second timer is added to the first
  if (newer.type === 'TIMER_CANCEL') return newer.at === undefined && older.startsWith('TIMER'); // all of them
  if (newer.type === older) return newer.type !== 'FEEDBACK'; // every "Too cold" tap counts
  const settings = ['SET', 'FEEL_HOT', 'AC', 'PLAN', 'FEEDBACK'];
  if (newer.type === 'SET' || newer.type === 'FEEL_HOT' || newer.type === 'PLAN') return settings.includes(older);
  return newer.type === 'AC' && newer.on === false && settings.includes(older);
}

interface Waiting {
  type: string;
  since: number;
  resend: () => void;
  done: (ok: boolean) => void;
}

export class CommandRetry {
  private waiting = new Map<string, Waiting>();
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Resolves true when the puck confirmed it (or a newer command replaced it), false when it never did. */
  wait(id: string, cmd: { type: string; on?: boolean; at?: unknown }, resend: () => void): Promise<boolean> {
    for (const [oldId, w] of this.waiting) if (supersedes(cmd, w.type)) this.finish(oldId, true);
    return new Promise((done) => {
      this.waiting.set(id, { type: cmd.type, since: Date.now(), resend, done });
      this.timer ??= setInterval(() => this.tick(), RESEND_MS);
    });
  }

  confirmed(ids: readonly string[]) {
    for (const id of ids) this.finish(id, true);
  }

  /** A way to the puck has just opened again: what waits goes at once, not at the next turn. */
  now() {
    for (const w of [...this.waiting.values()]) w.resend();
  }

  stop() {
    for (const id of [...this.waiting.keys()]) this.finish(id, true);
  }

  private tick() {
    for (const [id, w] of [...this.waiting]) {
      if (Date.now() - w.since >= GIVE_UP_MS) this.finish(id, false);
      else w.resend();
    }
  }

  private finish(id: string, ok: boolean) {
    const w = this.waiting.get(id);
    if (!w) return;
    this.waiting.delete(id);
    if (!this.waiting.size && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    w.done(ok);
  }
}
