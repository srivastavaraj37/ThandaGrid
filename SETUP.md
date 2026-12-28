# ThandaGrid: going live

Everything below is free. It takes about an hour. After each step run `cd web && npm run check`: it tests every key
you have filled in and says exactly what to fix. It never prints a key.

Three local files hold the values. They are git-ignored:

| File | Used by |
|---|---|
| `web/.env.local` | the website (and Vercel, step 5) |
| `family-app/.env.local` | the family app |
| `firmware/ThandaPuck/secrets.h` | the ThandaPuck |

`TELEMETRY_SECRET` (website) and `API_SECRET` (firmware) are already filled with the same random value. Keep them
equal and never share them.

## 1. EMQX Cloud Serverless (live data between the puck and the apps)

1. cloud.emqx.com -> create a Serverless deployment (region close to India, e.g. Singapore).
2. Overview -> Connection information: note the address (`<deployment>.ala.<region>.emqxsl.com`) and download the
   CA certificate (already saved as `firmware/ThandaPuck/emqxsl-ca.crt`, built into `ca_cert.h`).
3. Access Control -> Authentication: the four users

   | Username | Goes in |
   |---|---|
   | `thandapuck-device` | `secrets.h`: `MQTT_USER`, `MQTT_PASSWORD` |
   | `thandagrid-web` | `web/.env.local`: `NEXT_PUBLIC_MQTT_USERNAME`, `NEXT_PUBLIC_MQTT_PASSWORD` |
   | `thandagrid-server` | `web/.env.local` and Vercel: `MQTT_SERVER_USERNAME`, `MQTT_SERVER_PASSWORD` (server only) |
   | `thandagrid-family` | `family-app/.env.local`: `EXPO_PUBLIC_MQTT_USERNAME`, `EXPO_PUBLIC_MQTT_PASSWORD` |

4. Access Control -> Authorization. First choose the mode for topics that no rule matches:
   - Blacklist mode (EMQX default): anything not denied is allowed. The limits below then only hold if you
     also add a final deny publish `#` rule for `thandagrid-family` and `thandagrid-web`.
   - Whitelist mode (recommended, what we use): anything not allowed is denied. Keep the "All Users"
     default rule as Topic `#`, Publish & Subscribe, Deny, and add only the allow rules below.

   Allow rules per username:

   | Username | Subscribe | Publish |
   |---|---|---|
   | `thandagrid-family` | `thandagrid/v1/#` | `thandagrid/v1/+/cmd` only |
   | `thandagrid-web` | `thandagrid/v1/#` | `thandagrid/v1/+/cmd` only |
   | `thandagrid-server` | nothing | `thandagrid/v1/feeder/+/dr` only |
   | `thandapuck-device` | `thandagrid/v1/#` | `thandagrid/v1/#` (telemetry, events, status) |

   `npm run check` measures the real ACL of each account (it logs in and tries each topic) and compares it with
   this table, so it tells you if the mode or a rule is wrong.
5. Addresses:
   - `secrets.h`: `MQTT_HOST` = the deployment address (no scheme), `MQTT_PORT` = `8883` (MQTT over TLS)
   - `web/.env.local`: `NEXT_PUBLIC_MQTT_URL=wss://<deployment>.emqxsl.com:8084/mqtt`
   - `family-app/.env.local`: `EXPO_PUBLIC_MQTT_URL=wss://<deployment>.emqxsl.com:8084/mqtt`

   Use the same deployment address in all three files.

The browser and app passwords end up inside the app bundle. That is why they are separate, limited accounts.
Some school, office and public networks block ports 8084 and 8883 (this happens on our development PC's
network). If `npm run check` says a port is not reachable, run it on a phone hotspot.

The family app's settings live in `family-app/.env.local` (copy `family-app/.env.example`). The old
`ThandaGrid_main/mobile/.env.local` is no longer read by anything.

## 2. Supabase (device history, event log, push tokens)

1. supabase.com -> New project (region Mumbai `ap-south-1`).
2. SQL Editor -> paste all of `web/supabase/schema.sql` -> Run.
3. Project settings -> API -> copy into `web/.env.local`:
   - Project URL -> `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` `public` key -> `NEXT_PUBLIC_SUPABASE_ANON_KEY` (used only by `npm run check`, to prove that browsers are refused)
   - `service_role` key -> `SUPABASE_SERVICE_ROLE_KEY` (server only: never in the app or the firmware)

### DISCOM accounts

1. SQL Editor -> paste all of `web/supabase/discom.sql` -> Run. These tables are separate from the family data and only
   the website's server can reach them.
2. In your own terminal: `cd web`, then `npm run discom:account`. Choose 1 for the admin and type the password (it is not
   shown, and only its hash is stored). Run it again with 2 for the shared master account for reviewers.
3. The admin adds everyone else at `/discom/team`. Each person gets a temporary password and must change it.

| Account | Can do |
|---|---|
| Admin | manage staff, ask homes for help |
| Operator | ask homes for help |
| Viewer | look only |
| Master | see everything and ask homes for help, but not change accounts |

