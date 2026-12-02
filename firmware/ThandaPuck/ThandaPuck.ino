// ThandaPuck firmware 0.3.0 (ESP32 / ESP32-C3), Arduino core 3.x.
// The comfort rules live only in tg_logic.h (tested on a laptop with ../test_logic.cpp). This file connects them to
// the sensor, the IR LED / receiver, Wi-Fi, MQTT (EMQX Cloud Serverless, TLS on 8883) and the ThandaGrid web API.
//
// Libraries: PubSubClient, ArduinoJson (7.x), DHT sensor library for ESPx, Adafruit SHT31 (if SENSOR_SHT31),
// IRremoteESP8266 (if USE_IR), Adafruit SSD1306 + Adafruit GFX (if USE_OLED). BLE and Preferences are in the core.
// With USE_BLE_SETUP the family app sets the puck up over Bluetooth (Wi-Fi details, remote, test); pick the
// "Huge APP" partition scheme in the Arduino IDE, because Bluetooth, Wi-Fi and TLS together need the room.
//
// Honesty rule: sensor readings are sent exactly as read. If the sensor fails, nothing is invented: telemetry is
// skipped and the error is logged.

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <mbedtls/x509_crt.h>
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
  decode_type_t acProtocol = AC_PROTOCOL;   // replaced by the protocol learned from the family's remote
#endif

#ifdef USE_BLE_SETUP
  #include <Preferences.h>
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLE2902.h>
  // Nordic UART style setup link, the same UUIDs as the family app (mobile/src/services/puckSetup.ts)
  static const char* BLE_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
  static const char* BLE_WRITE_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e";
  static const char* BLE_NOTIFY_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e";
  Preferences prefs;
  BLECharacteristic* bleNotify = nullptr;
  volatile bool bleConnected = false;
  bool bleOn = false;                 // Bluetooth setup radio running (declared extern above)
  uint32_t bleIdleSince = 0;          // last boot or app disconnect
  volatile uint32_t bleLastWriteMs = 0; // last message from the app
  uint32_t setupDoneMs = 0;           // when the app's last setup step (beep test) finished
  // Bluetooth and TLS do not fit in the ESP32's memory together: with Bluetooth on only ~65 KB is free and
  // every TLS handshake fails (mbedTLS then reports "certificate verification failed"). So Bluetooth setup
  // stays on while the app is connected and for this long after Wi-Fi works and no app is connected, then
  // switches off (about 190 KB free). MQTT and HTTPS start after that. Hold BOOT 3 s to set up again.
  static const uint32_t BLE_SETUP_WINDOW_MS = 60UL * 1000UL;
  volatile bool pendingWifi = false, pendingTest = false, pendingScan = false;
  String pendingSsid, pendingPass;
#endif

#ifdef USE_OLED
  #include <Wire.h>
  #include <Adafruit_GFX.h>
  #include <Adafruit_SSD1306.h>
  Adafruit_SSD1306 oled(128, 64, &Wire, -1);
#endif

#ifdef USE_BLE_SETUP
extern bool bleOn;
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

