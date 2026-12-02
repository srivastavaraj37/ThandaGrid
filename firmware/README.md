# ThandaPuck firmware

```
ThandaPuck/
  tg_logic.h          comfort rules: the single source of truth (pre cool, peak save, DISCOM help,
                      comfort guard, family override, spread step down). Pure C++, no Arduino calls.
  ThandaPuck.ino      production sketch: sensor, IR send/receive, Wi-Fi, MQTT over TLS, HTTP telemetry, demo mode
  tg_config.h         board pins, sensor, IR, OLED and DEMO_MODE switches (one place)
  secrets.example.h   copy to secrets.h (git-ignored) and fill in Wi-Fi, MQTT and API values
  ca_cert.h           MQTT_ROOT_CA: DigiCert Global Root G2 for EMQX Cloud (8883); HTTPS_ROOT_CA: ISRG Root X1 for Vercel
  emqxsl-ca.crt       the EMQX CA certificate as downloaded (same as MQTT_ROOT_CA)
test_logic.cpp        23 unit tests for tg_logic.h
tools/dump_trace.cpp  golden trace used to check the TypeScript port in web/lib/tg-logic.ts
wokwi/                the original Wokwi demo (sketch.ino, diagram.json, libraries.txt)
platformio.ini        optional PlatformIO build (envs: devkit, c3)
```

## Run the logic tests (laptop, 1 minute)

```
g++ -std=c++17 test_logic.cpp -o t && ./t        # 23 of 23 tests passed
```

## Flash the puck (3 steps)

1. Arduino IDE 2 with the esp32 by Espressif core (compiled with 2.0.17). Install the libraries: PubSubClient, ArduinoJson,
   DHT sensor library for ESPx (plus IRremoteESP8266, Adafruit SHT31, Adafruit SSD1306 if you turn those on).
2. Open `ThandaPuck/ThandaPuck.ino`. Copy `secrets.example.h` to `secrets.h` and fill it in. In `tg_config.h` pick
   the board (`BOARD_ESP32_DEVKIT` or `BOARD_ESP32_C3`), the sensor (`SENSOR_DHT11` now) and the switches.
3. Wiring for the breadboard test (ESP32 DevKit): DHT11 DATA to GPIO 4, VCC to 3V3, GND to GND. Nothing else is
   needed: without the IR parts or the display the puck logs what it would do and keeps running.
4. Upload and open the serial monitor at 115200. You should see `[sensor] DHT11 on GPIO 4`, `[mqtt] connected` and
   a line every minute.

Bluetooth setup is on after power-up and while the app is connected; 1 minute after Wi-Fi works with no app
connected it switches off, because Bluetooth and TLS do not fit in the ESP32's memory together (with Bluetooth on,
every TLS handshake fails). MQTT and HTTPS start right after. It also switches off 20 seconds after the app's last setup step (the beep test),
and when a connected phone has sent nothing for 3 minutes. The app reads the puck's id from its Bluetooth name
(`ThandaPuck-tgpuck-01`), so no QR code is needed. Hold BOOT for 3 seconds to restart with Bluetooth setup on. Do not pair the puck
in the phone's Bluetooth settings; the family app connects to it itself.

Or with PlatformIO: `pio run -e devkit -t upload`.

## Switches in tg_config.h

| Switch | Effect |
|---|---|
| `SENSOR_DHT11` / `SENSOR_SHT31` | DHT11 reports whole degrees; telemetry says `"sensor":"DHT11"` so the app knows the resolution |
| `USE_IR` | off: the puck logs the AC command it would send and blinks the status LED, so it runs before the IR parts are wired |
| `AC_PROTOCOL` | the family's AC brand for IRremoteESP8266 `IRac` (Voltas by default) |
| `USE_BLE_SETUP` | the family app sets the puck up over Bluetooth: a list of the Wi-Fi networks the puck can see (2.4 GHz), Wi-Fi details (kept on the puck, only if they work), remote learning (the IR receiver detects the AC brand; BOOT button if no receiver is fitted), beep test. Use the "Huge APP" partition scheme |
| `USE_OLED` | SSD1306: time, mode, room temperature, AC setting |
| `DEMO_MODE` | one simulated minute every 3 s from 5:20 PM, settable from the cloud with `DEMO_TIME`; telemetry carries `"demo":true` and the apps show "Demo time" |

## What the puck sends and listens to

Topics and payloads are the shared contract in `web/lib/contract.ts`:

- `thandagrid/v1/tgpuck-01/telemetry` every 60 s (5 s in demo mode), plus one HTTP POST a minute to `/api/telemetry`
  with the `x-tg-secret` header (stored in Supabase).
- `thandagrid/v1/tgpuck-01/event`: BOOT, IR_SENT, USER_OVERRIDE, COMFORT_GUARD, EVENT_START, EVENT_END, FEEL_HOT, EVENT_REPLY.
- `thandagrid/v1/tgpuck-01/status`: retained `online`, last will `offline`.
- Listens on `thandagrid/v1/tgpuck-01/cmd`: `FEEL_HOT` (setting 2 °C lower, held 2 hours like the family's own remote),
  `AC` on/off, `SET` (a temperature chosen in the app, held 2 hours like the family's own remote), `DEMO_TIME`,
  `EVENT_REPLY` (the family said "Not today", so the puck ignores that DISCOM request).
- Listens on `thandagrid/v1/feeder/f1/dr` (retained) for DISCOM help requests.

If the sensor fails, the puck does not invent a reading: it skips telemetry and logs the error, and the comfort rules
pause after 5 minutes without a valid reading.

## Wokwi demo (5 minutes)

1. wokwi.com, New Project, ESP32. Paste `wokwi/sketch.ino`.
2. Add a file named `tg_logic.h` and paste `ThandaPuck/tg_logic.h`. Replace `diagram.json` with `wokwi/diagram.json`,
   add the libraries from `wokwi/libraries.txt`.
3. Press Play: 1 second = 1 minute from 5:20 PM. 5:30 PM pre cool to 25 C, 7 PM peak save at 28 C with fan.
   Red button = DISCOM asks for help (28 C held from 6:30 PM to midnight, fan low). Push the DHT22 to 30 C: after 10 minutes comfort guard.
   Blue button = family presses 22 C: respected for 2 hours.