Every sign-in, request and account change is in the activity log with the name and time. The optional Android DISCOM app
(step 8) has no sign-in yet, so it can only show the dashboard.

## 3. Gemini (Saathi and the AI feeder brief)

1. aistudio.google.com/apikey -> Create API key.
2. `web/.env.local`: `GEMINI_API_KEY=<key>`. Leave `GEMINI_MODEL=gemini-3.8-flash`
   (`gemini-2.5-flash` was deprecated on 1 December 2026).

The key stays on the server: the app and website only call `/api/saathi` and `/api/brief`.

## 4. Check everything locally

```
cd web
npm run check          # every line should show a tick
npm run dev            # http://localhost:3000, try /home -> Saathi, /discom, /device
```

## 5. Vercel (the website, the API, and the family app at /home)

1. The repository is on GitHub: https://github.com/srivastavaraj37/ThandaGrid (web, family app, firmware,
   simulation and hardware in one place).
2. vercel.com -> Add New -> Project -> import the repo -> Root Directory: `web` -> Framework: Next.js.
3. Settings -> Environment Variables: add every line of `web/.env.local` (Production and Preview), plus the family
   app's `EXPO_PUBLIC_USE_MOCK=false`, `EXPO_PUBLIC_MQTT_URL`, `EXPO_PUBLIC_MQTT_USERNAME`, `EXPO_PUBLIC_MQTT_PASSWORD`
   (leave `EXPO_PUBLIC_API_BASE` out). `web/vercel.json` rebuilds the family app at /home with these at deploy time,
   so its password is never committed. Keep "Include files outside the root directory" on (Settings -> Build).
   Add the `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` variables as normal (not Sensitive) variables: they are built into
   the pages anyway, and Vercel does not let you edit a Sensitive `NEXT_PUBLIC_*` variable. Set
   `NEXT_PUBLIC_DEVICE_ID=tgpuck-01` and `NEXT_PUBLIC_REPO_URL=https://github.com/srivastavaraj37/ThandaGrid`.
   Server-only keys (`SUPABASE_SERVICE_ROLE_KEY`, `TELEMETRY_SECRET`, `GEMINI_API_KEY`, ...) stay Sensitive.
4. Deploy. Then open `https://thanda-grid.vercel.app/api/health?db=1`: every service should say
   `"configured": true` and every table `true`.
5. Our site is https://thanda-grid.vercel.app; you need the URL below.

## 5b. Orders (the /order page)

An order is saved in Supabase first. Then the server sends it to the team's Telegram. Without steps 2 to 4 orders are
still saved; they are only not sent.

1. Supabase -> SQL Editor -> paste all of `web/supabase/orders.sql` -> Run. Orders show in Table Editor -> `orders`.
   Do the same with `web/supabase/reviews.sql` for the reviews.
2. Telegram -> open the verified `BotFather` chat -> `/newbot` -> give a name and a username ending in `bot`. Copy the token
   -> `TELEGRAM_BOT_TOKEN`.
3. Open the new bot, press Start and send it any message (a bot cannot write to you first). The id of that chat ->
   `TELEGRAM_CHAT_ID`: it is `message.chat.id` in the answer of the bot's `getUpdates` method. For the whole team, add the
   bot to a group and use the group's id (it starts with a minus sign).
4. Put both values in Vercel, the token as a Sensitive variable, and redeploy. An order that was not sent goes out with the next one.

Reviews: each new review comes to the same Telegram chat with a private link. Open the link and press Show or Hide. A
review is on the website only after Show.

Pictures: save a new photo over the same name in `web/public/site` (`puck`, `puck-room`, `puck-wide`, `puck-sensor`,
`puck-switch`, `puck-sensor-close`, `puck-switch-close`, all `.webp`).
The parts of the puck that opens are the `part-` pictures; their sizes are in `web/components/order/puck-opener.tsx`.

## 6. The ThandaPuck

1. `secrets.h`: `WIFI_SSID`, `WIFI_PASSWORD`, the EMQX values from step 1,
   `API_TELEMETRY_URL=https://thanda-grid.vercel.app/api/telemetry`.
   The Wi-Fi must be 2.4 GHz (the ESP32 has no 5 GHz) and must allow outbound TLS on port 8883. Many
   school and office networks block it; a phone hotspot set to 2.4 GHz ("Maximise compatibility" on iPhone,
   "2.4 GHz band" on Android) works. Signs of a blocked port: Wi-Fi connects but the serial monitor keeps showing
   `[mqtt] connect failed`.
2. Arduino IDE 2, board "ESP32 Dev Module" (or ESP32-C3), Tools -> Partition Scheme -> Huge APP.
3. Libraries: PubSubClient, ArduinoJson, DHT sensor library for ESPx. Upload `firmware/ThandaPuck/ThandaPuck.ino`.
4. Serial monitor (115200): `[mqtt] connected`, then one line a minute. `/device` on the website now shows
   LIVE DEVICE.