// ---------- TLS check (runs once per boot after a failed connection) ----------
// Prints the Wi-Fi network, the address the name resolves to, the certificates the server really sends and
// the exact reason they fail our check. The data still goes only over a verified connection: this check
// sends nothing and closes right away.
void tlsProbe(const char* label, const char* host, uint16_t port, const char* caPem) {
  IPAddress ip;
  WiFi.hostByName(host, ip);
  Serial.printf("[tls] %s: Wi-Fi \"%s\", %s resolves to %s\n", label, WiFi.SSID().c_str(), host, ip.toString().c_str());
  WiFiClientSecure probe;
  probe.setInsecure();   // only to read the certificate, nothing is sent
  if (!probe.connect(host, port)) {
    Serial.printf("[tls] %s: could not open %s:%u\n", label, host, port);
    return;
  }
  const mbedtls_x509_crt* peer = probe.getPeerCertificate();
  if (!peer) {
    Serial.printf("[tls] %s: server sent no certificate\n", label);
    probe.stop();
    return;
  }
  char buf[300];
  int n = 0;
  for (const mbedtls_x509_crt* c = peer; c && n < 5; c = c->next, n++) {
    mbedtls_x509_dn_gets(buf, sizeof buf, &c->subject);
    Serial.printf("[tls] %s cert %d: %s\n", label, n, buf);
    mbedtls_x509_dn_gets(buf, sizeof buf, &c->issuer);
    Serial.printf("[tls]        issued by: %s\n", buf);
  }
  mbedtls_x509_crt ca;
  mbedtls_x509_crt_init(&ca);
  int parsed = mbedtls_x509_crt_parse(&ca, (const unsigned char*)caPem, strlen(caPem) + 1);
  uint32_t flags = 0;
  mbedtls_x509_crt_verify((mbedtls_x509_crt*)peer, &ca, NULL, host, &flags, NULL, NULL);
  mbedtls_x509_crt_verify_info(buf, sizeof buf, "[tls]   ", flags);
  Serial.printf("[tls] %s: trusted roots parsed %d, check result 0x%x%s\n%s", label, parsed, (unsigned)flags,
                flags ? ":" : " (passes)", flags ? buf : "");
  mbedtls_x509_crt_free(&ca);
  probe.stop();
}

void postJson(const String& body) {
  if (WiFi.status() != WL_CONNECTED) return;
#ifdef USE_BLE_SETUP
  if (bleOn) return;                  // not enough memory for TLS until Bluetooth setup is off
#endif
  WiFiClientSecure net;
  net.setCACert(HTTPS_ROOT_CA);   // Vercel
  HTTPClient http;
  http.setTimeout(6000);
  if (!http.begin(net, API_TELEMETRY_URL)) return;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-tg-secret", API_SECRET);
  int code = http.POST(body);
  if (code != 200) Serial.printf("[http] POST %d\n", code);
  http.end();
  static bool probed = false;
  if (code < 0 && !probed) {
    probed = true;
    String url = API_TELEMETRY_URL;
    int start = url.indexOf("//") + 2;
    int end = url.indexOf('/', start);
    String host = url.substring(start, end < 0 ? url.length() : end);
    tlsProbe("https", host.c_str(), 443, HTTPS_ROOT_CA);
  }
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

// ---------- Bluetooth setup (family app) ----------
#ifdef USE_BLE_SETUP
void bleSend(const String& json) {
  if (!bleOn || !bleNotify || !bleConnected) return;
  bleNotify->setValue(json.c_str());
  bleNotify->notify();
  Serial.println("[ble] -> " + json);
}

class TgServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* server) override {
    bleConnected = true;
    server->startAdvertising();   // a phone paired in Settings must not hide the puck from the app
  }
  void onDisconnect(BLEServer* server) override {
    bleConnected = server->getConnectedCount() > 1;
    bleIdleSince = millis();
    server->startAdvertising();
  }
};

// Runs in the Bluetooth task: only copy the request here, the work happens in loop().
class TgWriteCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    bleLastWriteMs = millis();
    String raw = String(c->getValue().c_str());
    JsonDocument d;
    if (raw.length() == 0 || deserializeJson(d, raw)) return;
    const char* type = d["type"] | "";
    if (!strcmp(type, "wifi")) {
      pendingSsid = String((const char*)(d["ssid"] | ""));
      pendingPass = String((const char*)(d["password"] | ""));
      pendingWifi = true;
    } else if (!strcmp(type, "test")) {
      pendingTest = true;
    } else if (!strcmp(type, "scan")) {
      pendingScan = true;
    }
  }
};

