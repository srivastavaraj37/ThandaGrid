# ThandaGrid web app

Next.js 15 (App Router) + TypeScript + Tailwind CSS 4 + Recharts. Phone first; also packaged as an Android app with
Capacitor (`android/`) and installable as a PWA.

| Route | Page |
|---|---|
| `/` | Overview |
| `/home` | Family app from `family-app` (full screen on a phone, phone frame on a laptop) |
| `/family` | The family app's web build (`web/public/family`, rebuilt with `node scripts/build-family.mjs`) |
| `/discom` | DISCOM dashboard, Live: real homes, ask for help, their answers, past requests |
| `/discom/planning` | DISCOM dashboard, Planning: simulated feeders, trial request, forecast, AI brief, savings. Sends nothing |
| `/device` | The real ThandaPuck: live values, history, event log |
| `/lab` | Simulation lab and model validation |
| `/about-data` | Every data source marked real, sample or simulated |

```
npm install
cp .env.example .env.local     # optional keys, see the comments in the file
npm run dev                    # http://localhost:3000
npm test                       # comfort rules vs C++, simulation vs Python, languages, honesty guards
npm run typecheck && npm run lint
node scripts/build-family.mjs  # rebuild the family app (family-app) into public/family
npm run build:app              # static export for the DISCOM Android app, then: cd android && gradlew assembleDebug
```

Code map:

- `lib/tg-logic.ts`: TypeScript port of `firmware/ThandaPuck/tg_logic.h`, checked against a C++ golden trace
- `lib/sim/`: room model, feeder model and fleet (ports of `simulation/*.py`), run in a Web Worker
- `lib/use-device.ts`: live MQTT connection to the real device (never invents values)
- `app/api/`: telemetry intake, Gemini (Saathi, feeder brief), push notifications; secrets stay on the server
- `supabase/schema.sql`: database tables. Browsers cannot read any of them
