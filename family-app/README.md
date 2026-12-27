# ThandaGrid family app

The family app for the ThandaPuck, an ESP32 that reads room temperature and humidity and controls a split AC.
The puck learns the temperature the family likes and, in the evening peak, runs the AC up to 2 °C above it, never above
26 °C. The family can change it at any time.

Built with Expo SDK 58, Expo Router, TypeScript, Reanimated, react-native-svg, Firebase (Auth and Firestore),
MQTT over WebSockets and react-native-ble-plx. It sits in `family-app/` next to the website (`web/`), firmware,
simulation and hardware.

## Run it

```bash
cd family-app
npm install
npm run start
```

If `.env.local` is missing, the app runs in demo mode (`EXPO_PUBLIC_USE_MOCK` is not `false`). No account, puck,
broker or Firebase project is needed. The first launch shows three welcome slides, a phone and OTP sign-in (any
10 digit number and any 6 digit code), then puck setup: QR scan, Bluetooth, Wi-Fi, remote learning, a beep test
and a room name. A simulated puck sends a reading every 2.5 seconds and accepts commands from Home.

Setup passwords stay in memory only and are never saved. Use "Use a demo code" if there is no camera, and type
`wrong` as the Wi-Fi password to see the error message.

```bash
npm run android   # Android emulator or phone
npm run ios       # macOS only
npm run web
npm run typecheck
npx expo lint
```

Bluetooth, QR scanning and notifications need native code, so use a development build (`npx expo run:android`,
`npx expo run:ios`) or `npx eas-cli@latest build --profile development`. In Expo Go and on the web, setup uses a
timed demo path instead of Bluetooth.

To run on a phone connected by USB on Windows, set `JAVA_HOME` to Android Studio's `jbr` folder and `ANDROID_HOME`
to the Android SDK, add `platform-tools` to the path, then run `npx expo run:android`. Check the phone with
`adb devices` (USB debugging on). After that, `npm start` and the ThandaGrid dev client on the phone are enough.

## Live mode (real puck)

Copy `.env.example` to `.env.local` and set:

- `EXPO_PUBLIC_USE_MOCK=false` (Mock mode can also be switched in Settings, Developer, Mock mode)
- `EXPO_PUBLIC_MQTT_URL`: MQTT over WebSockets, for EMQX Cloud Serverless `wss://<deployment>.emqxsl.com:8084/mqtt`
- `EXPO_PUBLIC_MQTT_USERNAME` and `EXPO_PUBLIC_MQTT_PASSWORD`: the `thandagrid-family` account
- `EXPO_PUBLIC_API_BASE=https://thanda-grid.vercel.app` for Saathi and push registration
- optional: the Firebase web config (`EXPO_PUBLIC_FIREBASE_*`). Without it, sign-in stays on the phone.

The app uses the same MQTT contract as the firmware (`firmware/ThandaPuck`) and the website (`web/lib/contract.ts`).
It is defined in `src/lib/thandaContract.ts`:

```
thandagrid/v1/{id}/telemetry   puck -> app   {"ts":1764590000,"roomC":28,"roomRH":62,"acOn":true,"setC":28,"fan":1,
                                              "mode":"PEAK","slot":17,"fw":"0.3.0","sensor":"DHT11","demo":false}
thandagrid/v1/{id}/status      retained "online", last will "offline"
thandagrid/v1/{id}/cmd         app -> puck   {"type":"FEEL_HOT"} | {"type":"AC","on":true} | {"type":"SET","setC":26}
                                             | {"type":"EVENT_REPLY","accept":false}
thandagrid/v1/feeder/f1/dr     DISCOM help request (retained), shown as the grid request sheet
```

Device IDs in the QR code are upper case and topics are lower case (`TGPUCK-01` becomes `tgpuck-01`). The comfort
rules run on the puck. The app never sets the fan, and a temperature the family picks is held for 2 hours, like
their own remote. The puck sends the AC a command at most every 5 minutes, so the app shows the family's choice
until the AC has it.

Without a broker connection, Home shows "Puck offline" with the last values and "Updated X min ago", and no
commands are sent. Before the first real reading it shows no sample values.

Firmware: use `../firmware/ThandaPuck` (comfort rules, TLS, Bluetooth setup that works with this app). To make a
QR code for a puck, open Settings, Developer, Puck QR code, then run "Set up a puck".

Sign-in: phone number and SMS code with the native Firebase SDK (`@react-native-firebase/auth`,
`src/services/phoneAuth.native.ts`). On Android the code fills in by itself when Google Play services can read it
(no SMS permission); the code box and a 60 second resend timer are the fallback. Firebase test number for judges:
+91 99999 99999, code 123456 (no SMS is sent). "Try the demo puck" opens the app with a simulated puck and no
account. The website copy at `/home` cannot use native phone sign-in, so it offers the demo puck. Settings and
history stay on the phone (AsyncStorage).

## Folders

```
src/
  app/                 Expo Router screens and layouts
    (tabs)/            Home, Savings, Settings with a floating tab bar
    setup/             QR, Bluetooth, Wi-Fi, remote, test and room name
  components/
    home/              thermostat controls
    navigation/        floating tab bar
    onboarding/        slide shapes
    setup/             shared setup frame, QR preview, waiting pulse
    layout/            screen scaffolds
    ui/                text, fields, buttons, press feedback
  data/                demo data
  lib/                 types, formatting, motion, haptics, comfort rules (copy of web/lib/tg-logic.ts)
  services/            puck connections, Bluetooth setup, Firebase, storage
  state/               AppProvider and SetupProvider
  theme/               colours, spacing, radius and type
```

## Design

- Colours: cream `#F4F0E2`, light blue `#A6C8E2`, blue `#619DC6`, peach `#F4BAA3`, ink `#1F3547`, and their tints.
- One font: DM Sans (300 for the big number, 400 body, 500 buttons).
- Home: the background moves from blue at 26 °C to peach at 30 °C over 900 ms. Buttons are pills, sections have
  28 px corners, chips 12 px.
- Motion: springs on presses and toggles. With reduced motion on, changes are instant.
- Accessibility: touch targets of 44 px or more, screen reader labels and roles, scalable text with a capped
  display number.
- Offline: the last reading is cached in AsyncStorage.

## Features added with the website (December 2026)

- Tamil next to Hindi and English, picked on the first screen and in Settings.
- Saathi: Tamil, read aloud (expo-speech), voice input in the browser, answers based on the puck's comfort rules
  and the model savings. It uses the same origin when served by the website.
- Home: the status follows the puck's rules (peak save until the home's return time, grid help, comfort guard).
  A "Demo puck" label shows when no puck is connected. The fan shows what the puck chose.
- Savings: estimates from the tested room model, marked Simulated.
- Today's plan shows the rules the puck runs (same for every home) and this home's return time.
- Developer and demo tools in Settings are hidden. Tap the version line 7 times to show them.
- `npx eas-cli@latest build -p android --profile preview` builds an APK in the cloud (`eas.json`). Push setup is in
  `../SETUP.md` step 7.

Note: Expo SDK 58 uses Reanimated 4, with the Worklets plugin included in `babel-preset-expo`.