void setupBle() {
  BLEDevice::init((String("ThandaPuck-") + DEVICE_ID).c_str());
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new TgServerCallbacks());
  BLEService* service = server->createService(BLE_SERVICE_UUID);
  BLECharacteristic* w = service->createCharacteristic(BLE_WRITE_UUID, BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR);
  w->setCallbacks(new TgWriteCallbacks());
  bleNotify = service->createCharacteristic(BLE_NOTIFY_UUID, BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_READ);
  bleNotify->addDescriptor(new BLE2902());
  service->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  bleOn = true;
  bleIdleSince = millis();
  Serial.printf("[ble] advertising for setup as ThandaPuck-%s (free heap %u)\n", DEVICE_ID, ESP.getFreeHeap());
}

// Switch Bluetooth off once Wi-Fi works and nobody has used setup for a while, so MQTT and HTTPS have memory.
// Holding BOOT for 3 s restarts the puck with Bluetooth setup on again.
void manageBle() {
  const uint32_t now = millis();
  const bool wifiUp = WiFi.status() == WL_CONNECTED;
  // off when: no app and the window has passed; or setup finished 20 s ago; or an app has been connected
  // but silent for 3 minutes (a phone that never lets go must not keep the puck offline)
  const bool idleWindowOver = !bleConnected && now - bleIdleSince > BLE_SETUP_WINDOW_MS;
  const bool setupFinished = setupDoneMs && now - setupDoneMs > 20000UL;
  const bool appSilent = bleConnected && now - max((uint32_t)bleLastWriteMs, bleIdleSince) > 180000UL;
  if (bleOn && wifiUp && (idleWindowOver || setupFinished || appSilent)) {
    bleNotify = nullptr;
    BLEDevice::deinit(true);
    bleOn = false;
    Serial.printf("[ble] setup window over, Bluetooth off (free heap %u). Hold BOOT 3 s to set up again\n",
                  ESP.getFreeHeap());
  }
  static uint32_t pressedAt = 0;
  if (digitalRead(0) == LOW) {
    if (!pressedAt) pressedAt = millis();
    if (millis() - pressedAt > 3000) {
      Serial.println("[ble] BOOT held: restarting with Bluetooth setup on");
      delay(100);
      ESP.restart();
    }
  } else {
    pressedAt = 0;
  }
}

void sendToAc(const tg::Outputs& o);

// Wi-Fi details from the app: try them, keep them only if they work, and tell the app.
void handleBleActions() {
  if (pendingWifi) {
    pendingWifi = false;
    WiFi.disconnect();
    WiFi.begin(pendingSsid.c_str(), pendingPass.c_str());
    uint32_t start = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) delay(250);
    if (WiFi.status() == WL_CONNECTED) {
      prefs.putString("ssid", pendingSsid);
      prefs.putString("pass", pendingPass);
      bleSend("{\"type\":\"wifi\",\"ok\":true}");
    } else if (WiFi.status() == WL_NO_SSID_AVAIL) {
      bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"notfound\"}");   // name not seen (or 5 GHz only)
    } else {
      bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"password\"}");
    }
    pendingPass = "";   // never kept in RAM longer than needed
  }
  if (pendingScan) {
    // Wi-Fi networks the puck can see (the ESP32 radio is 2.4 GHz only, so every one of them can work).
    // One notification per network keeps each message small; "scan" with the count ends the list.
    pendingScan = false;
    int n = WiFi.scanNetworks();
    int sent = 0;
    for (int i = 0; i < n && sent < 15; i++) {
      String ssid = WiFi.SSID(i);
      if (ssid.length() == 0) continue;                       // hidden network
      bool seen = false;
      for (int j = 0; j < i && !seen; j++) seen = WiFi.SSID(j) == ssid;
      if (seen) continue;                                     // same name on several access points
      JsonDocument d;
      d["type"] = "net";
      d["ssid"] = ssid;
      d["rssi"] = WiFi.RSSI(i);
      d["open"] = WiFi.encryptionType(i) == WIFI_AUTH_OPEN;
      String m; serializeJson(d, m);
      bleSend(m);
      sent++;
      delay(30);
    }
    WiFi.scanDelete();
    bleSend(String("{\"type\":\"scan\",\"ok\":true,\"count\":") + sent + "}");
  }
  if (pendingTest) {
    pendingTest = false;
    tg::Outputs test{true, (uint8_t)(out.acOn ? out.setC : 27), out.fanSpeed, true, out.mode};
    sendToAc(test);   // the family hears the AC beep
    bleSend("{\"type\":\"test\",\"ok\":true}");
    setupDoneMs = millis();
  }
