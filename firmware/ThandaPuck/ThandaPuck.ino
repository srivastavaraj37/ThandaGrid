// ThandaPuck firmware 0.3.0 (ESP32 / ESP32-C3), Arduino core 3.x.
// The comfort rules live only in tg_logic.h (tested on a laptop with ../test_logic.cpp). This file connects them to
// the sensor, the IR LED / receiver, Wi-Fi, MQTT (HiveMQ Cloud, TLS) and the ThandaGrid web API.
//
// Libraries: PubSubClient, ArduinoJson (7.x), DHT sensor library for ESPx, Adafruit SHT31 (if SENSOR_SHT31),
// IRremoteESP8266 (if USE_IR), Adafruit SSD1306 + Adafruit GFX (if USE_OLED).
//
// Honesty rule: sensor readings are sent exactly as read. If the sensor fails, nothing is invented: telemetry is
// skipped and the error is logged.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>

#include "tg_config.h"
#if __has_include("secrets.h")
  #include "secrets.h"
#else
  #error "Copy secrets.example.h to secrets.h and fill in your Wi-Fi, MQTT and API values."
#endif
#include "ca_cert.h"
#include "tg_logic.h"

#if defined(SENSOR_SHT31)
  #include <Wire.h>
  #include <Adafruit_SHT31.h>
  Adafruit_SHT31 sht;
  static const char* SENSOR_NAME = "SHT31";
#else
  #include <DHTesp.h>
  DHTesp dht;
  static const char* SENSOR_NAME = "DHT11";
#endif

#ifdef USE_IR
  #include <IRremoteESP8266.h>
  #include <IRac.h>
  #include <IRrecv.h>
  #include <IRutils.h>
  IRac irac(PIN_IR_LED);
  IRrecv irrecv(PIN_IR_RECV, 1024, 50, true);
  decode_results irResults;
#endif

#ifdef USE_OLED
  #include <Wire.h>
  #include <Adafruit_GFX.h>
  #include <Adafruit_SSD1306.h>
  Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#endif

// ---------- topics (same contract as web/lib/contract.ts) ----------
static const String T_BASE = String("thandagrid/v1/") + DEVICE_ID;
static const String T_TELEMETRY = T_BASE + "/telemetry";
static const String T_EVENT = T_BASE + "/event";
static const String T_CMD = T_BASE + "/cmd";
static const String T_STATUS = T_BASE + "/status";
static const String T_DR = String("thandagrid/v1/feeder/") + FEEDER_ID + "/dr";

WiFiClientSecure mqttNet;
PubSubClient mqtt(mqttNet);
tg::Controller ctrl(DEVICE_NUM);

// ---------- state ----------
struct Dr { bool active = false; uint32_t start = 0, end = 0; } dr;
uint32_t optedOutStart = 0;        // DR request the family declined ("Not today")
bool acWanted = true;              // follows the family's remote, the app and the AC command
int8_t pendingUserSet = -1;        // set by the family's remote or "I feel hot", consumed by the next step
float lastC = NAN; int lastRH = -1; uint32_t lastReadMs = 0;
tg::Outputs out{false, 27, 0, false, tg::OFF};
tg::Mode prevMode = tg::OFF;
bool prevEvent = false;
uint16_t demoMinute = DEMO_START_MINUTE;
bool firstStep = true;
uint32_t lastStepMs = 0, lastTelemetryMs = 0, lastPostMs = 0, lastMqttTry = 0, irSentAtMs = 0, ledUntil = 0;
bool bootSent = false;
bool irSentSinceTelemetry = false;

// ---------- helpers ----------
const char* contractMode(tg::Mode m) {
  switch (m) {
    case tg::OFF: return "OFF";
    case tg::NORMAL: return "NORMAL";
    case tg::PRE_COOL: return "PRE_COOL";
    case tg::PEAK: return "PEAK";
    case tg::EVENT: return "EVENT";
    case tg::COMFORT_GUARD: return "COMFORT_GUARD";
    case tg::USER_HOLD: return "USER_HOLD";
  }
  return "OFF";
}

bool timeKnown() { return time(nullptr) > 1700000000; }
uint32_t nowEpoch() { return timeKnown() ? (uint32_t)time(nullptr) : 0; }

