import type { DailyStat, DayPlan, Device, GridEvent, PuckNetwork, Telemetry } from '@/lib/types';

export const MOCK_DEVICES: Device[] = [
  {
    id: 'puck-living',
    name: 'ThandaPuck',
    room: 'Living room',
    online: true,
    firmwareVersion: '1.4.2',
    wifiSignal: -52,
  },
  {
    id: 'puck-bedroom',
    name: 'ThandaPuck',
    room: 'Bedroom',
    online: true,
    firmwareVersion: '1.4.2',
    wifiSignal: -64,
  },
  {
    id: 'puck-study',
    name: 'ThandaPuck',
    room: 'Study',
    online: false,
    firmwareVersion: '1.4.0',
    wifiSignal: -79,
  },
];

export const MOCK_DEVICE: Device = MOCK_DEVICES[0];

export const INITIAL_TELEMETRY: Telemetry = {
  temp: 29.4,
  humidity: 62,
  acOn: true,
  setTemp: 28,
  fan: 'low',
  mode: 'cool',
  overrideUntil: null,
  ts: Date.now(),
};

/** Demo puck: the Wi-Fi networks page has something to show. */
export const DEMO_NETWORKS: PuckNetwork[] = [
  { name: 'Home Wi-Fi', home: true, inUse: true, wrongPassword: false },
  { name: 'Phone hotspot 1', home: false, inUse: false, wrongPassword: false },
  { name: 'Phone hotspot 2', home: false, inUse: false, wrongPassword: false },
];

export const MOCK_TELEMETRY_BY_DEVICE: Record<string, Telemetry> = {
  'puck-living': INITIAL_TELEMETRY,
  'puck-bedroom': {
    temp: 26.8,
    humidity: 58,
    acOn: true,
    setTemp: 26,
    fan: 'low',
    mode: 'cool',
    overrideUntil: null,
    ts: Date.now(),
  },
  'puck-study': {
    temp: 30.6,
    humidity: 65,
    acOn: false,
    setTemp: 28,
    fan: 'medium',
    mode: 'cool',
    overrideUntil: null,
    ts: Date.now() - 1000 * 60 * 18,
  },
};

function dayKey(offset: number): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Deterministic sample data: no network, same shape as Firestore `dailyStats`. */
export const MOCK_DAILY_STATS: DailyStat[] = Array.from({ length: 30 }, (_, i) => {
  const offset = 29 - i;
  const wave = Math.sin(i * 0.7) * 1.1 + Math.cos(i * 0.31) * 0.6;
  return {
    date: dayKey(offset),
    kWh: Math.max(0.4, Number((3.1 + wave).toFixed(2))),
    rupeesSaved: Math.max(4, Math.round(8 + wave * 2.5 + (i % 5) * 1.1)),
  };
});

export const GRID_REQUEST_MESSAGE =
  "The grid is under pressure tonight. If you help, your AC goes up to 3 °C above your usual temperature from 6:30 PM to about midnight, never above 27 °C.";

export function createMockGridRequest(): GridEvent {
  return {
    id: `grid-${Date.now()}`,
    title: 'Grid help',
    message: GRID_REQUEST_MESSAGE,
    createdAt: Date.now(),
    status: 'pending',
    credits: 12,
  };
}

export const MOCK_GRID_EVENTS: GridEvent[] = [
  {
    id: 'grid-demo-1',
    title: 'Grid help',
    message: GRID_REQUEST_MESSAGE,
    createdAt: Date.now() - 1000 * 60 * 60 * 26,
    status: 'accepted',
    credits: 12,
    durationMinutes: 120,
  },
  {
    id: 'grid-demo-2',
    title: 'Grid help',
    message: 'A hot evening. Your AC stayed a little warmer until midnight.',
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 4,
    status: 'accepted',
    credits: 9,
    durationMinutes: 60,
  },
];

export const MONTH_SAVINGS = MOCK_DAILY_STATS.reduce((sum, d) => sum + d.rupeesSaved, 0);
export const MONTH_ENERGY_KWH = MOCK_DAILY_STATS.reduce((sum, d) => sum + d.kWh, 0);

/** 19:00 to 23:00 peak. */
export const MOCK_DAY_PLAN: DayPlan = {
  peakStart: 19 * 60,
  peakEnd: 23 * 60,
};
