# ThandaGrid

A calm home thermostat for the ThandaPuck — an ESP32 that reads room temperature
and humidity and controls a split AC. In the evening peak it runs at 28 °C with
the fan on; the family can override at any time.

Built with Expo SDK 58, Expo Router, TypeScript, Reanimated, react-native-svg,
Firebase (Auth + Firestore), MQTT over WebSockets and react-native-ble-plx.

> This app lives in `family-app/` of the ThandaGrid repository, next to the website (`web/`), firmware,
> simulation and hardware.

## Run it

```bash
cd family-app
npm install
npm run start
```

Mock mode is on by default. No account, puck, broker or Firebase project is
needed. The first launch walks through three Welcome slides, phone/OTP sign-in
(any 10-digit number and any 6-digit code), then puck setup: QR scan, Bluetooth,
Wi-Fi, remote learning, a beep test and a room name. A simulated puck publishes
telemetry every 2.5 seconds and accepts commands from the Home screen.

Setup passwords are held in memory only; they are never written to storage.
Use the **Use a demo code** button if the camera is unavailable, and enter
`wrong` as the Wi-Fi password to exercise the error message.

```bash
npm run android   # Android emulator / device
npm run ios       # macOS only
npm run web
npm run typecheck
```

Bluetooth, camera QR scanning, notifications and their config plugins need
native code, so use a development build (`npx expo run:android` /
`npx expo run:ios`) or `npx eas-cli@latest build --profile development` for
anything beyond Expo Go. In Expo Go / web, setup falls back to a timed demo
path instead of native BLE.

### On this Windows machine (phone connected by USB)

```powershell
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = 'C:\Users\gunut\AppData\Local\Android\Sdk'
$env:Path += ';C:\Program Files\Android\Android Studio\jbr\bin;C:\Users\gunut\AppData\Local\Android\Sdk\platform-tools'
npx expo run:android
```

This generates `family-app/android`, builds a development build, installs it on the
connected phone and starts Metro. On later runs, `npm start` + opening the
ThandaGrid dev client on the phone is enough. Check the connection with
`adb devices` (USB debugging must be enabled on the phone).

## Connect real hardware (ESP32 + DHT11, MQTT & Firebase)

Copy `.env.example` to `.env.local` and set:

- `EXPO_PUBLIC_USE_MOCK=false` (you can also switch between Mock and Live mode at runtime in **Settings → Developer → Mock mode**)
- Firebase web config values from **Project settings → Your apps → Web app** (`EXPO_PUBLIC_FIREBASE_*`)
- `EXPO_PUBLIC_MQTT_URL` — a broker that speaks MQTT over WebSockets (EMQX Cloud Serverless: `wss://<deployment>.emqxsl.com:8084/mqtt`)
- `EXPO_PUBLIC_MQTT_USERNAME` and `EXPO_PUBLIC_MQTT_PASSWORD` — optional broker credentials

The app speaks the same MQTT contract as the ThandaPuck firmware (`firmware/ThandaPuck`) and the ThandaGrid
website (`web/lib/contract.ts`), defined in `src/lib/thandaContract.ts`:

```
thandagrid/v1/{id}/telemetry   puck -> app   {"ts":1764590000,"roomC":28,"roomRH":62,"acOn":true,"setC":28,"fan":1,
                                              "mode":"PEAK","slot":17,"fw":"0.3.0","sensor":"DHT11","demo":false}
thandagrid/v1/{id}/status      retained "online", last will "offline"
thandagrid/v1/{id}/cmd         app -> puck   {"type":"FEEL_HOT"} | {"type":"AC","on":true} | {"type":"SET","setC":26}
                                             | {"type":"EVENT_REPLY","accept":false}
thandagrid/v1/feeder/f1/dr     DISCOM help request (retained), shown as the grid request sheet
```

Device IDs from the QR code are upper case; topics use lower case (`TGPUCK-01` -> `tgpuck-01`). The comfort rules
run on the puck: the app never sets the fan, and a temperature the family picks is held for 2 hours, like their own
remote. The puck never sends the AC a command more often than every 5 minutes, so the app shows the family's choice
until the AC has it.

When disconnected from the broker, the Home screen shows **Puck offline** with the
last known values and **Updated X min ago**, and commands are not sent while offline.

### ESP32 + DHT11 firmware