// Minute of day the comfort rules use: the demo clock in DEMO_MODE, otherwise India time from NTP.
int currentMinute() {
#ifdef DEMO_MODE
  return demoMinute;
#else
  if (!timeKnown()) return -1;
  struct tm t; time_t n = time(nullptr); localtime_r(&n, &t);
  return t.tm_hour * 60 + t.tm_min;
#endif
}

void blink(uint32_t ms) { ledUntil = millis() + ms; }

void postJson(const String& body) {
  if (WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure net;
  net.setCACert(ROOT_CA);
  HTTPClient http;
  http.setTimeout(6000);
  if (!http.begin(net, API_TELEMETRY_URL)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-tg-secret", API_SECRET);
  int code = http.POST(body);
  if (code != 200) Serial.printf("[http] POST %d\n", code);
  http.end();
}

void sendEvent(const char* type, const String& detail) {
  JsonDocument d;
  d["ts"] = nowEpoch();
  d["type"] = type;
  d["detail"] = detail;
  String s; serializeJson(d, s);
  if (mqtt.connected()) mqtt.publish(T_EVENT.c_str(), s.c_str());
  d["deviceId"] = DEVICE_ID;
  d["kind"] = "event";
  String p; serializeJson(d, p);
  postJson(p);
  Serial.printf("[event] %s %s\n", type, detail.c_str());
}

// ---------- sensor ----------
bool readSensor(float& c, int& rh) {
#if defined(SENSOR_SHT31)
  float t = sht.readTemperature(), h = sht.readHumidity();
  if (isnan(t) || isnan(h)) return false;
  c = t; rh = (int)lroundf(h);
  return true;
#else
  TempAndHumidity th = dht.getTempAndHumidity();
  if (dht.getStatus() != DHTesp::ERROR_NONE || isnan(th.temperature) || isnan(th.humidity)) return false;
  c = th.temperature; rh = (int)lroundf(th.humidity);   // DHT11: whole degrees and percent
  return true;
#endif
}

// ---------- infrared ----------
void sendToAc(const tg::Outputs& o) {
  irSentAtMs = millis();
  irSentSinceTelemetry = true;
#ifdef USE_IR
  stdAc::state_t s{};
  s.protocol = AC_PROTOCOL;
  s.model = AC_MODEL;
  s.power = o.acOn;
  s.mode = stdAc::opmode_t::kCool;
  s.degrees = o.setC;
  s.celsius = true;
  s.fanspeed = stdAc::fanspeed_t::kAuto;   // the AC's own fan; the ceiling fan is a separate output
  s.swingv = stdAc::swingv_t::kAuto;
  s.swingh = stdAc::swingh_t::kOff;
  s.sleep = -1;
  s.clock = -1;
  irac.sendAc(s, nullptr);
#else
  Serial.printf("[ir] would send: %s %dC (IR parts not connected, USE_IR off)\n", o.acOn ? "ON" : "OFF", o.setC);
#endif
  blink(300);
  sendEvent("IR_SENT", String(o.acOn ? "AC on, " : "AC off") + (o.acOn ? String(o.setC) + " C" : ""));
}

// The family's own remote: the TSOP hears it, IRremoteESP8266 decodes the AC state.
void listenToRemote() {
#ifdef USE_IR
  if (!irrecv.decode(&irResults)) return;
  bool ownEcho = millis() - irSentAtMs < 1500;   // ignore our own transmission
  stdAc::state_t st{};
  if (!ownEcho && IRAcUtils::decodeToState(&irResults, &st, nullptr)) {
    if (!st.power) {
      acWanted = false;
      sendEvent("USER_OVERRIDE", "family switched the AC off");
    } else {
      acWanted = true;
      if (st.degrees >= 16 && st.degrees <= 30) pendingUserSet = (int8_t)st.degrees;
      sendEvent("USER_OVERRIDE", String("family remote: ") + (int)st.degrees + " C");
    }
  }
  irrecv.resume();
#endif
}

// ---------- MQTT ----------
void onMessage(char* topic, byte* payload, unsigned int len) {
  String t(topic);
  if (t == T_DR) {
    if (len == 0) { dr = Dr(); return; }
    JsonDocument d;
    if (deserializeJson(d, payload, len)) return;
    dr.active = d["active"] | false;
    dr.start = d["start"] | 0;
    dr.end = d["end"] | 0;
    Serial.printf("[dr] active=%d start=%u end=%u\n", dr.active, dr.start, dr.end);
    return;
  }
  if (t != T_CMD) return;
  JsonDocument d;
  if (deserializeJson(d, payload, len)) return;
  const char* type = d["type"] | "";
  if (!strcmp(type, "FEEL_HOT")) {
    acWanted = true;
    int base = out.acOn ? out.setC : 27;
    pendingUserSet = (int8_t)max(16, base - FEEL_HOT_DROP_C);
    sendEvent("FEEL_HOT", String("family pressed I feel hot: ") + (int)pendingUserSet + " C for 2 hours");
  } else if (!strcmp(type, "AC")) {
    acWanted = d["on"] | acWanted;
  } else if (!strcmp(type, "DEMO_TIME")) {
#ifdef DEMO_MODE
    demoMinute = (uint16_t)((int)(d["minuteOfDay"] | demoMinute) % 1440);
    Serial.printf("[demo] clock set to %02u:%02u\n", demoMinute / 60, demoMinute % 60);
#endif
  } else if (!strcmp(type, "EVENT_REPLY")) {
    bool accept = d["accept"] | true;
    optedOutStart = accept ? 0 : dr.start;
    sendEvent("EVENT_REPLY", accept ? "family accepted the DISCOM request" : "family said not today");
  }
}

void ensureMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED || millis() - lastMqttTry < 5000) return;
  lastMqttTry = millis();
  String id = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  if (mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASSWORD, T_STATUS.c_str(), 1, true, "offline")) {
    mqtt.publish(T_STATUS.c_str(), "online", true);
    mqtt.subscribe(T_CMD.c_str(), 1);
    mqtt.subscribe(T_DR.c_str(), 1);
    Serial.println("[mqtt] connected");
    if (!bootSent) { bootSent = true; sendEvent("BOOT", String("firmware ") + FW_VERSION + ", " + SENSOR_NAME); }
  } else {
    Serial.printf("[mqtt] connect failed, state %d\n", mqtt.state());
  }
}

