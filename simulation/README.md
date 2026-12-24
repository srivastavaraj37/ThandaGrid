# ThandaGrid simulation (Python)

Room model (`roomsim.py`) and 1,000 home Delhi feeder (`feeder.py`). All results are simulated.

Run (Python 3.10+, numpy):

1. `python roomsim.py`  four cities, season kWh, May evening kW, comfort -> `room_results.json`
2. `python feeder.py`   feeder load 5 PM to 7 AM -> `feeder_results.json`
3. `python plots.py`    figures in `fig/` and `feeder_stats.json` (needs matplotlib)

The published feeder numbers (746 kW to 509 kW, 31.7% cut) are the peak of the 9 minute rolling mean
between 7 and 11 PM (`plots.py`). The raw one minute peaks are 750.7 kW and 519.7 kW.

`python export_fixtures.py` writes these results into `web/lib/__fixtures__/`, where the TypeScript port
(`web/lib/sim`) is tested against them (`cd web && npm test`). `dss_feeder.py` is the OpenDSS power flow check.

## DISCOM event rule (simulated, `web/scripts/sim-event-alt.ts`)

Run from `web/`: `npx tsx scripts/sim-event-alt.ts`. Same homes and physics as the fleet simulation
(`web/lib/sim`), hot May day in Delhi, event 6:30 PM to midnight every evening (steady state). kW = highest
9-minute average AC load in each window. "Hot h" = home-hours above the comfort limit, summed over all homes.

Rule in the comfort rules now (option C2, as in the proposal): during a DISCOM event, homes hold 28 °C from 6:30 PM
(taking priority over the 25 °C pre cool) to midnight, each home ending within its own 45 minute spread slot.
Only the ceiling fan goes up (low to medium); the AC stays at 28 °C. Comfort guard and the family's own remote
still win. Row REAL runs the real `lib/tg-logic.ts` (identical to `firmware/ThandaPuck/tg_logic.h`) and matches
C2 exactly. Rows B, C and C3 are local copies kept only for comparison (C3, fan low, was the rule from 2 to 24 Dec).

What the request does on Feeder 1, against the same evening without it: 16 kW lower at 6:30 to 7 PM, 15 to
19 kW lower from 11 PM to 1 AM, and 16 kW higher from 7 to 11 PM, because the faster fans draw a little more
while the AC setting there is the same. The saving comes from holding 28 °C longer, not from the fan; the fan
keeps the warmer room comfortable. Over 6:30 PM to midnight the energy is about the same (2120 against 2102 kWh).

Feeder 1 (1000 homes, 4 × 400 kVA):

| Scenario | 6:30 to 7 PM | 7 to 11 PM | 11 PM to 12 | 12 to 1 AM | kWh 6:30 to 12 | Max load | Hot h |
|---|---|---|---|---|---|---|---|
| A. No event | 307 | 475 | 382 | 358 | 2102 | 61% | 71.9 |
| B. Previous rule (fan medium, 7 to 11 PM only) | 307 | 490 | 386 | 358 | 2159 | 62% | 71.9 |
| C. 28 °C + fan medium, all end at midnight | 291 | 491 | 409 | 424 | 2123 | 62% | 71.9 |
| C2. As C, end spread over 45 min (in use) | 291 | 491 | 367 | 339 | 2120 | 62% | 72.0 |
| C3. As C2, fan low (until 24 Dec) | 284 | 477 | 352 | 333 | 2049 | 61% | 72.0 |
| REAL rules now | 291 | 491 | 367 | 339 | 2120 | 62% | 72.0 |

Feeder 2 (640 homes, 2 × 400 kVA):

| Scenario | 6:30 to 7 PM | 7 to 11 PM | 11 PM to 12 | 12 to 1 AM | kWh 6:30 to 12 | Max load | Hot h |
|---|---|---|---|---|---|---|---|
| A. No event | 185 | 308 | 246 | 229 | 1334 | 78% | 45.4 |
| B. Previous rule | 185 | 318 | 247 | 229 | 1371 | 80% | 45.4 |
| C. All end at midnight | 174 | 318 | 263 | 270 | 1348 | 80% | 45.4 |
| C2. End spread (in use) | 174 | 318 | 235 | 216 | 1346 | 80% | 45.4 |
| C3. Fan low (until 24 Dec) | 169 | 309 | 225 | 211 | 1301 | 79% | 45.4 |
| REAL rules now | 174 | 318 | 235 | 216 | 1346 | 80% | 45.4 |

Comfort guard ran for 0 home-hours in every row. Minute by minute (dashboard request 6:30 PM to 12:45 AM,
compared with no request), Feeder 1 is up to 44 kW lower at 6:30 to 7 PM, shows a short bump of up to +40 kW
around 7:00 to 7:30 PM (homes that skipped the pre cool catch up), +10 to +18 kW from 7:30 to 11 PM (faster fans),
up to 50 kW lower from 11 PM to 12:45 AM and a small catch-up of up to +13 kW after 12:45 AM. Feeder 2: -30,
+25, +6 to +12, -33 and +9 kW.
Plain C was rejected because every home leaving 28 °C at midnight adds a new spike (+66 kW on Feeder 1).
Limits: one simulated hot day, no families declining or pressing their remote.
