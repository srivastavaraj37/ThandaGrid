# ThandaGrid

Cuts the evening AC peak without making the room hot.

India's power peak (270 GW, 21 May 2026) now comes around 8 PM, after solar drops, and air conditioners are 60 to 70 GW
of it. Most ACs run at 20 to 24 °C with the fan off. ThandaGrid runs the ACs people already own at 27 to 28 °C with
the ceiling fan on, which stays inside India's comfort range for homes (field study, 15 homes), and spreads homes out in time so the
grid does not see a new spike at 11 PM. It has three parts: ThandaPuck, a Rs 650 device that controls any split AC
like a remote and hears the family's own remote; the ThandaGrid cloud (fleet scheduler, DISCOM help requests,
savings per home); and two apps, a Family app in Hindi, Tamil and English and a DISCOM dashboard. In our
simulation of a 1,000 home Delhi feeder the evening peak falls from 746 kW to 509 kW (31.7%), with zero hours above the
comfort limit.

Yuva Yodha Energy Tech Hackathon 2026 by Schneider Electric, Challenge 02: Smart Buildings.
Team: Saianshi Mohapatra (team leader), Esha Agrawal, Raj Srivastava.

![Architecture](docs/architecture.png)

- Live demo: https://thanda-grid.vercel.app (DISCOM dashboard `/discom`, family app `/home`, device `/device`)
- Demo video: linked on the website overview once published (`NEXT_PUBLIC_DEMO_VIDEO_URL`)
- Architecture diagram: [PNG](docs/architecture.png) · [PDF](docs/architecture.pdf)

Going live (EMQX Cloud, Supabase, Gemini, Vercel, the puck, the family app APK): follow [SETUP.md](SETUP.md), then
run `cd web && npm run check`.

## Real vs simulated data

There is one real device: our breadboard ThandaPuck with a DHT11 sensor. The family app shows its readings
when it is connected (live mode); without a puck it runs a Demo puck, labelled as such on Home, which runs the
real comfort rules against a simulated room. Its readings are shown with a
LIVE DEVICE badge and stored exactly as sent; if it is offline the apps say "Device offline, last seen at ..." and
never fill the gap. Everything else is simulation and carries a SIMULATED badge: the 1,960 homes on three
feeders, the season results, the other cities and the savings in rupees. The Open-Meteo weather forecast is real
third-party data; climate normals, tariff and the field-study figure are sample values. The full list is on the
`/about-data` page.

## Repository

```
family-app/   Family app (Expo / React Native): Android + iOS, and the web build served at /home
web/          Next.js 15 website: DISCOM dashboard, Device, Lab, About data, API routes;
              web/android is the DISCOM Android app (Capacitor)
firmware/     ESP32 firmware, comfort rules (tg_logic.h), 23 unit tests, Bluetooth setup, Wokwi demo
simulation/   Python room and feeder models, OpenDSS check
hardware/     schematic, PCB, STEP enclosure, bill of materials
docs/         architecture diagram (SVG, PNG, PDF), screenshots
```

## Run each part (3 steps each)

Web app
1. `cd web && npm install`
2. `cp .env.example .env.local` and fill it in (all keys are optional: without them the app runs with the simulated
   fleet and shows the real device as not connected)
3. `npm run dev`, open http://localhost:3000. Tests: `npm test` (65 tests), `npm run typecheck`, `npm run lint`.

Firmware
1. `cd firmware && g++ -std=c++17 test_logic.cpp -o t && ./t` (23 of 23 tests)
2. Copy `ThandaPuck/secrets.example.h` to `secrets.h`, pick the board and sensor in `ThandaPuck/tg_config.h`
3. Open `ThandaPuck/ThandaPuck.ino` in Arduino IDE (esp32 core 3.x) and upload. Details in `firmware/README.md`.

Simulation
1. `cd simulation && pip install numpy matplotlib`
2. `python roomsim.py && python feeder.py` (four cities, then the 1,000 home feeder)
3. `python plots.py` for the figures; `python export_fixtures.py` refreshes the fixtures the web tests compare against

Family app (family-app)
1. `cd family-app && npm ci`, then copy `.env.example` to `.env.local` (`EXPO_PUBLIC_USE_MOCK=false`,
   the EMQX `wss://...:8084/mqtt` URL and the `thandagrid-family` credential, `EXPO_PUBLIC_API_BASE=https://thanda-grid.vercel.app`)
2. `npm start` (Expo Go / dev client), `npm run typecheck`, `npx expo lint`
3. Android APK in the cloud: `npx eas-cli@latest build -p android --profile preview` (needs a free Expo account).
   For the website: `cd web && node scripts/build-family.mjs` rebuilds `web/public/family`.

DISCOM Android app
1. Set `NEXT_PUBLIC_API_BASE=https://thanda-grid.vercel.app` (in `web/.env.local` or the shell)
2. `cd web && npm run build:app` (static export copied into `web/android`; the family app is left out)
3. `cd android && gradlew assembleDebug` (needs Android Studio's JDK), then install
   `app/build/outputs/apk/debug/app-debug.apk` ("ThandaGrid DISCOM"). For push, add Firebase's
   `google-services.json` to `web/android/app/` and set `NEXT_PUBLIC_PUSH_ENABLED=1`.

## Services (all free tiers)

| Service | Used for | Setup |
|---|---|---|
| EMQX Cloud Serverless | MQTT broker for the puck (TLS 8883) and the apps (WebSocket TLS 8084, `/mqtt`) | three credentials and ACL rules, see SETUP.md step 1 |
| Supabase | device history and events | run `web/supabase/schema.sql` in the SQL editor |
| Vercel | hosting the web app and API routes | import the repo, root directory `web`, add the variables from `.env.example` |
| Google Gemini | Saathi assistant and AI feeder brief | `GEMINI_API_KEY` on the server only |
| Firebase Cloud Messaging | Android push notifications | service account JSON in `FIREBASE_SERVICE_ACCOUNT`, `google-services.json` in the Android app |
| Open-Meteo | tomorrow's weather for the peak forecast | no key needed |

## Key numbers and where they come from

| Number | Source |
|---|---|
| 746 kW → 509 kW feeder peak, 31.7% lower | `simulation/feeder.py`, peak of the 9 minute mean 7 to 11 PM (`plots.py`); reproduced exactly by the TypeScript port test |
| 30 to 33% less AC energy per season | `simulation/roomsim.py`, four cities, baseline 22 °C without fan |
| 0 hours above the comfort limit | same room model, with ThandaGrid |
| Transformer 77% → 67%, losses about 30% lower | `simulation/dss_feeder.py` (OpenDSS) |
| 28 °C vs 24 °C, fan on, 44% less energy | field study in 15 homes (Gokarakonda et al., Energies 2023), comfort predicted by the IMAC-R model; our model gives 23 to 26%, shown in the Lab |
| DISCOM help request: 28 °C held 6:30 PM to midnight, fan stays on low; Feeder 1 about 23 kW lower at 6:30 to 7 PM, 25 to 30 kW lower 11 PM to 1 AM, about the same 7 to 11 PM (simulated) | `web/scripts/sim-event-alt.ts`, table in `simulation/README.md` |