The family app can also set up Wi-Fi over Bluetooth (QR -> Bluetooth -> Wi-Fi) once the puck is flashed; then
`WIFI_SSID` in `secrets.h` is only the fallback.

## 7. The family app (family-app)

1. `family-app/.env.local`: `EXPO_PUBLIC_USE_MOCK=false` and `EXPO_PUBLIC_API_BASE=https://thanda-grid.vercel.app`.
2. Website copy: Vercel rebuilds it live on every deploy. `node scripts/build-family.mjs` (no flag) makes the safe
   Demo-puck copy that is committed; never commit a `--live` build.
3. Push notifications (DISCOM requests on the phone). Android package: `in.thandagrid.family`
   (`family-app/app.json` -> `android.package`).
   1. Firebase console -> your project -> Add app -> Android -> package `in.thandagrid.family`.
      Download `google-services.json` into `family-app/` (git-ignored; never commit it).
   2. Firebase console -> Project settings -> Service accounts -> Generate new private key. Keep that JSON
      file outside the repo (for example in Downloads). It is the FCM V1 key; never paste it anywhere else.
   3. In `family-app/` (the build profile is `preview`, the APK one):
      ```
      npx eas-cli@latest login
      npx eas-cli@latest init                       # once: links the project, adds extra.eas.projectId to app.json
      npx eas-cli@latest env:set --environment preview --name GOOGLE_SERVICES_JSON --type file --visibility secret --value ./google-services.json
      npx eas-cli@latest credentials
      ```
      In the `credentials` menu choose: Android -> preview -> Google Service Account ->
      Manage your Google Service Account Key for Push Notifications (FCM V1) ->
      Set up a Google Service Account Key for Push Notifications (FCM V1) -> Upload a new service account key
      -> give the path to the private key JSON from step 2 (if it offers a file it found in the project, only say
      yes if it is that key). The same can be done on expo.dev: Project -> Credentials -> Android ->
      `in.thandagrid.family` -> FCM V1 service account key -> Add a service account key.
   4. `app.config.js` uses `GOOGLE_SERVICES_JSON` on EAS and `./google-services.json` locally.
4. Android APK (built in Expo's cloud, because this PC has no Android NDK), in `family-app/`:
   ```
   npx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_USE_MOCK --value false --visibility plaintext
   npx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_MQTT_URL --value wss://<deployment>.emqxsl.com:8084/mqtt --visibility plaintext
   npx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_MQTT_USERNAME --value thandagrid-family --visibility plaintext
   npx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_MQTT_PASSWORD --visibility sensitive   # it asks for the value
   npx eas-cli@latest env:set --environment preview --name EXPO_PUBLIC_API_BASE --value https://thanda-grid.vercel.app --visibility plaintext
   npx eas-cli@latest build -p android --profile preview
   ```
   EAS does not upload `.env.local` or git-ignored files, which is why the values go in with `env:set`.
   (`EXPO_PUBLIC_*` values end up inside the app, which is why the family MQTT account is limited.) The build ends
   with a link to the APK.
5. Phone sign-in (Firebase): Blaze plan, Authentication -> Sign-in method -> Phone enabled, SMS region policy
   India. Add the EAS keystore SHA-1 and SHA-256 to the Android app `in.thandagrid.family` (they must match the
   APK's signing certificate), download `google-services.json` again and upload it:
   `npx eas-cli@latest env:set preview --name GOOGLE_SERVICES_JSON --value ./google-services.json --type file --visibility secret`.
   No Firebase Web app config is needed for phone sign-in. Test number: +91 99999 99999, code 123456.
6. Install on a phone, sign in with the phone number, Settings -> Notifications on. The phone registers for DISCOM
   requests.

## 8. Optional: push for the DISCOM app (Capacitor, FCM)

1. console.firebase.google.com -> new project -> add an Android app with package `in.thandagrid.app`.
2. Download `google-services.json` -> `web/android/app/`.
3. Project settings -> Service accounts -> Generate new private key -> paste the JSON (or its base64) as
   `FIREBASE_SERVICE_ACCOUNT` in Vercel.
4. `web/.env.local`: `NEXT_PUBLIC_PUSH_ENABLED=1` and `NEXT_PUBLIC_API_BASE=https://thanda-grid.vercel.app`,
   then `cd web && npm run build:app && cd android && gradlew assembleDebug`.

## End-to-end test

1. Puck on, `/device` shows LIVE DEVICE with the DHT11 reading.
2. Family app Home shows Live · Puck online and the same reading. Press I feel hot: the puck's serial log
   shows `FEEL_HOT`, and within 5 minutes the AC setting drops 2 °C.
3. Sign in on `/discom`, move the simulated clock into 7 to 11 PM and press Ask for help on Feeder 1: the family app
   shows the request (on screen and as a push), the puck's mode becomes GRID HELP, and the DISCOM banner shows the
   real puck's mode.
4. Ask Saathi "AC 28 pe kyun hai?" in the app and on the website.
