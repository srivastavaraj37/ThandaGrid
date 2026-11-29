# ThandaGrid simulation (Python)

Room model (`roomsim.py`) and 1,000 home Delhi feeder (`feeder.py`). All results are **simulated**.

Run (Python 3.10+, numpy):

1. `python roomsim.py`  four cities, season kWh, May evening kW, comfort -> `room_results.json`
2. `python feeder.py`   feeder load 5 PM to 7 AM -> `feeder_results.json`
3. `python plots.py`    figures in `fig/` and `feeder_stats.json` (needs matplotlib)

The published feeder numbers (746 kW to 509 kW, 31.7% cut) are the peak of the **9 minute rolling mean**
between 7 and 11 PM (`plots.py`). The raw one minute peaks are 750.7 kW and 519.7 kW.

`python export_fixtures.py` writes these results into `web/lib/__fixtures__/`, where the TypeScript port
(`web/lib/sim`) is tested against them (`cd web && npm test`). `dss_feeder.py` is the OpenDSS power flow check.
