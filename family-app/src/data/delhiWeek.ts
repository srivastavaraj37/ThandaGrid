/**
 * REAL weather: daily highest and lowest temperature (C) in Delhi (28.61 N, 77.21 E), from the Open-Meteo
 * historical weather archive (open-meteo.com, CC BY 4.0). Weather model history, not one station's thermometer.
 * The savings worked out from it are SIMULATED (lib/savingsModel.ts).
 */
export interface WeatherDay {
  date: string;
  max: number;
  min: number;
}

/** The three days before, so the model's walls and floor start as warm as they would have been. */
export const DELHI_DAYS_BEFORE: WeatherDay[] = [
  { date: '2026-05-22', max: 42.2, min: 32.0 },
  { date: '2026-05-23', max: 41.4, min: 31.6 },
  { date: '2026-05-24', max: 42.4, min: 30.1 },
];

/** Monday to Sunday, the last full week of May 2026. */
export const DELHI_WEEK: WeatherDay[] = [
  { date: '2026-05-25', max: 43.1, min: 32.9 },
  { date: '2026-05-26', max: 42.7, min: 31.9 },
  { date: '2026-05-27', max: 43.5, min: 31.5 },
  { date: '2026-05-28', max: 40.6, min: 28.2 },
  { date: '2026-05-29', max: 33.9, min: 26.1 },
  { date: '2026-05-30', max: 35.6, min: 23.8 },
  { date: '2026-05-31', max: 33.4, min: 23.4 },
];