Use the firmware in `../firmware/ThandaPuck` (comfort rules, TLS, Bluetooth setup compatible with this app).
The first prototype sketch (old contract, no comfort rules) stayed in the original app repository and is not part
of this repo. The steps below described that old sketch:

1. Install libraries: **DHT sensor library** (Adafruit), **Adafruit Unified Sensor**, **ArduinoJson**, and **PubSubClient**.
2. Wire the DHT11 to **GPIO 4** (`3.3V`, `GND`, `DATA -> GPIO 4`).
3. Set `DEVICE_ID` (default `PUCK-LIVING`) and `MQTT_HOST` / `MQTT_PORT` / credentials at the top of `ThandaPuck.ino`.
4. Open **Settings → Developer → Puck QR code** in the app to generate a scannable QR code for your `DEVICE_ID`, then run **Set up a puck** to scan the QR, pair over BLE, and send your 2.4 GHz Wi-Fi credentials to the ESP32.
5. During the **"Point remote"** step, press the ESP32 **BOOT** button (`GPIO 0`) to confirm.

### Firebase Auth & Firestore

- **Auth:** Email & password sign-in/sign-up works natively on Android, iOS, and Web.
- **Firestore:** `users/{uid}` (settings & daily plan), `users/{uid}/devices/{deviceId}`, `users/{uid}/dailyStats`, and `users/{uid}/gridEvents`. In mock mode, deterministic sample data in `src/data/mock.ts` and `AsyncStorage` are used instead.

## Structure

```
src/
  app/                 Expo Router routes (screens + layouts)
    (tabs)/            Home, Savings, Settings with a floating tab bar
    setup/             QR, Bluetooth, Wi-Fi, remote, test and room naming
  components/
    home/              thermostat controls
    navigation/        floating tab bar
    onboarding/        decorative slide shapes
    setup/             shared setup frame, QR preview, waiting pulse
    layout/            screen scaffolds
    ui/                text, fields, buttons, press feedback
  data/                deterministic mock data
  lib/                 typed models, formatting, motion, haptics
  services/            puck transports, BLE setup, Firebase, storage
  state/               AppProvider + in-memory SetupProvider
  theme/               colour, spacing, radius and type tokens
```

## Design notes

- **Palette:** cream `#F4F0E2`, light blue `#A6C8E2`, blue `#619DC6`,
  peach `#F4BAA3`, ink `#1F3547` and tints of those only.
- **One family:** DM Sans (300 for the display numeral, 400 body, 500 buttons).
- **Home:** the full-bleed background interpolates from blue at 26 °C to peach
  at 30 °C over 900 ms. One accent per screen. Buttons are pills, sections are
  28px, chips are 12px.
- **Motion:** springs respond to presses and toggles; reduced-motion settings
  turn every animation into an instant state change.
- **Accessibility:** 44px+ touch targets, screen reader labels and roles,
  dynamic text with a capped display numeral.
- **Offline:** the last telemetry reading is cached in AsyncStorage and the
  Home screen shows "Updated 2 min ago" when the puck is unreachable.

## Merged with the ThandaGrid website (December 2026)

- Tamil added next to Hindi and English, with the language picked on the first screen and in Settings.
- Saathi: Tamil, read-aloud (expo-speech), voice input in the browser, answers grounded in the puck's comfort
  rule and the model savings; works same-origin when served by the website.
- Home: the status follows the puck's comfort rule (peak save until 11:17 PM, grid help, comfort guard); a clear
  **Demo puck** label and note when no puck is connected; the fan shows what the puck chose.
- Savings: estimates from the tested room model, marked **Simulated**, instead of sample numbers.
- Today's plan shows the rules the puck actually runs (same for every home) and this home's return time.
- Developer and demo tools in Settings are hidden; tap the version line 7 times to show them.
- `npx eas-cli@latest build -p android --profile preview` builds an installable APK in the cloud (`eas.json`).

## Scope of the first pass

Done: theme, navigation, mock transport and data, Home, and the full first-time
flow (Welcome, Sign in and puck setup). Today's plan, Savings, Grid help and
Rooms are still calm placeholders ready to be built one at a time.

Note: Expo SDK 58 pins Reanimated 4 rather than 3 — it is the same animation
library line with the Worklets plugin integrated by `babel-preset-expo`.