#ifndef USE_IR
  // Without the IR receiver fitted, the BOOT button stands in for "press your remote" during setup.
  static bool lastBoot = HIGH;
  bool boot = digitalRead(0);
  if (bleConnected && lastBoot == HIGH && boot == LOW) bleSend("{\"type\":\"remote\",\"code\":\"MANUAL\"}");
  lastBoot = boot;
#endif
}
#endif

// ---------- sensor ----------
bool readSensor(float& c, int& rh, int attempts = 3) {
#if defined(SENSOR_SHT31)
  float t = sht.readTemperature(), h = sht.readHumidity();
  if (isnan(t) || isnan(h)) return false;
  c = t; rh = (int)lroundf(h);
  return true;
#else
  // a DHT11 read fails now and then, so try up to 3 times before calling it a failure
  for (int attempt = 0; attempt < attempts; attempt++) {
    if (attempt) delay(dht.getMinimumSamplingPeriod());
    TempAndHumidity th = dht.getTempAndHumidity();
    if (dht.getStatus() == DHTesp::ERROR_NONE && !isnan(th.temperature) && !isnan(th.humidity)) {
      c = th.temperature; rh = (int)lroundf(th.humidity);   // DHT11: whole degrees and percent
      return true;
    }
  }
  if (attempts > 1) Serial.printf("[sensor] DHT11 on GPIO %d: %s\n", PIN_DHT, dht.getStatusString());
  return false;
#endif
}

// A quick read (one try, no waiting) between the minute steps, so the apps follow the room within seconds.
void sampleSensor() {
  static uint32_t lastTry = 0;
  if (millis() - lastTry < SAMPLE_MS) return;
  lastTry = millis();
  float c; int rh;
  if (readSensor(c, rh, 1)) { lastC = c; lastRH = rh; lastReadMs = millis(); }
}

// ---------- infrared ----------
void sendToAc(const tg::Outputs& o) {
  irSentAtMs = millis();
  irSentSinceTelemetry = true;
#ifdef USE_IR
  stdAc::state_t s{};
  s.protocol = acProtocol;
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
#ifdef USE_BLE_SETUP
  // During setup the family presses their remote once: learn its AC protocol and tell the app.
  if (!ownEcho && bleConnected && IRac::isProtocolSupported(irResults.decode_type)) {
    acProtocol = irResults.decode_type;
    prefs.putInt("acproto", (int)acProtocol);
    bleSend(String("{\"type\":\"remote\",\"code\":\"") + typeToString(acProtocol) + "\"}");
  }
#endif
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
  } else if (!strcmp(type, "SET")) {
    // The family chose a temperature in the app: same as their own remote, kept for 2 hours by the rules.
    int setC = d["setC"] | 0;
    if (setC >= 16 && setC <= 30) {
      acWanted = true;
      pendingUserSet = (int8_t)setC;
      sendEvent("USER_OVERRIDE", String("family app: ") + setC + " C for 2 hours");
    }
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
#ifdef USE_BLE_SETUP
  if (bleOn) return;                  // not enough memory for TLS until Bluetooth setup is off
#endif
  if (time(nullptr) < 1700000000) {   // TLS checks the certificate dates, so wait for NTP first
    Serial.println("[mqtt] waiting for the clock (NTP)");
    return;
  }
  String id = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  if (mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASSWORD, T_STATUS.c_str(), 1, true, "offline")) {
    mqtt.publish(T_STATUS.c_str(), "online", true);
    mqtt.subscribe(T_CMD.c_str(), 1);
    mqtt.subscribe(T_DR.c_str(), 1);
    Serial.println("[mqtt] connected");
    if (!bootSent) { bootSent = true; sendEvent("BOOT", String("firmware ") + FW_VERSION + ", " + SENSOR_NAME); }
  } else {
    char tlsError[100] = "";
    mqttNet.lastError(tlsError, sizeof tlsError);
    Serial.printf("[mqtt] connect failed, state %d, free heap %u, largest block %u%s%s\n", mqtt.state(),
                  ESP.getFreeHeap(), ESP.getMaxAllocHeap(), tlsError[0] ? ", TLS: " : "", tlsError);
    static bool probed = false;
    if (!probed) { probed = true; tlsProbe("mqtt", MQTT_HOST, MQTT_PORT, MQTT_ROOT_CA); }
  }
}

