// The Bluetooth link to a puck during setup. Kept free of phone libraries so its failures are tested
// (web/lib/ble-link.test.ts). The rules, each from a real failure on 29 Dec 2026:
//  - one connection per puck: a second screen or step uses the open one, and never connects over it;
//  - "connected" is only said after the puck has answered a question over the link. Android reports a connection as
//    fine while the puck's answers are lost, and then lets the first request hang for 30 seconds;
//  - every step has a short limit, and a link that does not answer is closed fully and opened again;
//  - Android remembers how a puck's Bluetooth was laid out. After an update of the puck that memory is wrong and nothing
//    arrives (seen on 2 Jan 2027), so every try after the first makes the phone forget it and look again;
//  - whoever leaves setup closes the link, also one that is still being opened. A puck held by a forgotten
//    connection stays in setup and offline.

export type LinkMessage = Record<string, unknown>;

export interface LinkListener {
  onMessage: (message: LinkMessage) => void;
  onError: (error: unknown) => void;
}

/** What the phone's Bluetooth can do; the app gives the real one, the tests a simulated puck. */
export interface BleDriver {
  isConnected: (id: string) => Promise<boolean>;
  /** fresh: forget what the phone remembers of this puck's Bluetooth layout (about a second more) */
  connect: (id: string, timeoutMs: number, fresh: boolean) => Promise<void>;
  /** finds the puck's setup service; false when this device has none */
  discover: (id: string) => Promise<boolean>;
  subscribe: (id: string, onMessage: (message: LinkMessage) => void, onError: (error: unknown) => void) => { remove: () => void };
  write: (id: string, payload: LinkMessage) => Promise<void>;
  disconnect: (id: string) => Promise<void>;
}

export interface LinkTimes {
  connectMs: number;
  stepMs: number;
  settleMs: number;
  answerMs: number;
  pauseMs: number;
}

const TIMES: LinkTimes = { connectMs: 8000, stepMs: 6000, settleMs: 250, answerMs: 2000, pauseMs: 700 };

/** The link was closed on purpose (setup was left), so there is nothing to report to the family. */
export class LinkClosedError extends Error {
  constructor() {
    super('Link closed');
    this.name = 'LinkClosedError';
  }
}

/** Connected, but this device has no puck setup service: trying again cannot help. */
export class NotAPuckError extends Error {
  constructor() {
    super('Not a puck');
    this.name = 'NotAPuckError';
  }
}

