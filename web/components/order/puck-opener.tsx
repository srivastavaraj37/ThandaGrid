"use client";

import { useEffect, useRef, useState } from "react";
import { type PartId, PART_IDS, PARTS, seconds, shakeCounter, whyNot } from "@/lib/puck-game";
import { DotField } from "./dot-field";

/**
 * The ThandaPuck that opens when the cursor comes near its middle, and bursts when the cursor shakes it left and right.
 * Then the visitor builds it again: a double tap picks a part up, it follows the cursor, and near its place it slides in.
 * All pictures share one camera with no perspective, 42 degrees down. Sizes are in mm on the picture, measured from the
 * middle of the closed puck: [width, height, right, up].
 */
const UP = Math.cos((42 * Math.PI) / 180); // 1 mm up on the puck is this much on the picture
const FLAT = Math.sin((42 * Math.PI) / 180); // how round things on the table look
const PICS = {
  base: [99.9, 92.7, -0.1, -3],
  cover: [101.7, 70.9, -0.1, 10.7],
  "cover-bare": [100.3, 70.9, 0, 10.7],
  battery: [66.5, 61.2, 0, -8.5],
  board: [84.1, 70.8, -0.1, 7],
  "sensor-in": [9.5, 19.7, -38.2, 7.2],
  "switch-in": [23.3, 28.4, 39.4, -21.9],
  "socket-in": [13.4, 13.2, 28, -36.8],
  sensor: [13, 36.2, -45, 6],
  switch: [25.6, 27.9, 40, -22],
  socket: [18.6, 19, 28, -36.8],
  screw: [5.7, 5.4, 0, 0],
} as const;
type Pic = keyof typeof PICS;

const LIFT = { battery: 15, board: 49, cover: 117 }; // how far each part rises when the puck opens
const SPEED = { battery: 0.08, board: 0.1, cover: 0.13 };
type Tall = keyof typeof LIFT;
const TALL: Tall[] = ["battery", "board", "cover"];
const SMALL = ["sensor", "switch", "socket"] as const;
const SCREWS = [
  [50, 2.9],
  [30.7, -17.9],
  [-50, 15.9],
];

/** Where a part lands after the burst, as a share of the stage. Wide screens first, phones second. */
const LAND: Record<PartId, { wide: [number, number]; tall: [number, number]; turn: number; size: number; tallSize: number }> = {
  cover: { wide: [0.16, 0.42], tall: [0.24, 0.29], turn: -0.28, size: 0.86, tallSize: 0.8 },
  board: { wide: [0.84, 0.38], tall: [0.76, 0.3], turn: 0.2, size: 0.95, tallSize: 0.85 },
  battery: { wide: [0.19, 0.83], tall: [0.2, 0.86], turn: 0.35, size: 1.1, tallSize: 0.9 },
  sensor: { wide: [0.38, 0.22], tall: [0.5, 0.41], turn: -0.35, size: 1.2, tallSize: 1.05 },
  switch: { wide: [0.82, 0.83], tall: [0.82, 0.86], turn: 0.3, size: 1.4, tallSize: 1.3 },
  socket: { wide: [0.64, 0.17], tall: [0.53, 0.93], turn: 0.12, size: 1.35, tallSize: 1.25 },
};

const NOTES = [
  { name: "Cover", text: "A light shines through the slot. The arrow points at the AC.", part: "cover", at: [-47, 14], side: "left" },
  { name: "Infrared lights", text: "Send the same signal as your remote, in three directions.", part: "board", at: [-38, -13], side: "left" },
  { name: "Battery", text: "Two cells, flat in the base.", part: "battery", at: [-30, -16], side: "left" },
  { name: "Circuit board", text: "The rules run here, so it works without Wi-Fi too.", part: "board", at: [41, 5], side: "right" },
  { name: "Switch and power socket", text: "Both are on the side of the base.", part: null, at: [48, -20], side: "right" },
] as const;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
// Left and right is one round. The first burst comes easily, so that nobody misses it. After that it takes a real shake.
const ROUNDS = { first: 1, later: 2 };
const BEST = "thandapuck-best";
const COLUMN = 82; // rem, the same as .wrap
const MAGNET = 17; // mm: this close to its place, a part slides in by itself
const PICK = "Double-tap a part to pick it up.";

type State = "loose" | "held" | "above" | "down" | "in";
type Piece = { id: PartId; x: number; y: number; r: number; s: number; vx: number; vy: number; vr: number; state: State; shake: number; hot: boolean; hop: number; rest: [number, number] | null };
type Spark = { x: number; y: number; vx: number; vy: number; life: number; size: number; color: string };
type Mode = "look" | "game" | "won";
type Api = {
  pin: (on: boolean) => void;
  burst: () => void;
  grab: (id: PartId, e: { clientX: number; clientY: number; timeStamp: number }) => void;
  fit: (id: PartId) => void;
  hover: (id: PartId, on: boolean) => void;
  build: () => void;
};