// ---------- telemetry ----------
void sendTelemetry() {
  if (isnan(lastC) || millis() - lastReadMs > 15000UL) {   // an old value is never sent again as a new reading
    static uint32_t lastNote = 0;
    if (lastNote == 0 || millis() - lastNote > 60000UL) { lastNote = millis(); Serial.println("[telemetry] skipped: no fresh sensor reading"); }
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
  static bool sensorOk = true;
  if (readSensor(c, rh)) {
    lastC = c; lastRH = rh; lastReadMs = millis();
    if (!sensorOk) { sensorOk = true; sendEvent("SENSOR_OK", String(SENSOR_NAME) + " reading again"); }
  } else {
    Serial.println("[sensor] read failed, nothing invented");
    if (sensorOk) { sensorOk = false; sendEvent("SENSOR_ERROR", String(SENSOR_NAME) + " not answering, check the wiring"); }
  }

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
  if (inEvent != prevEvent) sendEvent(inEvent ? "EVENT_START" : "EVENT_END", inEvent ? "DISCOM help: 28 C held to midnight, fan low" : "DISCOM help ended");
  prevMode = out.mode;
  prevEvent = inEvent;

#if PIN_FAN_OUT >= 0
  analogWrite(PIN_FAN_OUT, out.fanSpeed == 0 ? 0 : (out.fanSpeed == 1 ? 80 : 255));
#endif
  Serial.printf("%02d:%02d %-12s room=%.1fC rh=%d%% ac=%s set=%dC fan=%d%s\n", minute / 60, minute % 60, tg::modeName(out.mode),
                lastC, lastRH, out.acOn ? "on" : "off", out.setC, out.fanSpeed, out.sendIr ? " <IR>" : "");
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
  dht.setup(PIN_DHT, DHTesp::DHT11);
  delay(dht.getMinimumSamplingPeriod());   // the DHT11 needs a moment after power-up
  Serial.printf("[sensor] DHT11 on GPIO %d\n", PIN_DHT);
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
#ifdef USE_BLE_SETUP
  pinMode(0, INPUT_PULLUP);
  prefs.begin("thandagrid", false);
  String ssid = prefs.getString("ssid", WIFI_SSID);   // details from Bluetooth setup win over secrets.h
  String pass = prefs.getString("pass", WIFI_PASSWORD);
  WiFi.begin(ssid.c_str(), pass.c_str());
  #ifdef USE_IR
  acProtocol = (decode_type_t)prefs.getInt("acproto", (int)AC_PROTOCOL);
  #endif
  setupBle();
#else
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
#endif
  configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
  mqttNet.setCACert(MQTT_ROOT_CA);   // EMQX Cloud, port 8883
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
#ifdef USE_BLE_SETUP
  handleBleActions();
  manageBle();
#endif
  digitalWrite(PIN_STATUS_LED, millis() < ledUntil ? STATUS_LED_ON : !STATUS_LED_ON);

#ifdef DEMO_MODE
  const uint32_t stepMs = DEMO_SECONDS_PER_MIN * 1000UL;
  const uint32_t telemetryMs = DEMO_TELEMETRY_MS;
#else
  const uint32_t stepMs = 60000UL;
  const uint32_t telemetryMs = TELEMETRY_MS;
#endif
  sampleSensor();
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