// ---------- telemetry ----------
void sendTelemetry() {
  if (isnan(lastC) || millis() - lastReadMs > 120000UL) {
    Serial.println("[telemetry] skipped: no fresh sensor reading");
    return;
  }
  JsonDocument d;
  d["ts"] = nowEpoch();
  d["roomC"] = lastC;
  d["roomRH"] = lastRH;
  d["acOn"] = out.acOn;
  d["setC"] = out.setC;
  d["fan"] = out.fanSpeed;
  d["mode"] = contractMode(out.mode);
  d["irSent"] = irSentSinceTelemetry;
  d["slot"] = ctrl.spreadSlot();
  d["fw"] = FW_VERSION;
  d["sensor"] = SENSOR_NAME;
#ifdef DEMO_MODE
  d["demo"] = true;
#else
  d["demo"] = false;
#endif
  d["minute"] = currentMinute();
  irSentSinceTelemetry = false;
  String s; serializeJson(d, s);
  if (mqtt.connected()) mqtt.publish(T_TELEMETRY.c_str(), s.c_str());
  if (millis() - lastPostMs >= HTTP_POST_MS || lastPostMs == 0) {
    lastPostMs = millis();
    d["deviceId"] = DEVICE_ID;
    String p; serializeJson(d, p);
    postJson(p);
  }
}

#ifdef USE_OLED
void draw() {
  char b[28];
  int m = currentMinute();
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
#ifdef DEMO_MODE
  const char* tag = "D ";   // demo clock
#else
  const char* tag = "  ";
#endif
  if (m >= 0) snprintf(b, sizeof b, "ThandaPuck %s%02d:%02d", tag, m / 60, m % 60);
  else snprintf(b, sizeof b, "ThandaPuck  --:--");
  oled.print(b);
  oled.setCursor(0, 12);
  oled.setTextSize(2);
  oled.print(tg::modeName(out.mode));
  oled.setTextSize(1);
  oled.setCursor(0, 36);
  if (!isnan(lastC)) snprintf(b, sizeof b, "Room %dC  RH %d%%", (int)lroundf(lastC), lastRH);
  else snprintf(b, sizeof b, "Sensor error");
  oled.print(b);
  oled.setCursor(0, 48);
  if (out.acOn) snprintf(b, sizeof b, "AC %dC  fan %d", out.setC, out.fanSpeed);
  else snprintf(b, sizeof b, "AC off");
  oled.print(b);
  oled.display();
}
#endif

