# ThandaGrid simulation (Python)

One room (`roomsim.py`), 1,000 AC homes on one Delhi feeder (`feeder.py`) and the wires (`power_flow.py`).
All results are simulated.

Run (Python 3.10+, numpy):

1. `python roomsim.py`     four cities, season kWh, May evening kW, hours warmer or colder than the family likes -> `room_results.json`
2. `python feeder.py`      feeder load 5 PM to 7 AM -> `feeder_results.json`
3. `python power_flow.py`  transformer loading and losses -> `power_flow_results.json`
4. `python plots.py`       figures in `fig/` and `feeder_stats.json` (needs matplotlib)

`python export_fixtures.py` writes the results into `web/lib/__fixtures__/`, where the TypeScript port (`web/lib/sim`) is
tested against them (`cd web && npm test`).

## What the homes do

- **Without ThandaGrid** each home stays at its own setting all night. The settings follow a survey of 975 Indian homes
  with an AC. 24 °C was the most common one.
- **With ThandaGrid** each home gets the temperature it likes, 2 °C more from 7 to 11 PM (never above 26 °C) and 1 °C more
  from about 2 to 7 AM. Homes that already set more than the limit are left alone. Homes change at 11 PM and at 2 AM in
  turns, over 45 minutes.
- **With grid help** a home that says yes goes 3 °C above its own temperature (never above 27 °C) from 6:30 PM to midnight.
- Someone who sets 16 to 20 °C usually wants the room cool quickly. We count such a home as comfortable at 24 °C.
  This is our assumption. A real puck learns it from the family.
- No ceiling fan is counted. ThandaGrid does not control the fan.

## Results

Feeder, 1,000 homes, hot May evening, highest 9 minute average from 7 to 11 PM:

| | Peak | Lower by |
|---|---|---|
| Without ThandaGrid | 665 kW | |
| With ThandaGrid | 567 kW | 14.7% |
| Every home also says yes to a help request | 515 kW | 22.5% |

If all homes went back at 11 PM together, the load would jump to 674 kW. In turns it is 532 kW.

One home in Delhi, 1.5 ton AC, April to September, Rs 7 a unit:

| The family leaves the AC at | kWh before | kWh with ThandaGrid | Saved |
|---|---|---|---|
| 18 °C | 1,403 | 668 | Rs 5,149 |
| 22 °C | 940 | 844 | Rs 674 |
| 24 °C | 753 | 668 | Rs 596 |
| 26 °C | 588 | 559 | Rs 201 |

The price of the saving: about 4 hours a night, mostly in the evening peak, the room is a little warmer than the family likes.

Check against real homes: a field study measured 44% less energy at 28 °C than at 24 °C (Gokarakonda et al., Energies
2023). The same two settings in our room give 41.5 to 45.6% in the four cities. The study had the ceiling fan on.

Power flow: the fullest transformer goes from 73% to 67%, and to 64% with grid help. `power_flow.py` is our own solver.
`python power_flow.py --check` compares it with the OpenDSS run of our first version
(`opendss_results_first_version.json`): loading within 0.2 points, losses about 7% higher.

## Help request on the website's feeders

`npx tsx scripts/sim-report.ts` from `web/` prints every number the website uses. Feeder 1, against the same evening
without the request: 41 kW lower from 6:30 to 7 PM, 39 kW lower from 7 to 11 PM and 124 kW lower from 11 PM to midnight. There is
a short rise of up to 13 kW around 7 PM and a catch-up of up to 40 kW after 12:45 AM, when the load is far below the peak.

Limits: one simulated hot day, and no families pressing their remote.