export function PuckOpener() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const notes = useRef<(HTMLDivElement | null)[]>([]);
  const lines = useRef<(SVGPolylineElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const spots = useRef<Partial<Record<PartId, HTMLButtonElement | null>>>({});
  const api = useRef<Api | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("look");
  const [placed, setPlaced] = useState<PartId[]>([]);
  const [hint, setHint] = useState("");
  const [held, setHeld] = useState<PartId | null>(null);
  const [time, setTime] = useState({ ms: 0, best: 0, helped: false });

  useEffect(() => {
    const box = stage.current!;
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mouse = matchMedia("(hover: hover) and (pointer: fine)").matches;
    const pics = {} as Record<Pic, HTMLImageElement>;
    const lift: Record<Tall, number> = { battery: 0, board: 0, cover: 0 };
    const pieces: Piece[] = PART_IDS.map((id) => ({ id, x: 0, y: 0, r: 0, s: 1, vx: 0, vy: 0, vr: 0, state: "in", shake: 0, hot: false, hop: 0, rest: null }));
    const piece = (id: PartId) => pieces.find((p) => p.id === id)!;
    let sparks: Spark[] = [];
    let pulses: { t: number; big: number }[] = [];
    let hand: { p: Piece; x: number; y: number; dx: number; dy: number; since: number; press: { x: number; y: number; t: number } | null } | null = null;
    let dropped = 0;
    let lastPress = 0;
    let warned = false;
    let dip = 0; // the case gives a little when a part lands
    let dipV = 0;
    let now: Mode = "look";
    let done: PartId[] = [];
    let pinned = false;
    let helped = false;
    let started = 0;
    let wonAt = 0;
    let burstAt = -1e9;
    let calmUntil = 0;
    const shake = shakeCounter();
    let rounds = 0;
    let need = ROUNDS.first;
    let rumble = 0; // the closed puck trembles more with every swing
    let game = 0; // 0: looking, 1: playing. The camera glides between the two.
    let tilt = 0;
    let lean = 0;
    let goal = { open: 0, lean: 0 };
    let near = false;
    let frame = 0;
    let before = 0;
    let W = 0;
    let L = 0; // the width of the text column: the stage is as wide as the screen, the parts land inside the column
    let H = 0;
    let timers: number[] = [];

    const size = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      W = box.clientWidth;
      L = Math.min(W, COLUMN * parseFloat(getComputedStyle(document.documentElement).fontSize));
      H = box.clientHeight;
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      go();
    };
    const narrow = () => W < 768;

    /** Where the middle of the closed puck is on the stage, and how many pixels one mm is. */
    const camera = () => {
      const o = lift.cover;
      const most = Math.min(L * 0.8, 520) / 100;
      const shut = Math.min(most, (H * 0.6) / 104);
      const wide = Math.min(most, (H - 90) / (104 + LIFT.cover));
      const look = shut + (wide - shut) * o;
      const play = narrow() ? (L * 0.5) / 100 : Math.min(L * 0.27, H * 0.46, 340) / 100;
      const g = smooth(game);
      const mm = look + (play - look) * g;
      const y = H / 2 + (LIFT.cover * look * o) / 2 + 10;
      return { mm, x: W / 2, y: y + (H * (narrow() ? 0.62 : 0.57) - y) * g + dip * mm };
    };
    type Cam = ReturnType<typeof camera>;

    const home = (id: PartId) => PICS[id];
    const land = (p: Piece, c: Cam) => {
      const l = LAND[p.id];
      const [fx, fy] = p.rest ?? (narrow() ? l.tall : l.wide);
      const h = home(p.id);
      return { x: (W / 2 + (fx - 0.5) * L - c.x) / c.mm - h[2], y: (c.y - fy * H) / c.mm - h[3], r: l.turn, s: narrow() ? l.tallSize : l.size };
    };

    const draw = (pic: Pic, c: Cam, dx = 0, dy = 0, turn = 0, scale = 1, alpha = 1) => {
      const im = pics[pic];
      if (!im?.naturalWidth || alpha <= 0) return;
      const [w, h, x, y] = PICS[pic];
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(c.x + (x + dx) * c.mm, c.y - (y + dy) * c.mm);
      ctx.rotate(turn);
      ctx.drawImage(im, (-w / 2) * c.mm * scale, (-h / 2) * c.mm * scale, w * c.mm * scale, h * c.mm * scale);
      ctx.restore();
    };

    const paint = (t: number) => {
      const c = camera();
      const { mm, x, y } = c;
      ctx.clearRect(0, 0, W, H);
      ctx.save();
      const since = t - burstAt;
      if (since < 420 && !still) {
        const k = (1 - since / 420) ** 2 * 11;
        ctx.translate(Math.sin(since * 0.09) * k, Math.cos(since * 0.12) * k);
      }

      if (rumble > 0.01 && !still) {
        ctx.translate(x, y);
        ctx.rotate(Math.sin(t * 0.055) * rumble * 0.035);
        ctx.translate(-x + Math.sin(t * 0.071) * rumble * 5, -y + Math.cos(t * 0.063) * rumble * 3);
      }

      // rings on the table, like a signal going out
      const floor = y + 25 * UP * mm;
      const won = now === "won" ? clamp((t - wonAt) / 1400) : 0;
      for (let i = 0; i < 3; i++) {
        const r = (62 + i * 17 + lift.cover * 8 * i + won * 22) * mm;
        ctx.beginPath();
        ctx.ellipse(x, floor, r, r * FLAT, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255,255,255,${(0.11 - i * 0.03) * (1 + Math.sin(won * Math.PI) * 4)})`;
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(x, floor);
      ctx.scale(1, FLAT);
      const shade = ctx.createRadialGradient(0, 0, 40 * mm, 0, 0, 66 * mm);
      shade.addColorStop(0, "rgba(2,14,10,.6)");
      shade.addColorStop(1, "rgba(2,14,10,0)");
      ctx.fillStyle = shade;
      ctx.fillRect(-70 * mm, -70 * mm, 140 * mm, 140 * mm);
      ctx.restore();

      ctx.save();
      ctx.translate(x, floor);
      ctx.rotate(tilt);
      ctx.translate(-x, -floor);
      /** 0 far from its place, 1 at its place. */
      const closeness = (p: Piece) => clamp(1 - (reach(p) - MAGNET) / 70);
      const part = (id: PartId) => {
        const p = piece(id);
        if (p.state === "held" || p.state === "above") {
          // where it goes: a soft glow that wakes up as the part comes closer
          if (whyNot(id, done.filter((d) => d !== id))) return;
          const k = p.state === "held" ? closeness(p) : 1;
          ctx.save();
          ctx.shadowColor = "#5dffb8";
          ctx.shadowBlur = 14 + k * 26;
          draw((SMALL as readonly string[]).includes(id) ? (`${id}-in` as Pic) : id, c, 0, 0, 0, 1, 0.16 + k * 0.24 + (still ? 0 : Math.sin(t / 260) * 0.06));
          ctx.restore();
          return;
        }
        if (p.state === "loose") return;
        if (id === "battery" || id === "board" || id === "cover") {
          const up = lift[id] * LIFT[id];
          const k = lift[id] * (0.4 + TALL.indexOf(id) * 0.25);
          const pic = id === "cover" && now === "won" && t - wonAt < 750 ? "cover-bare" : id;
          draw(pic, c, p.x + lean * up * 0.07, p.y + up, p.r + lean * 0.05 * k, p.s);
        } else draw(`${id}-in`, c, p.x * 0.5, p.y * 0.5, 0, 1, p.state === "in" ? 1 : clamp(1 - Math.hypot(p.x, p.y) / 12));
      };
      draw("base", c);
      const rim = y - 13.4 * UP * mm;
      const r = 46.8 * mm;
      ctx.beginPath();
      ctx.ellipse(x, rim, r, r * FLAT, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(4,20,15,.3)";
      ctx.fill();
      SMALL.forEach(part);
      part("battery");
      part("board");
      // the front wall of the base stands before everything inside it
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x - 80 * mm, rim);
      ctx.lineTo(x - r, rim);
      ctx.ellipse(x, rim, r, r * FLAT, 0, Math.PI, 0, true);
      ctx.lineTo(x + 80 * mm, rim);
      ctx.lineTo(x + 80 * mm, rim + 120 * mm);
      ctx.lineTo(x - 80 * mm, rim + 120 * mm);
      ctx.clip();
      draw("base", c);
      part("switch");
      part("socket");
      ctx.restore();
      part("cover");

      if (now === "won") {
        // the screws turn in, then the light comes on
        const k = clamp((t - wonAt) / 750);
        if (k < 1)
          SCREWS.forEach(([sx, sy]) => {
            const far = (1 - smooth(k)) * 26;
            const out = Math.hypot(sx, sy + 12);
            draw("screw", c, sx + (sx / out) * far, sy + ((sy + 12) / out) * far, (1 - k) * 14, 1 + (1 - k) * 0.6, clamp(k * 4));
          });
        const glow = clamp((t - wonAt - 700) / 500);
        if (glow > 0) {
          ctx.save();
          ctx.globalAlpha = glow;
          ctx.lineCap = "round";
          ctx.strokeStyle = "#9dffd2";
          ctx.shadowColor = "#3dffa8";
          ctx.shadowBlur = 26 + Math.sin(t / 380) * 8;
          ctx.lineWidth = 2.1 * mm;
          ctx.beginPath();
          ctx.moveTo(x + (-7.4 - 8.1) * mm, y - (9.1 + 3.4) * mm);
          ctx.lineTo(x + (-7.4 + 8.1) * mm, y - (9.1 - 3.4) * mm);
          ctx.stroke();
          ctx.stroke();
          ctx.restore();
        }
      }
      ctx.restore();

      // parts that lie around, the big ones below the small ones
      const order = (["cover", "board", "battery", ...SMALL] as PartId[]).sort((a, b) => Number(piece(a).state !== "loose") - Number(piece(b).state !== "loose"));
      for (const id of order) {
        const p = piece(id);
        const small = (SMALL as readonly string[]).includes(id);
        if (p.state === "loose" || p.state === "held" || p.state === "above" || (p.state === "down" && small)) {
          const up = p.state === "loose" ? 0 : 9;
          const bob = p.state === "loose" && !still ? Math.sin(t / 900 + p.r * 9) * 0.9 : 0;
          const jolt = Math.sin(p.shake * 26) * p.shake * 5;
          const h = home(id);
          ctx.beginPath();
          ctx.ellipse(x + (h[2] + p.x) * mm, y - (h[3] + p.y - h[1] * 0.42 * p.s - up) * mm, h[0] * 0.42 * p.s * mm, h[0] * 0.17 * p.s * mm, 0, 0, Math.PI * 2);
          ctx.fillStyle = p.state === "loose" ? "rgba(2,14,10,.28)" : "rgba(2,14,10,.12)";
          ctx.fill();
          draw(id === "cover" ? "cover-bare" : id, c, p.x + jolt, p.y + bob, p.r, p.s * (p.hot && p.state === "loose" ? 1.07 : 1), p.state === "down" ? clamp(Math.hypot(p.x, p.y) / 12) : 1);
        }
        const el = spots.current[id];
        if (el && now === "game") {
          const h = home(id);
          const w = Math.max(48, h[0] * p.s * mm);
          const hh = Math.max(48, h[1] * p.s * mm);
          el.style.width = `${w}px`;
          el.style.height = `${hh}px`;
          el.style.transform = `translate(${x + (h[2] + p.x) * mm - w / 2}px,${y - (h[3] + p.y) * mm - hh / 2}px)`;
        }
      }

      for (const q of pulses) {
        const k = clamp((t - q.t) / 800);
        const w = (48 + smooth(k) * 34 * q.big) * mm;
        ctx.beginPath();
        ctx.ellipse(x, rim, w, w * FLAT, 0, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(125,255,200,${(1 - k) ** 2 * 0.8})`;
        ctx.lineWidth = (1 - k) * 2.5 + 0.5;
        ctx.stroke();
      }
      ctx.lineWidth = 1;
      pulses = pulses.filter((q) => t - q.t < 800);

      for (const s of sparks) {
        ctx.globalAlpha = clamp(s.life * 1.6);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(x + s.x * mm, y - s.y * mm, s.size * mm * (0.4 + s.life * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (since < 520) {
        const k = since / 520;
        const g = ctx.createRadialGradient(x, y, 0, x, y, (30 + k * 90) * mm);
        g.addColorStop(0, `rgba(255,236,196,${(1 - k) ** 2 * (still ? 0 : 0.85)})`);
        g.addColorStop(0.4, `rgba(255,150,70,${(1 - k) ** 2 * (still ? 0 : 0.45)})`);
        g.addColorStop(1, "rgba(255,120,50,0)");
        ctx.fillStyle = g;
        ctx.fillRect(-20, -20, W + 40, H + 40);
      }
      ctx.restore();

      const show = now === "look" ? clamp((lift.cover - 0.55) / 0.4) : 0;
      const last = { left: -1e3, right: -1e3 };
      NOTES.forEach((n, i) => {
        const el = notes.current[i];
        if (!el || !el.offsetWidth) return;
        const up = n.part ? lift[n.part] * LIFT[n.part] : 0;
        const px = x + (n.at[0] + lean * up * 0.07) * mm;
        const py = y - (n.at[1] + up) * mm;
        const top = Math.max(py - 14, last[n.side] + 24);
        last[n.side] = top + el.offsetHeight;
        el.style.transform = `translateY(${top}px)`;
        el.style.opacity = String(show);
        const edge = n.side === "left" ? el.offsetLeft + el.offsetWidth + 14 : el.offsetLeft - 14;
        const bend = n.side === "left" ? px - 36 : px + 36;
        lines.current[i]?.setAttribute("points", `${edge},${top + 14} ${bend},${top + 14} ${px},${py}`);
        lines.current[i]?.setAttribute("opacity", String(show * 0.55));
        dots.current[i]?.setAttribute("cx", String(px));
        dots.current[i]?.setAttribute("cy", String(py));
        dots.current[i]?.setAttribute("opacity", String(show));
      });
    };

    /** The nearest place on the stage where the whole part can be seen, for its middle, in pixels. */
    const inside = (p: Piece, x: number, y: number, c: Cam) => {
      const [w, h] = home(p.id);
      const [cos, sin] = [Math.abs(Math.cos(p.r)), Math.abs(Math.sin(p.r))];
      const half = ((w * cos + h * sin) / 2) * p.s * c.mm + 10;
      const tall = ((w * sin + h * cos) / 2) * p.s * c.mm + 10;
      return [clamp(x, half, W - half), clamp(y, tall, H - tall)];
    };
    const above = (id: PartId) => (id === "cover" ? 52 : id === "board" || id === "battery" ? 62 : 14);
    /** How far a part is from its place, or from the way down to it, in mm. */
    const reach = (p: Piece) => Math.hypot(p.x, p.y - clamp(p.y, 0, above(p.id)));

    /** Moves everything on by 1/120 of a second. Returns true while something still moves. */
    const tick = (c: Cam) => {
      let busy = false;
      const to = now !== "look" ? 0 : pinned ? 1 : goal.open;
      for (const id of TALL) {
        const d = to - lift[id];
        if (Math.abs(d) > 0.0008) busy = true;
        lift[id] = still || Math.abs(d) <= 0.0008 ? to : lift[id] + d * SPEED[id] * 0.5;
      }
      const dl = (now === "look" ? goal.lean : 0) - lean;
      if (Math.abs(dl) > 0.001) busy = true;
      lean = still ? 0 : lean + dl * 0.04;
      const dg = (now === "look" ? 0 : 1) - game;
      if (Math.abs(dg) > 0.001) busy = true;
      game = still || Math.abs(dg) <= 0.001 ? game + dg : game + dg * 0.03;
      tilt *= 0.985;
      rumble *= 0.988;

      dipV += -dip * 0.03 - dipV * 0.16;
      dip += dipV;

      for (const p of pieces) {
        p.shake = Math.max(0, p.shake - 0.02);
        if (p.state === "in") continue;
        busy = true;
        const small = (SMALL as readonly string[]).includes(p.id);
        const out = small ? { sensor: [-14, 5], switch: [16, -6], socket: [8, -14] }[p.id as (typeof SMALL)[number]] : [0, p.hop];
        const at = home(p.id);
        const [hx, hy] = hand ? inside(p, hand.x - hand.dx, hand.y - hand.dy, c) : [0, 0];
        const aim = p.state === "held" ? { x: (hx - c.x) / c.mm - at[2], y: (c.y - hy) / c.mm - at[3], r: clamp(p.vx * 0.09, -0.35, 0.35), s: 1 } : p.state === "loose" ? land(p, c) : p.state === "above" ? { x: out[0], y: out[1], r: 0, s: 1 } : { x: 0, y: 0, r: 0, s: 1 };
        const [k, f] = p.state === "held" ? [0.045, 0.36] : p.state === "loose" ? [0.0042, 0.085] : p.state === "above" ? [0.011, 0.17] : [0.013, 0.2];
        if (still) Object.assign(p, aim, { vx: 0, vy: 0, vr: 0 });
        p.vx += (aim.x - p.x) * k - p.vx * f;
        p.vy += (aim.y - p.y) * k - p.vy * f;
        p.vr += (aim.r - p.r) * k - p.vr * f;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        p.s += (aim.s - p.s) * 0.05;
        const off = Math.hypot(aim.x - p.x, aim.y - p.y);
        if (p.state === "held" && hand) {
          // the part swings until its middle is under the cursor
          hand.dx *= 0.97;
          hand.dy *= 0.97;
          if (reach(p) < MAGNET && performance.now() - hand.since > 250) {
            if (!whyNot(p.id, done)) {
              hand = null;
              setHeld(null);
              fit(p.id);
            } else if (!warned) {
              warned = true;
              p.shake = 1;
              setHint(whyNot(p.id, done)!);
            }
          } else if (reach(p) > MAGNET * 2) warned = false;
        }
        if (p.state === "above" && off < 2.5) p.state = "down";
        else if (p.state === "down" && off < 0.35) arrive(p);
      }
      for (const s of sparks) {
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 - 0.022;
        s.life -= 0.0095;
      }
      sparks = sparks.filter((s) => s.life > 0);
      return busy || sparks.length > 0 || pulses.length > 0 || Math.abs(dip) > 0.01 || rumble > 0.01 || now === "won";
    };

    const step = (t: number) => {
      frame = 0;
      const n = clamp(Math.round((t - before) / 8.33), 1, 5);
      before = t;
      let busy = false;
      for (let i = 0; i < n; i++) busy = tick(camera()) || busy;
      paint(t);
      if ((busy || t - burstAt < 600) && near) go();
    };
    const go = () => {
      if (!frame) frame = requestAnimationFrame(step);
    };

    const puff = (x: number, y: number, n: number, power: number, colors: string[]) => {
      if (still) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = power * (0.35 + Math.random());
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.8 + power * 0.25, life: 0.5 + Math.random() * 0.5, size: 0.35 + Math.random() * 0.9, color: colors[i % colors.length] });
      }
    };

    const setGame = (m: Mode) => {
      now = m;
      setMode(m);
    };

    /** One wave through the dots behind the puck. */
    const ripple = () => {
      const b = box.getBoundingClientRect();
      const c = camera();
      box.dispatchEvent(new CustomEvent("ripple", { bubbles: true, detail: { x: b.left + c.x, y: b.top + c.y } }));
    };

    const burst = () => {
      if (now === "game") return;
      ripple();
      shake.reset();
      rounds = rumble = 0;
      need = ROUNDS.later;
      timers.forEach(clearTimeout);
      timers = [];
      for (const p of pieces) {
        const up = p.id in LIFT ? lift[p.id as Tall] * LIFT[p.id as Tall] : 0;
        const l = land(p, { ...camera() });
        const far = Math.hypot(l.x, l.y) || 1;
        Object.assign(p, { state: "loose", x: 0, y: up, r: 0, s: 1, shake: 0, hot: false, rest: null });
        p.vx = (l.x / far) * 3.1;
        p.vy = (l.y / far) * 2.4 + 1.5;
        p.vr = (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.06);
      }
      for (const id of TALL) lift[id] = 0;
      tilt = 0.16;
      done = [];
      helped = false;
      pinned = false;
      burstAt = started = performance.now();
      puff(0, 6, 60, 1.5, ["#ffd98a", "#ff9a4d", "#ffffff", "#ffe9c4"]);
      setOpen(false);
      setPlaced([]);
      setHint(PICK);
      setGame("game");
      go();
    };

    const arrive = (p: Piece) => {
      Object.assign(p, { state: "in", x: 0, y: 0, r: 0, s: 1, vx: 0, vy: 0, vr: 0 });
      const h = home(p.id);
      const small = (SMALL as readonly string[]).includes(p.id);
      puff(h[2], h[3], small ? 10 : 18, 0.6, ["#9dffd2", "#ffffff"]);
      if (!still) {
        pulses.push({ t: performance.now(), big: small ? 0.6 : 1 });
        dipV = small ? 0.16 : 0.4;
      }
      if (p.id !== "cover") return;
      const ms = performance.now() - started;
      let best = 0;
      try {
        best = Number(localStorage.getItem(BEST)) || 0;
        if (!helped && (!best || ms < best)) localStorage.setItem(BEST, String(Math.round((best = ms))));
      } catch {
        // the browser keeps nothing: then there is only this time
      }
      ripple();
      wonAt = performance.now();
      calmUntil = wonAt + 2500;
      goal = { open: 0, lean: 0 };
      setTime({ ms, best, helped });
      setHint("");
      setGame("won");
    };

    const fit = (id: PartId) => {
      const p = piece(id);
      if (p.state !== "loose" && p.state !== "held") return;
      const no = whyNot(id, done);
      if (no) {
        p.shake = 1;
        setHint(no);
        go();
        return;
      }
      done = [...done, id];
      p.state = "above";
      p.hop = clamp(p.y, 26, above(id));
      p.hot = false;
      setPlaced(done);
      setHint(id === "cover" ? "" : `${PARTS[id].name} is in. ${PICK}`);
      go();
    };

    const point = (e: { clientX: number; clientY: number }) => {
      const b = box.getBoundingClientRect();
      return { x: e.clientX - b.left, y: e.clientY - b.top };
    };
    /** Puts the part down where it is. */
    const drop = () => {
      if (!hand) return;
      const { p } = hand;
      hand = null;
      setHeld(null);
      const c = camera();
      const h = home(p.id);
      // on top of the case it would be in the way: then it goes back to where it was
      if (reach(p) > 45) {
        const [x, y] = inside(p, c.x + (h[2] + p.x) * c.mm, c.y - (h[3] + p.y) * c.mm, c);
        p.rest = [0.5 + (x - W / 2) / L, y / H];
      }
      p.state = "loose";
      setHint(PICK);
      go();
    };
    const grab: Api["grab"] = (id, e) => {
      const p = piece(id);
      if (now !== "game" || p.state !== "loose" || performance.now() - dropped < 60) return;
      const q = point(e);
      const c = camera();
      const h = home(id);
      hand = { p, ...q, dx: q.x - (c.x + (h[2] + p.x) * c.mm), dy: q.y - (c.y - (h[3] + p.y) * c.mm), since: performance.now(), press: { ...q, t: performance.now() } };
      p.state = "held";
      p.hot = false;
      warned = false;
      setHeld(id);
      setHint(whyNot(id, done) ?? `${PARTS[id].name}. Move it to the green glow.`);
      go();
    };
    const carry = (e: PointerEvent) => {
      if (!hand) return;
      Object.assign(hand, point(e));
      go();
    };
    // A tap picks the part up and it stays in the hand, also when the touchpad is tapped by accident. It goes down again
    // with a new double tap, with Escape, or when the button was held for the whole way.
    const press = (e: PointerEvent) => {
      if (!hand) return;
      const t = performance.now();
      const other = (e.target as HTMLElement).dataset?.part;
      hand.press = { ...point(e), t };
      if (t - hand.since < 600) return;
      if (other && other !== hand.p.id) drop();
      else if (t - lastPress < 450) {
        drop();
        dropped = t;
      }
      lastPress = t;
    };
    const release = (e: PointerEvent) => {
      if (!hand?.press) return;
      const q = point(e);
      const { x, y, t } = hand.press;
      hand.press = null;
      if (performance.now() - t > 300 && Math.hypot(q.x - x, q.y - y) > 60) drop();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && drop();

    api.current = {
      pin: (on) => {
        if (now === "won") setGame("look");
        pinned = on;
        setOpen(on);
        go();
      },
      burst,
      grab,
      fit,
      hover: (id, on) => {
        piece(id).hot = on;
        go();
      },
      build: () => {
        helped = true;
        drop();
        const left = [...PART_IDS.filter((p) => !done.includes(p))];
        left.forEach((id, i) => timers.push(window.setTimeout(() => fit(id), i * 420)));
      },
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const b = box.getBoundingClientRect();
      const dx = e.clientX - b.left - W / 2;
      const dy = e.clientY - b.top - H / 2;
      const reach = Math.min(L * 0.42, 460);
      const far = Math.hypot(dx / reach, dy / (H * 0.62));
      if (now === "game") return;
      const c = camera();
      const on = Math.abs(e.clientX - b.left - c.x) < 95 * c.mm && Math.abs(dy) < H * 0.45;
      if (!on || performance.now() < calmUntil) {
        shake.reset(dx);
        rounds = 0;
      } else {
        const n = shake.move(dx, e.timeStamp, Math.max(60, 28 * c.mm));
        if (n > rounds) rumble = n / need;
        rounds = n;
        if (n >= need) return burst();
      }
      if (now === "won") {
        if (performance.now() < calmUntil + 3500) return;
        setGame("look");
      }
      goal = { open: 1 - smooth(clamp((far - 0.35) / 0.65)), lean: clamp(dx / reach, -1, 1) };
      go();
    };
    const leave = () => {
      goal = { open: 0, lean: 0 };
      go();
    };
    // a phone has no cursor: the puck opens while it scrolls through the middle of the screen
    const scroll = () => {
      if (!near || now !== "look") return;
      const b = box.getBoundingClientRect();
      const off = (b.top + b.height / 2 - innerHeight / 2) / innerHeight;
      goal = { open: 1 - smooth(clamp((Math.abs(off) - 0.12) / 0.4)), lean: clamp(off * 2, -1, 1) };
      go();
    };

    const watch = new IntersectionObserver(
      ([e]) => {
        near = e.isIntersecting;
        if (!near) return;
        for (const id of Object.keys(PICS) as Pic[]) {
          if (pics[id]) continue;
          pics[id] = new Image();
          pics[id].onload = go;
          pics[id].src = `/site/part-${id}.webp`;
        }
        go();
      },
      { rootMargin: "500px" },
    );
    watch.observe(box);
    box.addEventListener("pointerdown", press);
    box.addEventListener("pointermove", carry);
    addEventListener("pointerup", release);
    addEventListener("keydown", key);
    const resize = new ResizeObserver(size);
    resize.observe(box);
    if (mouse) {
      box.addEventListener("pointermove", move);
      box.addEventListener("pointerleave", leave);
    } else if (!still) addEventListener("scroll", scroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
      watch.disconnect();
      resize.disconnect();
      box.removeEventListener("pointerdown", press);
      box.removeEventListener("pointermove", carry);
      removeEventListener("pointerup", release);
      removeEventListener("keydown", key);
      box.removeEventListener("pointermove", move);
      box.removeEventListener("pointerleave", leave);
      removeEventListener("scroll", scroll);
    };
  }, []);

  const button = "min-h-11 rounded-md border border-white/40 px-4 font-semibold transition-colors hover:bg-white/10";
  const gap = "clamp(1.125rem,4vw,3rem)";
  const edge = `max(${gap},calc(50% - ${COLUMN / 2}rem + ${gap}))`;

  return (
    <section aria-labelledby="inside" className="relative mt-20 overflow-hidden bg-[radial-gradient(60%_60%_at_50%_52%,#17513f_0%,#0c2f24_55%,#082019_100%)] text-white md:mt-28">
      <DotField />
      <div ref={stage} className={`relative h-[max(38rem,min(90svh,54rem))] overflow-hidden select-none ${held ? "cursor-grabbing" : ""}`}>
        <canvas ref={canvas} aria-hidden className="absolute inset-0 h-full w-full" />
        <svg aria-hidden className="pointer-events-none absolute inset-0 hidden h-full w-full lg:block">
          {NOTES.map((n, i) => (
            <g key={n.name}>
              <polyline ref={(el) => void (lines.current[i] = el)} fill="none" stroke="white" opacity={0} />
              <circle ref={(el) => void (dots.current[i] = el)} r={3.5} fill="white" opacity={0} />
            </g>
          ))}
        </svg>
        <div aria-hidden className="hidden lg:block">
          {NOTES.map((n, i) => (
            <div
              key={n.name}
              ref={(el) => void (notes.current[i] = el)}
              style={{ opacity: 0, [n.side]: edge }}
              className={`pointer-events-none absolute top-0 w-56 ${n.side === "left" ? "text-right" : ""}`}
            >
              <b className="block text-lg leading-7 font-semibold">{n.name}</b>
              <span className="text-white/75">{n.text}</span>
            </div>
          ))}
        </div>
        {mode === "game" &&
          PART_IDS.filter((id) => !placed.includes(id)).map((id) => (
            <button
              key={id}
              ref={(el) => void (spots.current[id] = el)}
              type="button"
              data-part={id}
              aria-label={`Put in the ${PARTS[id].name.toLowerCase()}`}
              onPointerEnter={() => api.current?.hover(id, true)}
              onPointerLeave={() => api.current?.hover(id, false)}
              onPointerDown={(e) => e.button === 0 && api.current?.grab(id, e)}
              // Enter on the keyboard puts the part in at once
              onClick={(e) => e.detail === 0 && api.current?.fit(id)}
              className={`absolute top-0 left-0 touch-none rounded-lg ${held ? "cursor-grabbing" : "cursor-grab"}`}
            />
          ))}
        <div className="pointer-events-none absolute inset-x-0 top-8 flex items-start justify-between gap-4 md:top-10" style={{ paddingInline: edge }}>
          <div>
            <h2 id="inside" className="m-0 text-3xl leading-[1.1] font-semibold md:text-[2.75rem]">
              {mode === "game" ? "Build it again" : mode === "won" ? "Good as new" : "Look inside"}
            </h2>
            <p role="status" className="m-0 mt-2 max-w-[17rem] text-white/85">
              {mode === "game"
                ? hint
                : mode === "won"
                  ? time.helped
                    ? "We did that one together."
                    : `You built it in ${seconds(time.ms)}.${time.best && time.best < time.ms ? ` Your best is ${seconds(time.best)}.` : ""}`
                  : ""}
              {mode === "look" && <span className="hidden [@media(hover:hover)]:inline">Move closer to open it. Shake it left and right to break it.</span>}
            </p>
          </div>
          <div className="pointer-events-auto flex shrink-0 flex-col items-end gap-2 sm:flex-row sm:items-center">
            {mode === "game" ? (
              <>
                <span className="px-2 text-lg font-semibold" aria-label={`${placed.length} of ${PART_IDS.length} parts are in`}>
                  {placed.length} / {PART_IDS.length}
                </span>
                <button type="button" className={button} onClick={() => api.current?.build()}>
                  Build it for me
                </button>
              </>
            ) : (
              <>
                <button type="button" className={button} onClick={() => api.current?.burst()}>
                  {mode === "won" ? "Break it again" : "Break it"}
                </button>
                <button type="button" aria-pressed={open} className={`${button} max-sm:motion-safe:hidden`} onClick={() => api.current?.pin(!open)}>
                  {open ? "Close it" : "Keep it open"}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      <ul className="wrap relative m-0 grid list-none gap-5 pb-10 sm:grid-cols-2 lg:sr-only">
        {NOTES.map((n) => (
          <li key={n.name}>
            <b className="block text-lg font-semibold">{n.name}</b>
            <span className="text-white/75">{n.text}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