// ---------- one minute of the comfort rules ----------
void stepMinute() {
  float c; int rh;
  if (readSensor(c, rh)) { lastC = c; lastRH = rh; lastReadMs = millis(); }
  else Serial.println("[sensor] read failed, nothing invented");

  int minute = currentMinute();
  if (minute < 0 || isnan(lastC) || millis() - lastReadMs > 300000UL) return;   // no clock or no recent reading

  bool eventSignal = dr.active && dr.start != optedOutStart;
#ifndef DEMO_MODE
  uint32_t n = nowEpoch();
  eventSignal = eventSignal && n >= dr.start && n < dr.end;
#endif

  tg::Inputs in{lastC, (uint8_t)constrain(lastRH, 0, 100), acWanted, pendingUserSet, eventSignal, (uint16_t)minute};
  out = ctrl.step(in);
  pendingUserSet = -1;
  if (out.sendIr) sendToAc(out);

  if (out.mode != prevMode) {
    if (out.mode == tg::COMFORT_GUARD) sendEvent("COMFORT_GUARD", String("room above 28.5 C for 10 min, AC to ") + out.setC + " C");
    if (out.mode == tg::USER_HOLD && prevMode != tg::USER_HOLD) sendEvent("USER_OVERRIDE", String("family setting ") + out.setC + " C held for 2 hours");
  }
  bool inEvent = out.mode == tg::EVENT;
  if (inEvent != prevEvent) sendEvent(inEvent ? "EVENT_START" : "EVENT_END", inEvent ? "DISCOM help: fan to medium, AC stays 28 C" : "DISCOM help ended");
  prevMode = out.mode;
  prevEvent = inEvent;

#if PIN_FAN_OUT >= 0
  analogWrite(PIN_FAN_OUT, out.fanSpeed == 0 ? 0 : (out.fanSpeed == 1 ? 80 : 255));
#endif
  Serial.printf("%02d:%02d %-12s room=%dC rh=%d%% ac=%s set=%dC fan=%d%s\n", minute / 60, minute % 60, tg::modeName(out.mode),
                (int)lroundf(lastC), lastRH, out.acOn ? "on" : "off", out.setC, out.fanSpeed, out.sendIr ? " <IR>" : "");
#ifdef USE_OLED
  draw();
#endif
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.printf("\nThandaPuck %s, device %s, sensor %s\n", FW_VERSION, DEVICE_ID, SENSOR_NAME);
  pinMode(PIN_STATUS_LED, OUTPUT);
  digitalWrite(PIN_STATUS_LED, !STATUS_LED_ON);
#if PIN_FAN_OUT >= 0
  pinMode(PIN_FAN_OUT, OUTPUT);
#endif

#if defined(SENSOR_SHT31)
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  if (!sht.begin(0x44)) Serial.println("[sensor] SHT31 not found");
#else
  dht.setup(PIN_SENSOR, DHTesp::DHT11);
#endif
#ifdef USE_OLED
  #if !defined(SENSOR_SHT31)
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  #endif
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
#endif
#ifdef USE_IR
  irrecv.enableIRIn();
#endif

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
  mqttNet.setCACert(ROOT_CA);
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(512);
  mqtt.setKeepAlive(30);
  mqtt.setCallback(onMessage);
  Serial.printf("11 PM spread slot: +%u min\n", ctrl.spreadSlot());
}

void loop() {
  mqtt.loop();
  ensureMqtt();
  listenToRemote();
  digitalWrite(PIN_STATUS_LED, millis() < ledUntil ? STATUS_LED_ON : !STATUS_LED_ON);

#ifdef DEMO_MODE
  const uint32_t stepMs = DEMO_SECONDS_PER_MIN * 1000UL;
  const uint32_t telemetryMs = DEMO_TELEMETRY_MS;
#else
  const uint32_t stepMs = 60000UL;
  const uint32_t telemetryMs = TELEMETRY_MS;
#endif
  if (firstStep || millis() - lastStepMs >= stepMs) {
    lastStepMs = millis();
#ifdef DEMO_MODE
    if (!firstStep) demoMinute = (demoMinute + 1) % 1440;
#endif
    firstStep = false;
    stepMinute();
  }
  if (millis() - lastTelemetryMs >= telemetryMs) {
    lastTelemetryMs = millis();
    sendTelemetry();
  }
}
