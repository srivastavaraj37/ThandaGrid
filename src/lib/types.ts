export type FanSpeed = 'low' | 'medium' | 'high';
export type AcMode = 'cool' | 'fan';

/** Last state reported by a puck. `ts` is epoch milliseconds. */
export interface Telemetry {
  temp: number;
  humidity: number;
  acOn: boolean;
  setTemp: number;
  fan: FanSpeed;
  mode: AcMode;
  overrideUntil: number | null;
  ts: number;
}

/** What the app sends to `thanda/{deviceId}/cmd`. */
export interface PuckCommand {
  power: boolean;
  setTemp: number;
  fan: FanSpeed;
  mode: AcMode;
  override: number | null;
}

export interface Device {
  id: string;
  name: string;
  room: string;
  online: boolean;
  firmwareVersion: string;
  /** Wi-Fi RSSI in dBm (e.g. -52). */
  wifiSignal?: number;
}

export interface DailyStat {
  /** yyyy-mm-dd */
  date: string;
  kWh: number;
  rupeesSaved: number;
}

export type GridEventStatus = 'pending' | 'accepted' | 'declined';

export interface GridEvent {
  id: string;
  title: string;
  message: string;
  createdAt: number;
  status: GridEventStatus;
  credits: number;
  durationMinutes?: number;
}

export interface ActiveGridHelp {
  eventId: string;
  startedAt: number;
  endsAt: number;
  untilLabel: string;
  credits: number;
}

export type ConnectionState = 'connecting' | 'online' | 'offline';

export interface AppSettings {
  language: 'english' | 'hindi';
  unit: 'celsius' | 'fahrenheit';
  notifications: boolean;
  comfortLimit: number;
  mockMode: boolean;
}

/** Minutes since midnight. The daily plan is deliberately simple and local to the device. */
export interface DayPlan {
  /** Start of the grid peak window. */
  peakStart: number;
  /** End of the grid peak window. */
  peakEnd: number;
  /** When the room is pre-cooled ahead of the peak. */
  precoolAt: number;
}