interface Hub {
  listeners: Set<LinkListener>;
  subscription: { remove: () => void } | null;
  /** counts subscriptions, so a late error from an old one is ignored */
  turn: number;
  ready: boolean;
  closed: boolean;
  opening: Promise<void> | null;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('No answer in time')), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export class BleLinks {
  private hubs = new Map<string, Hub>();
  private readonly times: LinkTimes;

  constructor(
    private readonly driver: BleDriver,
    times: Partial<LinkTimes> = {},
  ) {
    this.times = { ...TIMES, ...times };
  }

  private hub(id: string): Hub {
    let hub = this.hubs.get(id);
    if (!hub) {
      hub = { listeners: new Set(), subscription: null, turn: 0, ready: false, closed: false, opening: null };
      this.hubs.set(id, hub);
    }
    return hub;
  }

  /** Resolves when the puck has answered over this link. Callers at the same time share one attempt. */
  async open(id: string, tries = 3): Promise<void> {
    const hub = this.hub(id);
    if (!hub.opening && hub.ready) {
      if (await this.driver.isConnected(id).catch(() => false)) {
        if (hub.closed) throw new LinkClosedError();
        if (hub.ready) return;
      }
      hub.ready = false;
    }
    hub.opening ??= this.connect(id, hub, tries).finally(() => {
      hub.opening = null;
    });
    return hub.opening;
  }

  private async connect(id: string, hub: Hub, tries: number): Promise<void> {
    const { connectMs, stepMs, settleMs, answerMs, pauseMs } = this.times;
    const alive = () => {
      if (hub.closed) throw new LinkClosedError();
    };
    let last: unknown = new Error('Not connected');
    for (let attempt = 0; attempt < tries; attempt++) {
      try {
        this.unsubscribe(hub);
        // a connection that is open but not proven (left over, or gone quiet) is closed first, never connected over
        if (attempt > 0 || (await this.driver.isConnected(id).catch(() => false))) {
          await within(this.driver.disconnect(id), stepMs).catch(() => undefined);
          await wait(pauseMs);
        }
        alive();
        await within(this.driver.connect(id, connectMs, attempt > 0), connectMs + stepMs);
        alive();
        if (!(await within(this.driver.discover(id), stepMs))) throw new NotAPuckError();
        alive();
        this.subscribe(id, hub);
        await wait(settleMs); // Android needs a moment to switch the puck's answers on
        alive();
        await this.ask(id, hub, answerMs);
        alive();
        hub.ready = true;
        return;
      } catch (error) {
        last = error;
        this.unsubscribe(hub);
        await within(this.driver.disconnect(id), stepMs).catch(() => undefined);
        if (hub.closed) throw new LinkClosedError();
        if (error instanceof NotAPuckError && attempt > 0) break; // the first look may have been the phone's old memory
      }
    }
    throw last;
  }

  private subscribe(id: string, hub: Hub) {
    const turn = ++hub.turn;
    hub.subscription = this.driver.subscribe(
      id,
      (message) => {
        if (hub.turn !== turn) return;
        for (const listener of [...hub.listeners]) listener.onMessage(message);
      },
      (error) => {
        if (hub.turn !== turn) return;
        this.unsubscribe(hub);
        for (const listener of [...hub.listeners]) listener.onError(error);
      },
    );
  }

  private unsubscribe(hub: Hub) {
    hub.turn++;
    hub.ready = false;
    hub.subscription?.remove();
    hub.subscription = null;
  }

  /** Asks the puck for its status, twice at most, and waits for the answer. */
  private ask(id: string, hub: Hub, answerMs: number): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timers: ReturnType<typeof setTimeout>[] = [];
      const done = (error?: unknown) => {
        timers.forEach(clearTimeout);
        hub.listeners.delete(listener);
        if (error === undefined) resolve();
        else reject(error);
      };
      const listener: LinkListener = {
        onMessage: (message) => {
          if (message.type === 'status') done();
        },
        onError: (error) => done(error ?? new Error('Link lost')),
      };
      hub.listeners.add(listener);
      const send = () => void this.driver.write(id, { type: 'status' }).catch(() => undefined);
      send();
      timers.push(setTimeout(send, answerMs));
      timers.push(setTimeout(() => done(new Error('The puck did not answer')), answerMs * 2));
    });
  }

  listen(id: string, listener: LinkListener): { remove: () => void } {
    const hub = this.hub(id);
    hub.listeners.add(listener);
    return { remove: () => void hub.listeners.delete(listener) };
  }

  write(id: string, payload: LinkMessage): Promise<void> {
    return this.driver.write(id, payload);
  }

  /** A request got no answer: the next open() proves the link again instead of trusting it. */
  doubt(id: string): void {
    const hub = this.hubs.get(id);
    if (hub) hub.ready = false;
  }

  async close(id: string): Promise<void> {
    const hub = this.hubs.get(id);
    if (hub) {
      hub.closed = true;
      this.unsubscribe(hub);
      hub.listeners.clear();
      this.hubs.delete(id);
    }
    await this.driver.disconnect(id).catch(() => undefined);
  }

  /** Setup was left: every link is closed, also one still being opened. */
  async closeAll(): Promise<void> {
    await Promise.all([...this.hubs.keys()].map((id) => this.close(id)));
  }
}

export type LinkState = 'lost' | 'back' | 'gone';

/**
 * Keeps one listener on the link through drops: says 'lost', connects again until it works (or until `giveUpMs` has
 * passed: 'gone'), then says 'back'. `start` opens the link and must only resolve when the puck has answered.
 */
export async function keepListening(
  start: (onLost: () => void) => Promise<{ remove: () => void }>,
  signal: AbortSignal,
  onLink: (state: LinkState) => void = () => undefined,
  { pauseMs = 1000, giveUpMs = 90_000 } = {},
): Promise<void> {
  let link: { remove: () => void } | null = null;
  let healing = false;
  signal.addEventListener('abort', () => link?.remove(), { once: true });

  const heal = async () => {
    if (healing || signal.aborted) return;
    healing = true;
    link?.remove();
    link = null;
    onLink('lost');
    const until = Date.now() + giveUpMs;
    while (!signal.aborted && Date.now() < until) {
      await wait(pauseMs);
      if (signal.aborted) return;
      let lostAgain = false;
      try {
        const next = await start(() => {
          lostAgain = true;
          void heal(); // does nothing while healing; heals again later
        });
        if (signal.aborted || lostAgain) {
          next.remove();
          continue;
        }
        link = next;
        healing = false;
        onLink('back');
        return;
      } catch {
        // not reachable yet: try again until the time is up
      }
    }
    if (!signal.aborted) onLink('gone');
  };

  const first = await start(() => void heal());
  if (signal.aborted) first.remove();
  else if (!healing) link = first;
  else first.remove();
}
