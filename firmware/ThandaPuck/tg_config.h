// ThandaPuck build configuration. Everything you may need to change for a board or a demo is in this file.
// Secrets (Wi-Fi, MQTT, API) go in secrets.h, copied from secrets.example.h (secrets.h is git-ignored).
#pragma once

// ---------------- Board ----------------
// Pick one. ESP32-C3 (the ThandaPuck PCB) or a classic ESP32 DevKit (breadboard prototype).
// #define BOARD_ESP32_C3
#define BOARD_ESP32_DEVKIT

// Every part is optional at run time: a missing sensor, IR LED, receiver or display is logged and skipped,
// and Wi-Fi, MQTT, Bluetooth setup and telemetry keep working without it.
#if defined(BOARD_ESP32_C3)
  #define PIN_DHT         4     // DHT11 data pin (the SHT31 uses I2C below instead)
  #define PIN_I2C_SCL     5     // SHT31 / OLED clock
  #define PIN_I2C_SDA     4
  #define PIN_IR_LED      3     // gate of the MOSFET driving 3 IR LEDs
  #define PIN_IR_RECV     2     // TSOP38238 output
  #define PIN_STATUS_LED  8     // onboard LED (active low on most C3 boards)
  #define PIN_FAN_OUT     10    // ceiling fan request (LED or relay driver); -1 to disable
  #define STATUS_LED_ON   LOW
#else
  // ESP32 DevKit wiring: DHT11 VCC to 3V3, GND to GND, DATA to GPIO 33 (10k pull-up to 3V3 if the
  // sensor is a bare 4-pin part; the 3-pin modules already have it).
  #define PIN_DHT         33    // DHT11 data
  #define PIN_I2C_SCL     22    // SHT31 / OLED clock
  #define PIN_I2C_SDA     21
  #define PIN_IR_LED      26    // IR LEDs (through their transistor/MOSFET driver)
  #define PIN_IR_RECV     13    // TSOP receiver output
  #define PIN_STATUS_LED  2
  #define PIN_FAN_OUT     25
  #define STATUS_LED_ON   HIGH
#endif

// ---------------- Sensor ----------------
// DHT11 now (1 C and 1% steps, reported as "sensor":"DHT11"); SHT31 on the final PCB.
#define SENSOR_DHT11
// #define SENSOR_SHT31

// ---------------- Infrared ----------------
// The finished puck has the IR LEDs on GPIO 26 and the TSOP receiver on GPIO 13. Comment out USE_IR only
// on a board without them: the puck then logs the command it would send and blinks the status LED instead.
#define USE_IR
#define AC_PROTOCOL     decode_type_t::VOLTAS   // the family's AC brand, chosen during setup
#define AC_MODEL        -1                      // IRremoteESP8266 model number, -1 = default

// ---------------- Bluetooth setup ----------------
// The family app (family-app) sets the puck up over Bluetooth: scan the QR, send Wi-Fi details,
// learn the AC remote, beep test. Wi-Fi details from setup are kept on the puck and win over secrets.h.
#define USE_BLE_SETUP
// The small Bluetooth library (NimBLE-Arduino 2.6.1, Library Manager) instead of the one in the core: needed for updates without a cable.
#define USE_NIMBLE

// ---------------- Display ----------------
// #define USE_OLED                               // SSD1306 128x64 on I2C: room temperature, setting, mode

// ---------------- Demo ----------------
// DEMO_MODE: one simulated minute every DEMO_SECONDS_PER_MIN real seconds, starting at DEMO_START_MINUTE.
// The clock can be set from the cloud with {"type":"DEMO_TIME","minuteOfDay":1140}. Telemetry says "demo":true
// so the apps show a "Demo time" label. Sensor readings stay real.
// #define DEMO_MODE
#define DEMO_SECONDS_PER_MIN 3
#define DEMO_START_MINUTE    (17 * 60 + 20)

// ---------------- Identity and timing ----------------
#ifndef DEVICE_ID                               // the spare test board is built with its own
#define DEVICE_ID        "tgpuck-01"
#endif
#define DEVICE_NUM       1                       // used for the 11 PM spread slot
#define FEEDER_ID        "f1"
#define FW_VERSION "1.9.0"
#define TELEMETRY_MS     2000UL                  // MQTT telemetry every 2 s, so the apps follow the room live
#define SAMPLE_MS        2000UL                  // DHT11 read every 2 s (it needs at least 1 s between reads)
#define DEMO_TELEMETRY_MS 2000UL
#define HTTP_POST_MS     60000UL                 // one row per minute to /api/telemetry
#define FEEL_HOT_DROP_C  2                       // "I feel hot" lowers the current setting by this much (held 2 h)
#define TZ_INFO          "IST-5:30"              // India time for the real clock (NTP)
