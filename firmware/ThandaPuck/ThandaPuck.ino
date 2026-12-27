// ThandaPuck firmware 0.4.0 (ESP32 / ESP32-C3), Arduino core 3.x.
// The comfort rules live only in tg_logic.h (tested on a laptop with ../test_logic.cpp). This file connects them to
// the sensor, the IR LED / receiver, Wi-Fi, MQTT (EMQX Cloud Serverless, TLS on 8883) and the ThandaGrid web API.
//
// Libraries: PubSubClient, ArduinoJson (7.x), DHT sensor library for ESPx, Adafruit SHT31 (if SENSOR_SHT31),
// IRremoteESP8266 (if USE_IR), Adafruit SSD1306 + Adafruit GFX (if USE_OLED). BLE and Preferences are in the core.
// With USE_BLE_SETUP the family app sets the puck up over Bluetooth (Wi-Fi details, remote, test); pick the
// "Huge APP" partition scheme in the Arduino IDE, because Bluetooth, Wi-Fi and TLS together need the room.
//
// Finished puck wiring (ESP32 DevKit): DHT11 data GPIO 33, TSOP IR receiver output GPIO 13, IR LEDs GPIO 26.
//
// Honesty rule: sensor readings are sent exactly as read. If the sensor fails, nothing is invented: telemetry is
// skipped and the error is logged.

#include <algorithm>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <mbedtls/x509_crt.h>
#include <HTTPClient.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <WebServer.h>
#include <LittleFS.h>
#include <esp_sntp.h>
#include <lwip/dns.h>
#include <mbedtls/md.h>
#include <esp_random.h>

#include "tg_config.h"
#if __has_include("secrets.h")
  #include "secrets.h"
#else
  #error "Copy secrets.example.h to secrets.h and fill in your Wi-Fi, MQTT and API values."
#endif
#include "ca_cert.h"
// The rules in tg_logic.h count one minute for every step. The firmware also steps them the moment the family
// presses something, and that press must not count as a minute. tg_logic.h stays as it is: the firmware reads the
// controller's counters here and puts them back after such an extra step (see rulesStep()).
#define private public
#include "tg_logic.h"
#undef private
#include "tg_capture.h"
#include "tg_learn.h"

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
  #include <IRsend.h>
  IRac irac(PIN_IR_LED);
  IRsend irsend(PIN_IR_LED);
  IRrecv irrecv(PIN_IR_RECV, 1024, 50, true);
  decode_results irResults;
  decode_type_t acProtocol = AC_PROTOCOL;   // replaced by the protocol learned from the family's remote
  // Any AC works: if the brand is not read from the remote, the puck either finds it by trying brands
  // (the family taps "it beeped") or copies the remote's own signal and plays it back (on and off).
  static const uint16_t RAW_MAX = 1000;
  uint16_t rawOn[RAW_MAX], rawOff[RAW_MAX];
  uint16_t rawOnLen = 0, rawOffLen = 0;      // the copied signals in use (raw mode)
  uint16_t capLen = 0, capPrevLen = 0;       // the last two unknown signals heard during setup
  uint16_t capBuf[RAW_MAX], capPrev[RAW_MAX];
  bool rawMode = false;
  // Taught remote: for an AC brand the library does not know, the family teaches the puck their remote's signal for
  // power on, power off and each temperature. The signals are kept in flash (LittleFS) and played back.
  // Slot 0 = power off, slot 1 = power on, slots 16..30 = that temperature.
  bool taught = false, taughtToggle = false;
  uint32_t taughtMask = 0;                   // bit n set = slot n is stored
  uint16_t slotLen[31] = {0};                // timings stored in each slot (0 = empty)
  bool teaching = false;                     // the family is teaching the remote: the sensor waits, the receiver listens
  // brands tried first: the ones most sold in India, then every other AC protocol the library knows
  const decode_type_t BRAND_FIRST[] = {
    decode_type_t::VOLTAS, decode_type_t::DAIKIN, decode_type_t::LG, decode_type_t::SAMSUNG_AC,
    decode_type_t::HITACHI_AC, decode_type_t::PANASONIC_AC, decode_type_t::MITSUBISHI_AC, decode_type_t::GREE,
    decode_type_t::WHIRLPOOL_AC, decode_type_t::HAIER_AC, decode_type_t::COOLIX, decode_type_t::MIDEA,
    decode_type_t::TCL112AC, decode_type_t::ELECTRA_AC, decode_type_t::KELVINATOR, decode_type_t::TOSHIBA_AC,
    decode_type_t::SHARP_AC, decode_type_t::FUJITSU_AC, decode_type_t::CARRIER_AC64, decode_type_t::LG2,
  };
  decode_type_t brandList[160];
  uint16_t brandCount = 0;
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
  volatile bool pendingTeachKeep = false;   // teach more temperatures: keep the signals already stored
  volatile bool pendingUseRaw = false, pendingTeachStart = false, pendingTeachDone = false, pendingTeachForce = false;
  volatile int pendingTeachSlot = -1;
  volatile bool pendingStatus = false;
  volatile bool pendingStatusBle = false;   // asked over Bluetooth: the answer may carry the pairing key
  volatile uint8_t wifiLostReason = 0;      // why the last Wi-Fi join failed (ESP-IDF reason code)
  volatile int pendingTry = -1, pendingPick = -1;   // brand search: try brand i / keep brand i
  volatile int pendingRoom = -1;                    // adding a room: switch to room n before teaching its remote
  String pendingSsid, pendingPass;
  // Setup also works over the home Wi-Fi (http://<puck>/setup) once Bluetooth is off: the same requests and the
  // same answers. The last answers are kept here for the app to collect.
  String setupOut[12]; uint32_t setupSeq = 0;
  uint32_t wifiSetupSeenMs = 0;       // last request from an app doing setup over Wi-Fi
  // While the family is teaching the remote over Wi-Fi the app asks only now and then: the whole teaching session
  // counts as setup (up to 10 minutes after the app's last request), so no teaching press is ever taken as a family
  // command, repeated to the AC or learned as a comfort choice.
  bool setupActive() {
    if (bleConnected) return true;
    if (!wifiSetupSeenMs) return false;
    const uint32_t quiet = millis() - wifiSetupSeenMs;
    return quiet < 8000UL || (teaching && quiet < 600000UL);
  }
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
static const char* T_DR_HTTPS = "https:dr";   // the same request, read from the website when MQTT is blocked
String drVia = "";                             // how the latest grid help request came: MQTT or HTTPS
uint32_t drHeardMs = 0;
uint32_t optedOutStart = 0;        // DR request the family declined ("Not today")
bool acWanted = true;              // follows the family's remote, the app and the AC command
int8_t pendingUserSet = -1;        // set by the family's remote or "I feel hot", consumed by the next step
float lastC = NAN; int lastRH = -1; uint32_t lastReadMs = 0;
tg::Outputs out{false, 24, 0, false, tg::OFF};
tg::Mode prevMode = tg::OFF;
// Personal comfort (tg_learn.h): learned from this family's own choices, kept in flash across restarts.
tg::ComfortLearner learner;
tg::CloudProfile cloudProf;         // the family's longer habits, worked out by the cloud from their history (PROFILE)
// Pairing key for commands over Wi-Fi: made by the puck on its first start and kept in flash. The family app gets
// it only over Bluetooth during setup (someone at the puck), and signs every Wi-Fi command with it (HMAC-SHA256).
uint8_t localKey[16];
bool localKeyOk = false;
String localKeyHex();
// Pairing over Wi-Fi with the AC remote: the app opens a 60 s window (POST /pair with its own random nonce); a press
// on the family's AC remote, pointed at the puck, proves someone is in the room; then GET /pair with the same nonce
// hands over the key once. One window at a time.
char pairNonce[33] = "";
uint32_t pairUntil = 0;
bool pairHeard = false;
const uint32_t PAIR_WINDOW_MS = 60000UL;
int8_t nudge = 0;                   // "Too cold" / "Too warm" right now, on top of the learned preference; ends when the plan changes mode
// A timer the family set (in the app or by asking Saathi): switch the AC off or on at a time. Kept in flash, so a
// restart does not lose it. Run once, then cleared. More than 30 minutes late (the puck was off) and it is dropped.
struct AcTimer { uint32_t at; uint8_t on; } acTimer = {0, 0};
// A choice not yet learned: their own temperature it speaks for (want, -1 = it says nothing), against the start (base).
struct PendingChoice { bool on; int8_t want; uint8_t base, target; float roomC; uint8_t rh; uint16_t minute; uint32_t atMs; bool tap; }
  pendingChoice = {false, -1, 24, 24, 0, 0, 0, 0, false};
// TEST mode: a whole day run fast on the real AC so the rules can be watched. Started from the app's Settings or
// the serial line. Everything it reports is marked "test", the simulated room temperature is never sent as a
// reading, and nothing from a test is stored in the history database.
bool testOn = false, testEvent = false;
uint16_t testMinute = 17 * 60, testSteps = 0;
uint32_t testStepMs = 1000, testStartedMs = 0;   // 1 s per rule minute: one real minute is one hour
float testRoomC = NAN;                           // SIMULATED room temperature for the rules (NAN = use the real sensor)
tg::Controller testCtrl(DEVICE_NUM);
bool ruleHeld = false;             // a rule wanted to change the AC but the puck is not sure the AC is on: nothing sent
bool autoSend = false;             // the send in progress was decided by the rules, not asked for by the family
bool prevEvent = false;
uint16_t demoMinute = DEMO_START_MINUTE;
bool firstStep = true;
// a family command runs the comfort rules at once and reports the result, instead of waiting for the next minute
bool stepNow = false, sendNow = false;
uint32_t lastStepMs = 0, lastTelemetryMs = 0, lastPostMs = 0, lastMqttTry = 0, irSentAtMs = 0, ledUntil = 0;
bool bootSent = false;
bool irSentSinceTelemetry = false;
// What the IR receiver last heard, sent once with the next reading so the app can show it at once.
String irHeardProto = ""; bool irHeardKnown = false;
String sendReason = "start-up";    // why the next signal goes to the AC: printed with every send
String stepReason;                 // set by an app command or the family's remote, used by the next step
uint32_t cmdAtMs = 0;              // when the last app command arrived, to time command -> infrared
uint32_t urgentUntilMs = 0;        // no slow web posts while the family is using the app or the remote
// Everything that talks to the internet (the secure MQTT connection and the web posts) runs in its own task on
// the other processor core. A slow or missing internet connection can then never delay a command or the infrared.
struct CloudOut { char* topic; char* body; bool retain; };   // topic null = web post
QueueHandle_t cloudOutQ = nullptr, cloudPostQ = nullptr, cloudInQ = nullptr;
volatile bool cloudUp = false;     // MQTT connected (written by the cloud task, read anywhere)

// One puck, many rooms: each room keeps its own remote signals, AC brand and comfort learning. Room 0 uses the
// original names (nothing stored before is lost); room n adds "_r<n>". The family switches rooms from the app.
uint8_t roomNo = 0;
String rk(const char* k) { return roomNo ? String(k) + "_r" + roomNo : String(k); }
#define RK(k) rk(k).c_str()
void loadRoom();
String checkSigned(const String& body, const char*& why);
void switchRoom(uint8_t r);
volatile int cloudState = -1;
TaskHandle_t cloudTaskHandle = nullptr;
uint8_t mqttFails = 0;
char mqttLastError[160] = "";       // why the last cloud connection failed, for http://<puck>/ir
String cmdLog[6]; uint8_t cmdLogNext = 0;        // the last commands from the app, and how they arrived
String sendLog[6]; uint8_t sendLogNext = 0;      // the last signals sent to the AC
void handleCommand(JsonDocument& d, const char* via);
String irLog[10]; uint8_t irLogNext = 0;        // the last 10 signals heard, for http://<puck>/ir
String teachLog[12]; uint8_t teachLogNext = 0;  // the last 12 save attempts while teaching, with the reason if refused
String teachRefusedRaw;                         // the timings of the last refused save, to see what was wrong
String irLastUnknownRaw, irLastKnownRaw;          // their timings, to see why a press was not read
uint32_t irCountKnown = 0, irCountUnknown = 0;
uint32_t lastIrHeardMs = 0;        // when the receiver last heard a remote: the sensor read waits so it cannot spoil the next press
uint32_t relayAtMs = 0;            // when to repeat the family's remote setting to the AC (0 = nothing waiting)
static const uint32_t REMOTE_RELAY_PAUSE_MS = 1200;
bool acPowerBelief = false;        // whether the AC is on, as far as the puck knows (its own sends and the family's remote)
int8_t remoteSetC = -1;            // the setting the family just made on their own remote; the AC already has it
bool remoteOff = false;
// Direct link on the home Wi-Fi (or the phone's hotspot): the app reads http://<puck ip>/t without the cloud.
WebServer localServer(80);
bool localServerUp = false;
String lastTelemetryJson = ""; uint32_t lastTelemetryJsonMs = 0;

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
    case tg::COOL_FAST: return "COOL_FAST";
  }
  return "OFF";
}

bool timeKnown() { return time(nullptr) > 1700000000; }
uint32_t nowEpoch() { return timeKnown() ? (uint32_t)time(nullptr) : 0; }

// Minute of day the comfort rules use: the demo clock in DEMO_MODE, otherwise India time from NTP.
int currentMinute() {
  if (testOn) return testMinute;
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

// A secure web connection needs two blocks of about 17 KB each. While the secure MQTT connection is open, the free memory
// is in smaller pieces, so these two blocks are set aside before MQTT connects and lent to each web request.
// Used by the cloud task only.
static void* webMem[2] = {nullptr, nullptr};
void lendWebMem() { for (void*& m : webMem) { free(m); m = nullptr; } }
void keepWebMem() {
  for (void*& m : webMem) if (!m) m = malloc(17000);
  if (!webMem[0] || !webMem[1]) lendWebMem();   // both or none
}
uint32_t webSaved = 0, webFailed = 0;            // shown on the puck's /ir page
int webLastCode = 0;

// true when the website answered, also with a refusal: sending the same thing again would not help
bool postJson(const String& body) {
  if (WiFi.status() != WL_CONNECTED) return false;
#ifdef USE_BLE_SETUP
  if (bleOn) return false;            // not enough memory for TLS until Bluetooth setup is off
#endif
  WiFiClientSecure net;
  net.setCACert(HTTPS_ROOT_CA);   // Vercel
  HTTPClient http;
  http.setTimeout(6000);
  if (!http.begin(net, API_TELEMETRY_URL)) return false;
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-tg-secret", API_SECRET);
  int code = http.POST(body);
  webLastCode = code;
  if (code == 200) webSaved++; else webFailed++;
  if (code != 200) {
    char tlsError[100] = "";
    net.lastError(tlsError, sizeof tlsError);
    Serial.printf("[http] POST %d, free heap %u, largest block %u%s%s\n", code, ESP.getFreeHeap(), ESP.getMaxAllocHeap(),
                  tlsError[0] ? ", TLS: " : "", tlsError);
  }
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
  return code > 0;
}

static void cloudPut(QueueHandle_t q, const char* topic, const String& body, bool retain) {
  if (!q) return;
  CloudOut m{topic ? strdup(topic) : nullptr, strdup(body.c_str()), retain};
  if (!m.body || (topic && !m.topic)) { free(m.topic); free(m.body); return; }
  if (xQueueSend(q, &m, 0) != pdTRUE) {          // full: the oldest goes
    CloudOut old;
    if (xQueueReceive(q, &old, 0) == pdTRUE) { free(old.topic); free(old.body); }
    if (xQueueSend(q, &m, 0) != pdTRUE) { free(m.topic); free(m.body); }
  }
}

// A web post takes 1 to 3 seconds (a new secure connection each time): the cloud task sends it.
void queuePost(const String& body) { cloudPut(cloudPostQ, nullptr, body, false); }
void cloudPublish(const String& topic, const String& body, bool retain = false) {
  if (cloudUp) cloudPut(cloudOutQ, topic.c_str(), body, retain);
}

void sendEvent(const char* type, const String& detail) {
  JsonDocument d;
  d["ts"] = nowEpoch();
  d["type"] = type;
  d["detail"] = testOn ? String("TEST: ") + detail : detail;
  if (testOn) d["test"] = true;
  String s; serializeJson(d, s);
  cloudPublish(T_EVENT, s);
  if (!testOn) {                      // a test is never written to the history database
    d["deviceId"] = DEVICE_ID;
    d["kind"] = "event";
    String p; serializeJson(d, p);
    queuePost(p);
  }
  Serial.printf("[event] %s%s %s\n", testOn ? "TEST " : "", type, detail.c_str());
}

// ---------- Bluetooth setup (family app) ----------
#ifdef USE_BLE_SETUP
// The status answer over Bluetooth carries the pairing key: sent to the phone only, never kept for /setup or logged.
void blePrivate(const String& json) {
  if (!bleOn || !bleNotify || !bleConnected) return;
  bleNotify->setValue(json.c_str());
  bleNotify->notify();
  Serial.println("[ble] -> status with the pairing key (not shown)");
}

void bleSend(const String& json) {
  setupOut[setupSeq % 12] = json; setupSeq++;   // for an app doing setup over Wi-Fi
  if (!bleOn || !bleNotify || !bleConnected) { if (!bleConnected) Serial.println("[setup] -> " + json); return; }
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

// One setup request from the app (over Bluetooth, or over Wi-Fi when the puck is already online): only note it
// here, the work happens in loop(). Wi-Fi details can only be changed over Bluetooth.
void takeSetupRequest(JsonDocument& d, bool overBle) {
  const char* type = d["type"] | "";
  if (!strcmp(type, "wifi")) {
    if (!overBle) return;
    pendingSsid = String((const char*)(d["ssid"] | ""));
    pendingPass = String((const char*)(d["password"] | ""));
    pendingWifi = true;
  } else if (!strcmp(type, "status")) {
    if (overBle) pendingStatusBle = true;
    pendingStatus = true;
  } else if (!strcmp(type, "test")) {
    pendingTest = true;
  } else if (!strcmp(type, "scan")) {
    if (overBle) pendingScan = true;
  } else if (!strcmp(type, "try")) {
    pendingTry = d["i"] | 0;
  } else if (!strcmp(type, "pick")) {
    pendingPick = d["i"] | 0;
  } else if (!strcmp(type, "room")) {
    pendingRoom = d["room"] | -1;
  } else if (!strcmp(type, "teachstart")) {
    pendingTeachKeep = d["keep"] | false;
    pendingTeachStart = true;
  } else if (!strcmp(type, "teach")) {
    pendingTeachSlot = d["slot"] | -1;
  } else if (!strcmp(type, "teachdone")) {
    pendingTeachForce = d["force"] | false;
    pendingTeachDone = true;
  } else if (!strcmp(type, "useraw")) {
    pendingUseRaw = true;
  }
}

// Runs in the Bluetooth task: only copy the request here, the work happens in loop().
class TgWriteCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* c) override {
    bleLastWriteMs = millis();
    String raw = String(c->getValue().c_str());
    JsonDocument d;
    if (raw.length() == 0 || deserializeJson(d, raw)) return;
    takeSetupRequest(d, true);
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
  // off when: no app and the window has passed; or the AC check was sent 30 s ago; or an app has been connected
  // but silent for 3 minutes (a phone that never lets go must not keep the puck offline)
  const bool idleWindowOver = !bleConnected && now - bleIdleSince > BLE_SETUP_WINDOW_MS;
  const bool setupFinished = setupDoneMs && now - setupDoneMs > 30000UL;
  const bool appSilent = bleConnected && now - max((uint32_t)bleLastWriteMs, bleIdleSince) > 180000UL;
  // Every power-on opens Bluetooth setup for 1 minute, so a sealed puck needs no button: plug it in and set it up.
  // Readings and commands over the home Wi-Fi work during that minute; only the cloud waits until Bluetooth is off.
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

String lastEcho;                     // what the puck's own receiver heard of the last taught signal it sent
void sendToAc(const tg::Outputs& o);
#ifdef USE_IR
void tryBrand(decode_type_t p);
bool useCapturedSignal();
String slotPath(int slot);
bool saveSlot(int slot, const uint16_t* buf, uint16_t n);
uint16_t loadSlot(int slot, uint16_t* buf);
bool sameFrame(const uint16_t* a, uint16_t la, const uint16_t* b, uint16_t lb);
void scanSlots();
String echoOfSlot(uint16_t taughtLen);
uint16_t usualSlotLen();
uint16_t usualTimings();
uint16_t expectedTempLen(int except);
bool sendSlot(int slot);
int nearestTaught(int c);
int matchTaught(const uint16_t* buf, uint16_t n);
bool heardOwnSignal();
#endif

// Wi-Fi details from the app: try them, keep them only if they work, and tell the app.
void handleBleActions() {
  if (pendingStatus) {
    // The app asks what is already done, so setting up again never repeats a step that is still fine.
    pendingStatus = false;
    JsonDocument d;
    d["type"] = "status";
    d["wifi"] = WiFi.status() == WL_CONNECTED;
    d["ssid"] = WiFi.status() == WL_CONNECTED ? WiFi.SSID() : String("");
    String m; serializeJson(d, m);
    if (pendingStatusBle && localKeyOk) {
      pendingStatusBle = false;
      d["key"] = localKeyHex();
      d["id"] = DEVICE_ID;
      String k; serializeJson(d, k);
      blePrivate(k);
    } else {
      bleSend(m);
    }
  }
  if (pendingWifi) {
    pendingWifi = false;
    pendingSsid.trim();   // a space typed after the name must not make it a different network
    if (WiFi.status() == WL_CONNECTED && WiFi.SSID() == pendingSsid) {
      // already on this network: nothing to redo, and nothing that could fail
      Serial.println("[wifi] already connected to this network, kept");
      bleSend("{\"type\":\"wifi\",\"ok\":true}");
    } else {
      // With Bluetooth on, the radio is shared and one search for the network often misses it. So: try twice,
      // then look for the name in a full scan and try once more if it is there. "Not found" is only said when
      // the scan really does not show the name.
      auto join = [&]() {
        wifiLostReason = 0;
        WiFi.disconnect();
        delay(200);
        WiFi.begin(pendingSsid.c_str(), pendingPass.c_str());
        uint32_t start = millis();
        while (WiFi.status() != WL_CONNECTED && millis() - start < 12000) delay(250);
        return WiFi.status() == WL_CONNECTED;
      };
      auto refused = [&]() { const uint8_t r = wifiLostReason; return r == 2 || r == 15 || r == 202 || r == 204; };
      bool ok = join();
      uint8_t r = wifiLostReason;
      bool seen = true;
      if (!ok && !refused()) { Serial.printf("[wifi] first try failed (reason %u), trying again\n", r); ok = join(); r = wifiLostReason; }
      if (!ok && !refused()) {
        WiFi.disconnect();
        int n = WiFi.scanNetworks();
        seen = false;
        for (int i = 0; i < n && !seen; i++) seen = WiFi.SSID(i) == pendingSsid;
        WiFi.scanDelete();
        Serial.printf("[wifi] scan: \"%s\" is %s (%d networks)\n", pendingSsid.c_str(), seen ? "visible" : "NOT visible", n);
        if (seen) { ok = join(); r = wifiLostReason; }
      }
      if (ok) {
        prefs.putString("ssid", pendingSsid);
        prefs.putString("pass", pendingPass);
        bleSend("{\"type\":\"wifi\",\"ok\":true}");
      } else {
        Serial.printf("[wifi] could not join, status %d, reason %u\n", (int)WiFi.status(), r);
        // only a refused password is called a password problem: 2 and 202 = refused, 15 and 204 = key exchange failed
        if (refused()) bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"password\"}");
        else if (!seen) bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"notfound\"}");   // name not in the scan (or 5 GHz only)
        else bleSend(String("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"join\",\"code\":") + r + "}");
        // go back to the network that worked before, so a failed change never leaves the puck offline
        String ssid = prefs.getString("ssid", WIFI_SSID), pass = prefs.getString("pass", WIFI_PASSWORD);
        WiFi.disconnect();
        WiFi.begin(ssid.c_str(), pass.c_str());
      }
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
  if (pendingRoom >= 0) {
    const int r = pendingRoom; pendingRoom = -1;
    const bool ok = r <= 7;
    if (ok && r != roomNo) {
      switchRoom((uint8_t)r);
      sendEvent("ROOM", String("new room ") + r + " set up: its own remote and comfort learning");
      Serial.printf("[room] room %d in use\n", r);
    }
    bleSend(String("{\"type\":\"room\",\"ok\":") + (ok ? "true" : "false") + ",\"room\":" + roomNo + "}");
  }
#ifdef USE_IR
  if (pendingTry >= 0) {
    int i = pendingTry; pendingTry = -1;
    if (i < (int)brandCount) {
      tryBrand(brandList[i]);
      bool echo = heardOwnSignal();
      bleSend(String("{\"type\":\"try\",\"i\":") + i + ",\"count\":" + brandCount + ",\"name\":\"" +
              typeToString(brandList[i]) + "\",\"echo\":" + (echo ? "true" : "false") + "}");
    } else {
      bleSend(String("{\"type\":\"try\",\"i\":") + i + ",\"count\":" + brandCount + ",\"done\":true}");
    }
  }
  if (pendingPick >= 0) {
    int i = pendingPick; pendingPick = -1;
    if (i < (int)brandCount) {
      acProtocol = brandList[i]; rawMode = false; taught = false; prefs.putBool(RK("taught"), false);
      prefs.putBool(RK("picked"), true);   // the family chose a brand themselves: the taught signals stay unused
      prefs.putInt(RK("acproto"), (int)acProtocol); prefs.putBool(RK("raw"), false);
      Serial.printf("[ir] AC brand chosen by the family: %s\n", typeToString(acProtocol).c_str());
      bleSend(String("{\"type\":\"remote\",\"code\":\"") + typeToString(acProtocol) + "\"}");
    }
  }
  if (pendingTeachStart) {
    pendingTeachStart = false;
    bool ok = LittleFS.begin(true);
    const bool keep = pendingTeachKeep && ok;
    if (ok && !keep) { for (int slot = 0; slot <= 30; slot++) LittleFS.remove(slotPath(slot)); }
    taughtMask = 0; capLen = 0; teaching = ok;
    memset(slotLen, 0, sizeof slotLen);
    if (keep) scanSlots();            // teaching more: what is already stored stays
    Serial.printf("[teach] start (%s), storage %s\n", keep ? "keeping stored signals" : "from the beginning", ok ? "ready" : "FAILED");
    String have;
    for (int slot = 16; slot <= 30; slot++) if (taughtMask & (1UL << slot)) have += String(have.length() ? "," : "") + slot;
    bleSend(String("{\"type\":\"teachstart\",\"ok\":") + (ok ? "true" : "false") + ",\"have\":[" + have + "],\"on\":" +
            ((taughtMask & 2) ? "true" : "false") + ",\"off\":" + ((taughtMask & 1) ? "true" : "false") + "}");
  }
  if (pendingTeachSlot >= 0) {
    int slot = pendingTeachSlot; pendingTeachSlot = -1;
    const bool isTemp = slot >= 16 && slot <= 30;
    const char* why = "";
    const char* detail = "";
    const uint16_t heardN = capLen;
    if (!(isTemp || slot == 0 || slot == 1)) why = "slot";
    else if (!capLen) why = "none";                                            // no signal heard since the last one stored
    else if ((detail = tgcap::damageReason(capBuf, capLen)) != nullptr) why = "unclear";   // a damaged capture: press again
    // shorter or longer than this remote's other temperature signals: part of it was missed, press again now
    // (asked at once, so the family is never sent back to this temperature at the end)
    else if (isTemp && expectedTempLen(slot) && capLen != expectedTempLen(slot)) { why = "unclear"; detail = "length differs from the other temperatures"; }
    else if (isTemp && slot > 16 && (taughtMask & (1UL << (slot - 1))) &&
             loadSlot(slot - 1, rawOff) == capLen && sameFrame(rawOff, capLen, capBuf, capLen)) why = "same";   // the remote did not change
    else if (!saveSlot(slot, capBuf, capLen)) why = "storage";
    if (!detail) detail = "";
    {
      String line = String(millis() / 1000) + "s slot " + slot + ": " + (why[0] ? String("REFUSED ") + why : String("stored")) +
                    ", " + heardN + " timings" + (isTemp ? String(", expected ") + expectedTempLen(slot) : String("")) +
                    (detail[0] ? String(" (") + detail + ")" : String(""));
      teachLog[teachLogNext] = line; teachLogNext = (teachLogNext + 1) % 12;
      if (why[0] && heardN) {
        teachRefusedRaw = "";
        for (uint16_t i = 0; i < heardN && i < 260; i++) { teachRefusedRaw += String(capBuf[i]); teachRefusedRaw += ','; }
      }
    }
    if (!why[0]) {
      taughtMask |= 1UL << slot; slotLen[slot] = capLen;
      Serial.printf("[teach] slot %d stored, %u timings\n", slot, capLen);
      // A temperature saved earlier, before this remote's usual length was known, that now differs from it:
      // the app says so right away, so the family can save it again while still on this screen.
      String odd;
      const uint16_t usual = expectedTempLen(-1);
      for (int s = 16; usual && s <= 30; s++)
        if (slotLen[s] && slotLen[s] != usual) odd += String(odd.length() ? "," : "") + s;
      bleSend(String("{\"type\":\"teach\",\"slot\":") + slot + ",\"ok\":true,\"n\":" + capLen + ",\"odd\":[" + odd + "]}");
      capLen = 0;
    } else {
      Serial.printf("[teach] slot %d not stored: %s\n", slot, why);
      if (strcmp(why, "none")) capLen = 0;
      bleSend(String("{\"type\":\"teach\",\"slot\":") + slot + ",\"ok\":false,\"why\":\"" + why + "\"}");
    }
  }
  if (pendingTeachDone) {
    pendingTeachDone = false;
    scanSlots();
    // Every temperature signal of one remote has the same number of timings. One that differs from most of the
    // others was probably not heard cleanly: the app offers to teach those again (the family may also keep them).
    String odd;
    uint16_t usual = usualSlotLen();
    for (int slot = 16; slot <= 30; slot++)
      if (slotLen[slot] && slotLen[slot] != usual) odd += String(odd.length() ? "," : "") + slot;
    if (odd.length() && !pendingTeachForce) {
      Serial.printf("[teach] check these temperatures again: %s (usual length %u)\n", odd.c_str(), usual);
      bleSend(String("{\"type\":\"teachcheck\",\"temps\":[") + odd + "]}");
    } else if (taughtMask >> 16) {     // at least one temperature was taught
      teaching = false;
      taught = true; rawMode = false;
      prefs.putBool(RK("taught"), true); prefs.putBool(RK("raw"), false); prefs.putBool(RK("picked"), false);
      Serial.printf("[teach] done, slots %08lx, power %s\n", (unsigned long)taughtMask, taughtToggle ? "toggle" : "separate on/off");
      bleSend("{\"type\":\"remote\",\"code\":\"TAUGHT\"}");
    } else {
      bleSend("{\"type\":\"rawfail\"}");
    }
  }
  if (pendingUseRaw) {
    pendingUseRaw = false;
    if (useCapturedSignal()) bleSend("{\"type\":\"remote\",\"code\":\"COPIED\"}");
    else bleSend("{\"type\":\"rawfail\"}");
  }
#endif
  if (pendingTest) {
    pendingTest = false;
    tg::Outputs test{true, (uint8_t)(out.acOn ? out.setC : 24), out.fanSpeed, true, out.mode};
    sendReason = "setup test";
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
  if (lastIrHeardMs && millis() - lastIrHeardMs < 3000) return;   // the family is pressing their remote: listen first
#if defined(USE_IR) && defined(USE_BLE_SETUP)
  if (setupActive()) return;   // a sensor read stops interrupts for about 4 ms and cuts a hole in the signal being heard
#endif
  lastTry = millis();
  float c; int rh;
  if (readSensor(c, rh, 1)) { lastC = c; lastRH = rh; lastReadMs = millis(); }
}

// ---------- infrared ----------
void sendToAc(const tg::Outputs& o) {
  String why = String("reason: ") + sendReason;
  if (cmdAtMs && millis() - cmdAtMs < 10000UL) why += String(", ") + (millis() - cmdAtMs) + " ms after the app command";
  cmdAtMs = 0;
  Serial.printf("[ir] sending to the AC, %s\n", why.c_str());
  irSentAtMs = millis();
  irSentSinceTelemetry = true;
  ruleHeld = false;
#ifdef USE_IR
  if (taught) {
    String did;
    if (!o.acOn) {
      // a remote with one power signal toggles: only send it when the AC is believed to be on
      if ((taughtMask & 1) && (!taughtToggle || acPowerBelief)) { sendSlot(0); did = "power off"; }
      else did = (taughtMask & 1) ? "already off, nothing sent" : "power off was not taught, nothing sent";
    } else {
      // a send decided by the rules never carries a power signal: only the family switches the AC on or off
      if (!autoSend && !acPowerBelief && (taughtMask & 2)) { sendSlot(1); did = "power on, "; delay(400); }
      int t = nearestTaught(o.setC);
      if (t > 0 && sendSlot(t)) did += String(t) + " C" + (t != o.setC ? String(" (nearest taught to ") + o.setC + " C)" : String(""));
      else did += "no temperature taught";
    }
    if (!autoSend && acPowerBelief != o.acOn) { acPowerBelief = o.acOn; prefs.putBool(RK("acpow"), acPowerBelief); }
    Serial.printf("[ir] taught remote signal: %s (GPIO %d)\n", did.c_str(), PIN_IR_LED);
    sendLog[sendLogNext] = String(millis() / 1000) + "s taught signal: " + did + ", " + why + "; " + lastEcho;
    sendLogNext = (sendLogNext + 1) % 6;
    irSentAtMs = millis();
    blink(300);
    sendEvent("IR_SENT", String("taught remote signal: ") + did + (lastEcho.length() ? String("; ") + lastEcho : String("")) + " | " + sendReason);
    return;
  }
  if (rawMode && rawOnLen) {
    // a copied remote signal: the puck plays back exactly what the family's remote sends
    static int8_t lastRawPower = -1;
    if (lastRawPower != (int8_t)o.acOn) {   // only on a change: many remotes send one toggle signal
      Serial.printf("[ir] sending the copied remote signal for AC %s on GPIO %d\n", o.acOn ? "on" : "off", PIN_IR_LED);
      if (o.acOn) irsend.sendRaw(rawOn, rawOnLen, 38);
      else irsend.sendRaw(rawOffLen ? rawOff : rawOn, rawOffLen ? rawOffLen : rawOnLen, 38);
      lastRawPower = o.acOn;
    } else {
      Serial.println("[ir] copied remote signal: AC power unchanged, nothing sent");
    }
    blink(300);
    sendEvent("IR_SENT", String(o.acOn ? "AC on (copied remote signal)" : "AC off (copied remote signal)") + " | " + sendReason);
    return;
  }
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
  // Some brands (Hitachi, for one) have a power "toggle" signal: the library needs the AC's state before this
  // command, or every command would flip the power. So it is told what the AC was doing.
  stdAc::state_t before = s;
  before.power = acPowerBelief;
  const bool sent = irac.sendAc(s, &before);
  if (sent && acPowerBelief != s.power) {
    acPowerBelief = s.power;
#ifdef USE_BLE_SETUP
    prefs.putBool(RK("acpow"), acPowerBelief);
#endif
  }
  Serial.printf("[ir] %s %s %d C as %s on GPIO %d\n", sent ? "sent" : "NOT sent (brand not supported):",
                o.acOn ? "AC on" : "AC off", o.setC, typeToString(acProtocol).c_str(), PIN_IR_LED);
  sendLog[sendLogNext] = String(millis() / 1000) + "s " + (sent ? "sent " : "NOT sent ") + (o.acOn ? "on " : "off ") + o.setC + " C as " + typeToString(acProtocol) + ", " + why;
  sendLogNext = (sendLogNext + 1) % 6;
#else
  Serial.printf("[ir] would send: %s %dC (IR parts not connected, USE_IR off)\n", o.acOn ? "ON" : "OFF", o.setC);
#endif
  blink(300);
  sendEvent("IR_SENT", String(o.acOn ? "AC on, " : "AC off") + (o.acOn ? String(o.setC) + " C" : "") + " | " + sendReason);
}

#ifdef USE_IR
void buildBrandList() {
  brandCount = 0;
  for (decode_type_t p : BRAND_FIRST)
    if (IRac::isProtocolSupported(p)) brandList[brandCount++] = p;
  for (int t = 0; t <= (int)kLastDecodeType && brandCount < 160; t++) {
    decode_type_t p = (decode_type_t)t;
    if (!IRac::isProtocolSupported(p)) continue;
    bool seen = false;
    for (uint16_t j = 0; j < brandCount; j++) if (brandList[j] == p) { seen = true; break; }
    if (!seen) brandList[brandCount++] = p;
  }
}

// Brand search: send "AC on, cool, 24 C" in one brand's language; the family says whether the AC beeped.
void tryBrand(decode_type_t p) {
  irSentAtMs = millis();
  stdAc::state_t s{};
  s.protocol = p; s.model = -1; s.power = true; s.mode = stdAc::opmode_t::kCool; s.degrees = 24;
  s.celsius = true; s.fanspeed = stdAc::fanspeed_t::kAuto; s.swingv = stdAc::swingv_t::kAuto;
  s.swingh = stdAc::swingh_t::kOff; s.sleep = -1; s.clock = -1;
  const bool sent = irac.sendAc(s, nullptr);
  blink(200);
  Serial.println("[ir] sending to the AC, reason: brand search");
  Serial.printf("[ir] trying brand %s on GPIO %d: %s\n", typeToString(p).c_str(), PIN_IR_LED, sent ? "sent" : "NOT sent");
}

// Self-check: infrared is invisible to the eye, so the puck's own receiver confirms the IR LEDs really lit.
bool heardOwnSignal() {
  uint32_t start = millis();
  while (millis() - start < 250) {
    if (irrecv.decode(&irResults)) {
      bool ok = irResults.rawlen > 20;
      irrecv.resume();
      if (ok) { Serial.println("[ir] self-check: the receiver saw the puck's own signal, the IR LEDs work"); return true; }
    }
    delay(5);
  }
  Serial.println("[ir] self-check: the receiver did not see the puck's own signal (check the IR LEDs on GPIO 26)");
  return false;
}

// Serial command "irtest": three steps to watch on a phone camera, each printed as it runs.
void irTest() {
  irSentAtMs = millis();
  Serial.printf("[irtest] 1 of 3: GPIO %d HIGH for 2 s (plain digitalWrite), the IR LEDs glow steadily\n", PIN_IR_LED);
  pinMode(PIN_IR_LED, OUTPUT);
  digitalWrite(PIN_IR_LED, HIGH);
  delay(2000);
  digitalWrite(PIN_IR_LED, LOW);
  Serial.println("[irtest] 1 of 3 done, LEDs off");
  delay(1000);

  Serial.println("[irtest] 2 of 3: 38 kHz carrier for 2 s through IRsend, the IR LEDs glow a little dimmer");
  irsend.begin();
  irsend.enableIROut(38);
  uint32_t start = millis();
  while (millis() - start < 2000) irsend.mark(50000);
  irsend.space(0);
  digitalWrite(PIN_IR_LED, LOW);
  Serial.println("[irtest] 2 of 3 done, LEDs off");
  delay(1000);

  Serial.println("[irtest] 3 of 3: one VOLTAS frame (AC on, cool, 24 C) through IRac, a very short flicker");
  irSentAtMs = millis();
  irrecv.resume();
  stdAc::state_t s{};
  s.protocol = decode_type_t::VOLTAS; s.model = -1; s.power = true; s.mode = stdAc::opmode_t::kCool; s.degrees = 24;
  s.celsius = true; s.fanspeed = stdAc::fanspeed_t::kAuto; s.swingv = stdAc::swingv_t::kAuto;
  s.swingh = stdAc::swingh_t::kOff; s.sleep = -1; s.clock = -1;
  const bool sent = irac.sendAc(s, nullptr);
  Serial.printf("[irtest] 3 of 3 done: IRac says %s\n", sent ? "sent" : "NOT sent");
  heardOwnSignal();
  irSentAtMs = millis();
  Serial.println("[irtest] finished");
}

void testCommand(bool on, int minute, int speed, float roomC, int event);
// "test 17:00" starts a fast day at that time, "test off" ends it, "test room 30" / "test room real" sets or clears
// the SIMULATED room temperature, "test event on" / "test event off" pretends the DISCOM asked for help.
void serialTest(const String& line) {
  String a = line.substring(4); a.trim();
  if (a == "off") testCommand(false, -1, 0, NAN, -1);
  else if (a.startsWith("room")) { String v = a.substring(4); v.trim(); testCommand(true, -1, 0, v == "real" ? 0.0f : v.toFloat(), -1); }
  else if (a.startsWith("event")) testCommand(true, -1, 0, NAN, a.endsWith("on") ? 1 : 0);
  else { int c = a.indexOf(':'); testCommand(true, c > 0 ? (a.substring(0, c).toInt() * 60 + a.substring(c + 1).toInt()) % 1440 : 17 * 60, 0, NAN, -1); }
}

void readSerialCommands() {
  static String line;
  while (Serial.available()) {
    char ch = (char)Serial.read();
    if (ch == '\n' || ch == '\r') {
      line.trim(); line.toLowerCase();
      if (line == "irtest") irTest();
      else if (line.startsWith("test")) serialTest(line);
      else if (line.length()) Serial.println("[serial] commands: irtest | test 17:00 | test off | test room 30 | test room real | test event on | test event off");
      line = "";
    } else if (line.length() < 40) {
      line += ch;
    }
  }
}

String slotPath(int slot) { return (roomNo ? String("/r") + roomNo + "_" : String("/ac_")) + slot + ".bin"; }

bool saveSlot(int slot, const uint16_t* buf, uint16_t n) {
  File f = LittleFS.open(slotPath(slot), "w");
  if (!f) return false;
  size_t w = f.write((const uint8_t*)buf, n * 2);
  f.close();
  return w == (size_t)n * 2;
}

uint16_t loadSlot(int slot, uint16_t* buf) {
  File f = LittleFS.open(slotPath(slot), "r");
  if (!f) return 0;
  const size_t size = f.size();
  size_t r = 0;
  if (size >= 2 && size <= (size_t)RAW_MAX * 2) r = f.read((uint8_t*)buf, size);   // only a whole, sane file
  f.close();
  return (uint16_t)(r / 2);
}

// Two captures of the same button: the same number of timings, each within 30 % (or 180 us).
bool sameFrame(const uint16_t* a, uint16_t la, const uint16_t* b, uint16_t lb) {
  if (la != lb || !la) return false;
  for (uint16_t i = 0; i + 1 < la; i++) {       // the last gap is the pause after the signal: not compared
    int d = (int)a[i] - (int)b[i]; if (d < 0) d = -d;
    int tol = max(180, (int)a[i] * 3 / 10);
    if (d > tol) return false;
  }
  return true;
}

// After the puck sends a taught signal, its own receiver should hear it. This says whether it did, and whether what
// came back has as many pulses as what was taught: the only proof, without the AC, that the IR LEDs really sent it.
String echoOfSlot(uint16_t taughtLen) {
  uint32_t start = millis();
  while (millis() - start < 150) {
    if (irrecv.decode(&irResults)) {
      const uint16_t got = getCorrectedRawLength(&irResults);
      irrecv.resume();
      if (got < 20) continue;
      int d = (int)got - (int)taughtLen; if (d < 0) d = -d;
      return d <= 2 ? String("own receiver heard it, complete") : String("own receiver heard ") + got + " of " + taughtLen + " timings";
    }
    delay(5);
  }
  return String("own receiver heard NOTHING (IR LEDs or their wiring)");
}

// The number of timings most of the taught temperature signals have.
uint16_t usualSlotLen() {
  uint16_t best = 0; uint8_t bestCount = 0;
  for (int a = 16; a <= 30; a++) {
    if (!slotLen[a]) continue;
    uint8_t c = 0;
    for (int b = 16; b <= 30; b++) if (slotLen[b] == slotLen[a]) c++;
    if (c > bestCount) { bestCount = c; best = slotLen[a]; }
  }
  return best;
}

// The number of timings this remote's buttons have, from whatever is stored so far (0 when nothing is).
uint16_t usualTimings() {
  const uint16_t temps = usualSlotLen();
  return temps ? temps : slotLen[1] ? slotLen[1] : slotLen[0];
}

// The length a temperature signal of this remote should have: the most common length among the stored
// temperatures (leaving out `except`) and the power-on signal, once at least two agree. 0 while not known.
uint16_t expectedTempLen(int except) {
  uint16_t lens[17]; uint8_t n = 0;
  for (int s = 16; s <= 30; s++) if (s != except && slotLen[s]) lens[n++] = slotLen[s];
  if (slotLen[1]) lens[n++] = slotLen[1];
  uint16_t best = 0; uint8_t votes = 0; bool tie = false;
  for (uint8_t i = 0; i < n; i++) {
    uint8_t v = 0;
    for (uint8_t j = 0; j < n; j++) if (lens[j] == lens[i]) v++;
    if (v > votes) { best = lens[i]; votes = v; tie = false; }
    else if (v == votes && lens[i] != best) tie = true;
  }
  return votes >= 2 && !tie ? best : 0;
}

void scanSlots() {
  taughtMask = 0;
  for (int slot = 0; slot <= 30; slot++) {
    File f = LittleFS.open(slotPath(slot), "r");
    slotLen[slot] = f ? (uint16_t)(f.size() / 2) : 0;
    if (f) f.close();
    if (slotLen[slot]) taughtMask |= 1UL << slot;
  }
  taughtToggle = false;
  if ((taughtMask & 3) == 3) {
    uint16_t a = loadSlot(0, rawOn), b = loadSlot(1, rawOff);
    taughtToggle = sameFrame(rawOn, a, rawOff, b);
  }
}


bool sendSlot(int slot) {
  uint16_t n = loadSlot(slot, rawOn);
  if (!n) return false;
  irrecv.resume();                      // listen for our own signal from a clean start
  irsend.sendRaw(rawOn, n, 38);
  lastEcho = echoOfSlot(n);
  Serial.printf("[ir] slot %d sent, %u timings: %s\n", slot, n, lastEcho.c_str());
  return true;
}

// The taught temperature closest to the one wanted (a remote may stop at 17 or 18 C).
int nearestTaught(int c) {
  for (int d = 0; d <= 14; d++) {
    if (c - d >= 16 && (taughtMask & (1UL << (c - d)))) return c - d;
    if (c + d <= 30 && (taughtMask & (1UL << (c + d)))) return c + d;
  }
  return -1;
}

// Which taught button is this signal? -1 if none.
int matchTaught(const uint16_t* buf, uint16_t n) {
  for (int slot = 0; slot <= 30; slot++) {
    if (!(taughtMask & (1UL << slot))) continue;
    uint16_t m = loadSlot(slot, rawOff);
    if (sameFrame(rawOff, m, buf, n)) return slot;
  }
  return -1;
}

// Copy mode: the first press heard is "on"; a second, different press is kept as "off".
bool useCapturedSignal() {
  if (!capLen) return false;
  bool two = capPrevLen && (capPrevLen != capLen || memcmp(capPrev, capBuf, capLen * sizeof(uint16_t)));
  if (two) {
    memcpy(rawOn, capPrev, capPrevLen * 2); rawOnLen = capPrevLen;
    memcpy(rawOff, capBuf, capLen * 2); rawOffLen = capLen;
  } else {
    memcpy(rawOn, capBuf, capLen * 2); rawOnLen = capLen; rawOffLen = 0;
  }
  rawMode = true;
  prefs.putBool(RK("raw"), true);
  prefs.putBytes(RK("rawon"), rawOn, rawOnLen * 2);
  prefs.putBytes(RK("rawoff"), rawOff, rawOffLen * 2);
  Serial.printf("[ir] copied the remote: on %u, off %u timings\n", rawOnLen, rawOffLen);
  return true;
}
#endif

// The family's own remote: the TSOP hears it, IRremoteESP8266 decodes the AC state.
#ifdef USE_IR
namespace _IRrecv { extern atomic_irparams_t params; }   // the library's capture buffer, to decode a repaired signal

static uint16_t medianOf(uint16_t* v, uint16_t n) {
  if (!n) return 0;
  std::sort(v, v + n);
  return v[n / 2];
}

// IR receiver modules stretch every pulse and shorten the gap after it, more so when the remote is close.
// A short gap can vanish completely, which joins two pulses into one long one. The library then cannot read
// the signal. This measures the stretch in the signal itself, undoes it, splits joined pulses, and decodes again.
bool repairAndDecode() {
  static uint16_t src[1024], fixed[1024], sorted[512];
  const uint16_t len = irResults.rawlen;
  if (len < 60 || len > 1000) return false;
  for (uint16_t i = 0; i < len; i++) src[i] = irResults.rawbuf[i];
  // entry 0 is the gap before the signal; odd entries are pulses (marks), even entries are gaps (spaces)
  uint16_t n = 0;
  for (uint16_t i = 3; i < len; i += 2) sorted[n++ % 512] = src[i];
  const uint16_t mark = medianOf(sorted, min<uint16_t>(n, 512));
  if (!mark) return false;
  n = 0;
  for (uint16_t i = 4; i < len && n < 512; i += 2) if (src[i] < mark * 9 / 5) sorted[n++] = src[i];
  const uint16_t shortGap = n ? medianOf(sorted, n) : mark;
  int stretch = ((int)mark - (int)shortGap) / 2;      // how much each pulse grew (in capture ticks)
  stretch = constrain(stretch, 0, 150);
  const uint16_t unit = mark - stretch;                // the true pulse length
  uint16_t out = 0, splits = 0, evened = 0;
  fixed[out++] = src[0];
  for (uint16_t i = 1; i < len && out < 1000; i += 2) {
    uint16_t m = src[i];
    const bool header = i == 1 || m > mark * 6;
    // a pulse about three units long is two pulses with a vanished short gap between them
    while (!header && m > mark * 11 / 5 && out < 990) { fixed[out++] = unit; fixed[out++] = unit; m -= 2 * mark - stretch; splits++; }
    if (header) {
      fixed[out++] = m > stretch ? m - stretch : m;
      if (i + 1 < len) fixed[out++] = src[i + 1] + stretch;
      continue;
    }
    // The receiver stretches each pulse by a different amount and takes exactly that much from the gap after
    // it, so pulse + gap stays right even when each half is wrong. Give every pulse its true length and the
    // gap whatever is left of the pair: this undoes the stretch pulse by pulse, not as one average.
    const int grew = (int)m - (int)unit;
    if (grew > (int)unit / 8 || grew < -(int)unit / 8) evened++;
    fixed[out++] = unit;
    if (i + 1 < len) { const int gap = (int)src[i + 1] + grew; fixed[out++] = (uint16_t)(gap > 20 ? gap : 20); }
  }
  if (stretch < 8 && !splits && !evened) return false;   // nothing to repair
  if (_IRrecv::params.rcvstate != kIdleState || _IRrecv::params.rawlen != 0) return false;   // a new press is arriving
  gpio_intr_disable((gpio_num_t)PIN_IR_RECV);
  for (uint16_t i = 0; i < out; i++) _IRrecv::params.rawbuf[i] = fixed[i];
  _IRrecv::params.rawlen = out;
  _IRrecv::params.overflow = false;
  _IRrecv::params.rcvstate = kStopState;
  const bool ok = irrecv.decode(&irResults);           // decodes the repaired copy and starts listening again
  Serial.printf("[ir] repaired the signal (pulse stretch %d us, %u joined pulses split, %u pulses evened): %s\n", stretch * kRawTick, splits, evened,
                ok && irResults.decode_type != decode_type_t::UNKNOWN ? typeToString(irResults.decode_type).c_str() : "still not read");
  return ok;
}
#endif

void listenToRemote() {
#ifdef USE_IR
  if (!irrecv.decode(&irResults)) return;
  bool ownEcho = millis() - irSentAtMs < 1500;   // ignore our own transmission
  bool repaired = false;
#ifdef USE_BLE_SETUP
  // A taught remote is played back from what the receiver heard. Keep that signal as it arrived, before the
  // repair below: the repair is a guess made for reading the brand, and a guess must never be sent to the AC.
  static uint16_t heardRaw[RAW_MAX];
  uint16_t heardLen = 0;
  if (!ownEcho && (taught || setupActive())) {
    uint16_t* raw = resultToRawArray(&irResults);
    const uint16_t len = getCorrectedRawLength(&irResults);
    if (raw && len > 0 && len <= RAW_MAX) { memcpy(heardRaw, raw, len * sizeof(uint16_t)); heardLen = tgcap::tidyFirst(heardRaw, len, usualTimings()); }
    delete[] raw;
  }
#endif
  if (!ownEcho && !IRac::isProtocolSupported(irResults.decode_type) && irResults.rawlen > 60) repaired = repairAndDecode();
  const decode_type_t heard = irResults.decode_type;
  // A real remote frame, not a flicker from a lamp or sunlight (those decode as short UNKNOWN noise).
  const bool realFrame = heard != decode_type_t::UNKNOWN || irResults.rawlen > 60;
  const bool known = IRac::isProtocolSupported(heard);
  if (!ownEcho && realFrame) {
    const String proto = heard == decode_type_t::UNKNOWN ? String("UNKNOWN") : typeToString(heard);
    Serial.printf("[ir] heard %s, %u bits, %u timings%s\n", proto.c_str(), irResults.bits, irResults.rawlen,
                  known ? " (AC brand supported)" : " (not read as an AC brand)");
    irHeardProto = proto; irHeardKnown = known;
    lastIrHeardMs = millis();
    if (pairUntil && (int32_t)(pairUntil - millis()) > 0 && !pairHeard) { pairHeard = true; Serial.println("[pair] remote heard"); }
    urgentUntilMs = millis() + 3000;
    if (relayAtMs) relayAtMs = millis() + REMOTE_RELAY_PAUSE_MS;   // still pressing: wait for the pause
    {
      String line = String(millis() / 1000) + "s " + proto + " bits=" + irResults.bits + " timings=" + irResults.rawlen +
                    (irResults.overflow ? " OVERFLOW" : "") + (repaired ? " (repaired)" : "");
      String desc = IRAcUtils::resultAcToString(&irResults);
      if (desc.length()) line += " | " + desc;
      irLog[irLogNext] = line; irLogNext = (irLogNext + 1) % 10;
      String raw; raw.reserve(1800);
      for (uint16_t i = 1; i < irResults.rawlen && i < 320; i++) { raw += String(irResults.rawbuf[i] * kRawTick); raw += ','; }
      if (known) { irCountKnown++; irLastKnownRaw = raw; } else { irCountUnknown++; irLastUnknownRaw = raw; }
    }
    sendNow = true;   // the app shows "remote heard" within a second or two
    blink(80);
#ifdef USE_BLE_SETUP
    // During setup the app shows every signal, so the family knows the receiver works even for an unknown brand.
    if (setupActive()) bleSend(String("{\"type\":\"ir\",\"proto\":\"") + proto + "\",\"known\":" + (known ? "true" : "false") + "}");
#endif
  }
#ifdef USE_BLE_SETUP
  // A remote the library cannot read: keep its signal (the last two presses) so the puck can copy it.
  if (!ownEcho && setupActive() && realFrame && heardLen) {
    memcpy(capPrev, capBuf, capLen * sizeof(uint16_t)); capPrevLen = capLen;
    memcpy(capBuf, heardRaw, heardLen * sizeof(uint16_t)); capLen = heardLen;
  }
  // During setup the family presses their remote once: learn its AC protocol and tell the app.
  // Never while teaching or once the remote is taught: the library sometimes reads one brand as another (a
  // Hitachi press was read as EUROM), and that guess must never replace the family's own taught signals.
  if (!ownEcho && setupActive() && known && !teaching && !taught) {
    acProtocol = heard; rawMode = false; taught = false; prefs.putBool(RK("taught"), false);
    prefs.putInt(RK("acproto"), (int)acProtocol); prefs.putBool(RK("raw"), false);
    bleSend(String("{\"type\":\"remote\",\"code\":\"") + typeToString(acProtocol) + "\"}");
  }
#endif
  // A taught remote: the signal is matched against the stored buttons, so the app follows the family's remote.
  bool matched = false;
#ifdef USE_BLE_SETUP
  if (taught && !setupActive() && !ownEcho && realFrame) {
    int slot = heardLen ? matchTaught(heardRaw, heardLen) : -1;
    if (slot >= 0) {
      matched = true;
      irHeardKnown = true; irHeardProto = "your remote";
      bool power = slot >= 16 ? true : (taughtToggle ? !acPowerBelief : slot == 1);
      Serial.printf("[ir] taught remote: %s\n", slot >= 16 ? (String(slot) + " C").c_str() : (power ? "power on" : "power off"));
      if (acPowerBelief != power) { acPowerBelief = power; prefs.putBool(RK("acpow"), power); }
      if (!power) { acWanted = false; remoteOff = true; remoteSetC = -1; sendEvent("USER_OVERRIDE", "family switched the AC off"); }
      else {
        acWanted = true; remoteOff = false;
        if (slot >= 16) { pendingUserSet = (int8_t)slot; remoteSetC = pendingUserSet; sendEvent("USER_OVERRIDE", String("family remote: ") + slot + " C"); }
      }
      stepNow = true;
    }
  }
#endif
  // During setup the puck only listens: it does not act on the press and does not repeat it to the AC, because
  // its own signal would blind the receiver for the family's next press.
  bool inSetup = false;
#ifdef USE_BLE_SETUP
  inSetup = setupActive();
#endif
  stdAc::state_t st{};
  if (!matched && !inSetup && !ownEcho && IRAcUtils::decodeToState(&irResults, &st, nullptr)) {
    Serial.printf("[ir] the remote says: AC %s, %d C\n", st.power ? "on" : "off", (int)st.degrees);
    if (acPowerBelief != st.power) {
      acPowerBelief = st.power;
#ifdef USE_BLE_SETUP
      prefs.putBool(RK("acpow"), acPowerBelief);
#endif
    }
    if (!st.power) {
      acWanted = false; remoteOff = true; remoteSetC = -1;
      sendEvent("USER_OVERRIDE", "family switched the AC off");
    } else {
      acWanted = true; remoteOff = false;
      if (st.degrees >= 16 && st.degrees <= 30) { pendingUserSet = (int8_t)st.degrees; remoteSetC = pendingUserSet; }
      sendEvent("USER_OVERRIDE", String("family remote: ") + (int)st.degrees + " C");
    }
    stepNow = true;   // the app shows the family's remote change within seconds, not at the next minute
  }
  irrecv.resume();
#endif
}

// ---------- MQTT ----------
// Runs in the cloud task: only copy the message, the main loop acts on it.
void onMessage(char* topic, byte* payload, unsigned int len) {
  if (!cloudInQ || len > 1000) return;
  CloudOut m{strdup(topic), (char*)malloc(len + 1), false};
  if (!m.topic || !m.body) { free(m.topic); free(m.body); return; }
  memcpy(m.body, payload, len); m.body[len] = 0;
  if (xQueueSend(cloudInQ, &m, 0) != pdTRUE) { free(m.topic); free(m.body); }
}

void cloudMessage(const String& t, const char* payload, unsigned int len) {
  if (t == T_DR || t == T_DR_HTTPS) {
    drVia = t == T_DR ? "MQTT" : "HTTPS";
    drHeardMs = millis();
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
  // Through the cloud too, only a paired phone's signed command counts (the same check as over Wi-Fi): the cloud
  // login alone is not enough to control this puck.
  const char* why = "";
  String body;
  body.reserve(len);
  for (unsigned int i = 0; i < len; i++) body += payload[i];
  const String c = checkSigned(body, why);
  if (!c.length()) { Serial.printf("[cmd] cloud command refused: %s\n", why); return; }
  JsonDocument d;
  if (deserializeJson(d, c)) return;
  handleCommand(d, "cloud");
}

void readCloudInbox() {
  CloudOut m;
  while (cloudInQ && xQueueReceive(cloudInQ, &m, 0) == pdTRUE) {
    cloudMessage(String(m.topic), m.body, strlen(m.body));
    free(m.topic); free(m.body);
  }
}

// A command from the family app. It can arrive through the cloud (MQTT) and straight over Wi-Fi (POST /cmd);
// the app may send it both ways, so a command with the same id is only acted on once.
void handleCommand(JsonDocument& d, const char* via) {
  const char* type = d["type"] | "";
  const char* id = d["id"] | "";
  // the last few ids, not only the last one: with quick taps the cloud copy of an older tap can arrive after a newer one
  static String lastIds[8];
  static uint8_t lastIdNext = 0;
  if (id[0]) {
    for (const String& seen : lastIds) if (seen == id) return;
    lastIds[lastIdNext] = id;
    lastIdNext = (lastIdNext + 1) % 8;
  }
  cmdLog[cmdLogNext] = String(millis() / 1000) + "s " + via + " " + type + (d["setC"].is<int>() ? String(" ") + (int)d["setC"] : String(""));
  cmdLogNext = (cmdLogNext + 1) % 6;
  Serial.printf("[cmd] %s via %s\n", type, via);
  cmdAtMs = millis();
  urgentUntilMs = millis() + 3000;
  stepReason = String("app command ") + type + " via " + via;
  if (!strcmp(type, "FEEL_HOT")) {
    acWanted = true;
    int base = out.acOn ? out.setC : ctrl.wishSet();
    pendingUserSet = (int8_t)max(16, base - FEEL_HOT_DROP_C);
    sendEvent("FEEL_HOT", String("family pressed I feel hot: ") + (int)pendingUserSet + " C for 2 hours");
    stepNow = true;
  } else if (!strcmp(type, "AC")) {
    acWanted = d["on"] | acWanted;
    stepNow = true;
  } else if (!strcmp(type, "TIMER")) {
    // {inMin, on}: the family's own choice, so switching the AC on or off here is theirs, not a rule's
    const int inMin = d["inMin"] | -1;
    const uint32_t now = nowEpoch();
    if (inMin < 1 || inMin > 24 * 60 || !now) { sendEvent("TIMER", "ignored: no clock yet or a time out of range"); return; }
    acTimer = {now + (uint32_t)inMin * 60UL, (uint8_t)((d["on"] | false) ? 1 : 0)};
    prefs.putBytes("timer", &acTimer, sizeof(acTimer));
    sendEvent("TIMER", String("family set a timer: AC ") + (acTimer.on ? "on" : "off") + " in " + inMin + " min");
    sendNow = true;
  } else if (!strcmp(type, "TIMER_CANCEL")) {
    if (acTimer.at) sendEvent("TIMER", "family cancelled the timer");
    acTimer = {0, 0};
    prefs.putBytes("timer", &acTimer, sizeof(acTimer));
    sendNow = true;
  } else if (!strcmp(type, "SET")) {
    // The family chose a temperature in the app: same as their own remote, kept for 2 hours by the rules.
    int setC = d["setC"] | 0;
    if (setC >= 16 && setC <= 30) {
      acWanted = true;
      pendingUserSet = (int8_t)setC;
      sendEvent("USER_OVERRIDE", String("family app: ") + setC + " C for 2 hours");
      stepNow = true;
    }
  } else if (!strcmp(type, "FEEDBACK")) {
    // "Too cold" (+1) or "Too warm" (-1): the setting moves 1 C now, without a 2-hour hold, and the puck learns it.
    const int dir = (int)(d["dir"] | 0) > 0 ? 1 : -1;
    if (!out.acOn || testOn) { sendEvent("FEEDBACK", "ignored: the AC is off or a test is running"); return; }
    const uint8_t rh = (uint8_t)constrain(lastRH, 0, 100);
    const uint16_t m = (uint16_t)max(0, currentMinute());
    // the AC moves now; the choice is learned once the taps stop (several quick taps are one choice, like the remote)
    int8_t want = pendingChoice.on ? pendingChoice.want : -1;
    const int8_t pref = isnan(lastC) ? 0 : tg::blendOffset(learner, cloudProf, lastC, rh, m);
    nudge = ctrl.tap(dir, pref, nudge, want);
    const int target = constrain((int)ctrl.planFor(pref) + nudge, 16, 30);
    pendingChoice = {want >= 0 && !isnan(lastC) && currentMinute() >= 0, want, ctrl.baseSet(), (uint8_t)target, lastC, rh, m, millis(), true};
    sendEvent("FEEDBACK", String(dir > 0 ? "too cold" : "too warm") + ": " + target + " C now" + (pendingChoice.on ? ", learned in 10 seconds" : ""));
    stepNow = true;
  } else if (!strcmp(type, "PROFILE")) {
    // The cloud's comfort profile, brought by the family app. Checked before use; anything odd is refused.
    JsonArrayConst w = d["w"].as<JsonArrayConst>(), band = d["band"].as<JsonArrayConst>();
    const uint32_t at = d["at"] | 0;
    const int n = d["n"] | 0;
    // v 2: measured against the 24 C start. An older one was against another plan and would teach the wrong thing.
    bool ok = (d["v"] | 0) == 2 && at > 1700000000UL && n >= 1 && n <= 10000 && w.size() == 3 && band.size() == tg::CloudProfile::BANDS;
    tg::CloudProfile p; p.clear();
    for (int i = 0; ok && i < 3; i++) { const float v = w[i] | NAN; ok = !isnan(v) && fabsf(v) <= 8.0f; p.w[i] = v; }
    for (int i = 0; ok && i < tg::CloudProfile::BANDS; i++) { const float v = band[i] | NAN; ok = !isnan(v) && fabsf(v) <= 6.0f; p.band[i] = v; }
    if (!ok) { sendEvent("PROFILE", "ignored: the comfort profile was not valid"); return; }
    if (at == cloudProf.at && n == cloudProf.n) return;   // already in use
    p.at = at; p.n = (uint16_t)n;
    cloudProf = p;
    prefs.putBytes(RK("prof2"), &cloudProf, sizeof(cloudProf));
    sendEvent("PROFILE", String("comfort profile from the cloud in use: learned from ") + n + " choices");
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "ROOM")) {
    // The family picked another room in the app: this puck now uses that room's remote and learning.
    const int r = d["room"] | -1;
    if (r < 0 || r > 7) { sendEvent("ROOM", "ignored: no such room"); return; }
    if (r != roomNo) {
      switchRoom((uint8_t)r);
      sendEvent("ROOM", String("room ") + r + " in use: its own remote, AC setting and comfort learning");
    }
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "PROFILE_CLEAR")) {
    cloudProf.clear(); prefs.remove(RK("prof2"));
    sendEvent("PROFILE", "family switched off the cloud comfort profile");
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "TIME")) {
    // nothing to do: the paired phone's signed request has already set the clock if it was missing (checkSigned)
  } else if (!strcmp(type, "LEARN_RESET")) {
    learner.reset(); nudge = 0; pendingChoice.on = false;
    prefs.putBytes(RK("learn2"), &learner, sizeof(learner));
    cloudProf.clear(); prefs.remove(RK("prof2"));          // the cloud starts again from this reset too
    sendEvent("LEARN_RESET", String("family cleared what the puck learned: starts at 24 C again [r=") + roomNo + "]");
    ctrl.sendNow();                                    // the plan reaches the AC at once, not after the 5-minute gap
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "PLAN")) {
    // The family wants the plan again now, not when their 2 hours end. Their hold ends at once and the plan's
    // setting reaches the AC in this step (as a family command, so the 5-minute gap does not delay it).
    // The comfort rules themselves (tg_logic.h) are unchanged: only the hold (or the fast cooling) is ended early.
    tg::Controller& c = testOn ? testCtrl : ctrl;
    const bool hadNudge = nudge != 0;
    nudge = 0;
    if (pendingChoice.on && pendingChoice.tap) pendingChoice.on = false;   // a tap undone at once is not learned
    if (c.endHold() || hadNudge) {
      // also after a "Too cold" / "Too warm" tap: without this the 5-minute gap kept the old setting on the AC
      c.sendNow();
      sendEvent("BACK_TO_PLAN", "family asked to go back to the plan now");
    }
    stepNow = true;
  } else if (!strcmp(type, "DEMO_TIME")) {
#ifdef DEMO_MODE
    demoMinute = (uint16_t)((int)(d["minuteOfDay"] | demoMinute) % 1440);
    Serial.printf("[demo] clock set to %02u:%02u\n", demoMinute / 60, demoMinute % 60);
#endif
  } else if (!strcmp(type, "TEST")) {
    const bool on = d["on"] | true;
    testCommand(on, d["minute"].is<int>() ? (int)d["minute"] : -1, d["speed"] | 0,
                d["roomC"].is<float>() ? (float)d["roomC"] : NAN, d["event"].is<bool>() ? ((bool)d["event"] ? 1 : 0) : -1);
  } else if (!strcmp(type, "DR")) {
    // The DISCOM grid help request, passed on at once by the paired phone (signed) when MQTT is blocked here:
    // the same as the MQTT message, without waiting for the puck's own once-a-minute check.
    const uint32_t s = d["start"] | 0, e = d["end"] | 0;
    if (e < s || e - s > 12UL * 3600UL) { sendEvent("EVENT_REPLY", "ignored: grid request out of range"); return; }
    dr.active = d["active"] | false; dr.start = s; dr.end = e;
    drVia = "APP"; drHeardMs = millis();
    Serial.printf("[dr] from the app: active=%d start=%u end=%u\n", dr.active, dr.start, dr.end);
    stepNow = true;
  } else if (!strcmp(type, "EVENT_REPLY")) {
    bool accept = d["accept"] | true;
    optedOutStart = accept ? 0 : dr.start;
    // "Help" is their newest choice: the AC helps at once, also when a 2-hour setting or a tap was still running
    if (accept && !testOn && dr.active && currentMinute() >= 0 && ctrl.helpWindow((uint16_t)currentMinute())) {
      if (ctrl.endHold() || nudge) { nudge = 0; ctrl.sendNow(); }
      if (pendingChoice.on && pendingChoice.tap) pendingChoice.on = false;
    }
    stepNow = true;
    sendEvent("EVENT_REPLY", accept ? "family accepted the DISCOM request" : "family said not today");
  }
}

// Starts, changes or ends TEST mode. minute -1 = keep the test clock, roomC NAN = keep, 0 = use the real sensor,
// event -1 = keep. Ending a test starts the real rules afresh, so the AC is told the real setting again.
void testCommand(bool on, int minute, int speed, float roomC, int event) {
  if (!on) {
    if (!testOn) return;
    sendEvent("TEST_END", "fast day ended, back to the real clock");
    testOn = false; testEvent = false; testRoomC = NAN;
    ctrl = tg::Controller(DEVICE_NUM);
    prevMode = tg::OFF; prevEvent = false;
    stepReason = "test ended: the real setting again";
    stepNow = true; sendNow = true;
    return;
  }
  if (!testOn) {
    testOn = true; testSteps = 0; testStartedMs = millis();
    testCtrl = tg::Controller(DEVICE_NUM);
    testMinute = 17 * 60; testEvent = false; testRoomC = NAN;
    if (minute < 0) minute = 17 * 60;
    sendEvent("TEST_START", "fast day on the real AC: one real minute is one hour");
  }
  if (minute >= 0) testMinute = (uint16_t)(minute % 1440);
  if (speed >= 1 && speed <= 240) testStepMs = 60000UL / (uint32_t)speed;
  if (!isnan(roomC)) testRoomC = (roomC >= 10 && roomC <= 45) ? roomC : NAN;
  if (event >= 0) testEvent = event == 1;
  Serial.printf("[test] clock %02u:%02u, room %s, DISCOM request %s\n", testMinute / 60, testMinute % 60,
                isnan(testRoomC) ? "real sensor" : (String("SIMULATED ") + String(testRoomC, 1) + " C").c_str(), testEvent ? "on" : "off");
  sendNow = true;
}

void ensureMqtt() {
  // retry every 5 s at first; after 3 failures every 15 s, because a failed secure connection blocks for seconds
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED || millis() - lastMqttTry < (mqttFails < 3 ? 5000UL : 15000UL)) return;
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
    cloudUp = true;
    sendNow = true;                   // the first reading goes out at once, right behind "online"
    mqttFails = 0;
    Serial.printf("[mqtt] connected, %lu s after power-on\n", millis() / 1000UL);
    if (!bootSent) { bootSent = true; sendEvent("BOOT", String("firmware ") + FW_VERSION + ", " + SENSOR_NAME); }
  } else {
    if (mqttFails < 250) mqttFails++;
    char tlsError[100] = "";
    mqttNet.lastError(tlsError, sizeof tlsError);
    IPAddress hostIp;
    const bool named = WiFi.hostByName(MQTT_HOST, hostIp) == 1 && hostIp != IPAddress(0, 0, 0, 0);
    snprintf(mqttLastError, sizeof mqttLastError, "state %d%s%s, largest block %u, cloud name lookup %s %s", mqtt.state(),
             tlsError[0] ? ", TLS: " : "", tlsError, (unsigned)ESP.getMaxAllocHeap(), named ? "ok" : "FAILED",
             named ? hostIp.toString().c_str() : "");
    Serial.printf("[mqtt] connect failed, state %d, free heap %u, largest block %u%s%s\n", mqtt.state(),
                  ESP.getFreeHeap(), ESP.getMaxAllocHeap(), tlsError[0] ? ", TLS: " : "", tlsError);
    static bool probed = false;
    if (!probed) { probed = true; tlsProbe("mqtt", MQTT_HOST, MQTT_PORT, MQTT_ROOT_CA); }
  }
}

// DISCOM grid help request over HTTPS (port 443), only while MQTT is not connected: some networks block the MQTT
// ports. Asked once a minute; a change goes to the main loop like an MQTT message (cloudMessage, T_DR_HTTPS).
void pollDrOverHttps() {
  static uint32_t lastAsk = 0;
  static String lastBody = "-";
  if (cloudUp || (lastAsk && millis() - lastAsk < 60000UL)) return;
  lastAsk = millis();
  lendWebMem();
  String url = API_TELEMETRY_URL;
  const int at = url.indexOf("/api/");
  if (at < 0) return;
  url = url.substring(0, at) + "/api/dr?feeder=" + FEEDER_ID;
  WiFiClientSecure net;
  net.setCACert(HTTPS_ROOT_CA);   // Vercel
  HTTPClient http;
  http.setTimeout(6000);
  if (!http.begin(net, url)) return;
  const int code = http.GET();
  String body;
  if (code == 200) {
    JsonDocument d;
    if (!deserializeJson(d, http.getString())) {
      JsonVariantConst r = d["dr"];
      if (r.isNull()) body = "";
      else {
        JsonDocument o;
        o["active"] = r["active"] | false; o["start"] = r["start"] | 0; o["end"] = r["end"] | 0;
        serializeJson(o, body);
      }
      if (body != lastBody) {
        lastBody = body;
        CloudOut m{strdup(T_DR_HTTPS), strdup(body.c_str()), false};
        if (!m.topic || !m.body || xQueueSend(cloudInQ, &m, 0) != pdTRUE) { free(m.topic); free(m.body); }
      }
    }
  } else {
    Serial.printf("[dr] website request check failed: HTTP %d\n", code);
  }
  http.end();
}

// Saves one row on the website. If there is no memory for a second secure connection after all, MQTT is closed for the few
// seconds this takes and opens again right after, at most once a minute.
// An event that could not be saved goes back to the front and is tried again: what the family did is not dropped. A reading
// is not: the next one is a minute away. The family's answer to the DISCOM does not wait for the minute to pass.
uint32_t keptMs = 0, keptWait = 0;              // no web posts until keptWait ms after keptMs
bool postsWait() { return millis() - keptMs < keptWait; }
void keepEvent(const String& body, uint32_t wait) {
  CloudOut m{nullptr, strdup(body.c_str()), false};
  if (!m.body || xQueueSendToFront(cloudPostQ, &m, 0) != pdTRUE) free(m.body);
  keptMs = millis(); keptWait = wait;
}
bool isEventRow(const String& body) { return body.indexOf("\"kind\":\"event\"") >= 0; }

void saveOrKeep(const String& body) {
  if ((postJson(body) && webLastCode < 500) || !isEventRow(body)) return;
  keepEvent(body, 5000);
}

void saveOnWebsite(const String& body) {
  static uint32_t lastPause = 0;
  const bool answer = body.indexOf("EVENT_REPLY") >= 0;
  const bool noRoom = cloudUp && !webMem[0];     // a second secure connection cannot open: do not lose time trying
  lendWebMem();
  if (!cloudUp) { saveOrKeep(body); return; }
  if (!noRoom && postJson(body) && (webLastCode < 500 || !isEventRow(body))) { keepWebMem(); return; }
  if (answer || !lastPause || millis() - lastPause > 60000UL) {
    lastPause = millis();
    Serial.println("[http] MQTT closed for a moment to save on the website");
    CloudOut o;                                  // what is waiting to be published goes first
    while (xQueueReceive(cloudOutQ, &o, 0) == pdTRUE) { mqtt.publish(o.topic, o.body, o.retain); free(o.topic); free(o.body); }
    vTaskDelay(pdMS_TO_TICKS(60));
    mqtt.disconnect();
    mqttNet.stop();
    cloudUp = false;
    saveOrKeep(body);
    CloudOut m;
    for (int n = uxQueueMessagesWaiting(cloudPostQ); n > 0 && !postsWait(); n--) {
      if (xQueueReceive(cloudPostQ, &m, 0) != pdTRUE) break;
      saveOrKeep(String(m.body));
      free(m.topic); free(m.body);
    }
    lastMqttTry = millis() - 20000UL;            // connect again at once
  } else if (isEventRow(body)) {                 // MQTT was closed less than a minute ago: this event waits its turn
    keepEvent(body, 2000);
  }
  if (cloudUp) keepWebMem();
}

// The cloud task: keeps the secure MQTT connection, publishes, and sends the web posts. It may block for seconds
// when the internet is slow or missing; nothing else waits for it.
void cloudTask(void*) {
  for (;;) {
    bool ready = WiFi.status() == WL_CONNECTED;
#ifdef USE_BLE_SETUP
    if (bleOn) ready = false;         // not enough memory for TLS until Bluetooth setup is off
#endif
    if (!ready) {
      lendWebMem();
      if (cloudUp) { mqtt.disconnect(); cloudUp = false; }
      CloudOut m;                     // MQTT messages are only useful live: drop them; web posts wait
      while (xQueueReceive(cloudOutQ, &m, 0) == pdTRUE) { free(m.topic); free(m.body); }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }
    if (!mqtt.connected()) {          // set aside first; after a failed try MQTT gets all the memory
      if (mqttFails) lendWebMem(); else keepWebMem();
    }
    ensureMqtt();
    cloudUp = mqtt.loop();
    cloudState = mqtt.state();
    CloudOut m;
    while (xQueueReceive(cloudOutQ, &m, 0) == pdTRUE) {
      if (cloudUp) mqtt.publish(m.topic, m.body, m.retain);
      free(m.topic); free(m.body);
    }
    pollDrOverHttps();
    if (!postsWait() && xQueueReceive(cloudPostQ, &m, 0) == pdTRUE) {
      String body(m.body);
      free(m.topic); free(m.body);
      saveOnWebsite(body);
    }
    vTaskDelay(pdMS_TO_TICKS(20));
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
  if (testOn) {
    d["test"] = true;
    d["testEvent"] = testEvent;
    if (!isnan(testRoomC)) d["simC"] = testRoomC;   // SIMULATED, only for the rules in a test; roomC above stays the real reading
  }
  if (ruleHeld) d["held"] = true;                   // a rule change is waiting: the puck is not sure the AC is on
  // personal comfort: what was learned (C against the 24 C start, minus = cooler) and from how many choices
  d["learnN"] = learner.examples();
  if ((learner.examples() || cloudProf.valid()) && !isnan(lastC) && currentMinute() >= 0)
    d["learnC"] = tg::blendOffset(learner, cloudProf, lastC, (uint8_t)constrain(lastRH, 0, 100), (uint16_t)currentMinute());
  if (cloudProf.valid()) { d["profAt"] = cloudProf.at; d["profN"] = cloudProf.n; }   // the cloud profile in use
  if (nudge) d["nudge"] = nudge;
  d["wish"] = (testOn ? testCtrl : ctrl).wishSet();     // the family's own temperature now; the plan moves around it
  if (acTimer.at) { d["timerAt"] = acTimer.at; d["timerOn"] = acTimer.on == 1; }   // the family's timer, puck time
  // where a tap can change nothing: 1 = no cooler (already the coldest, or cooling fast), 2 = no warmer
  if (out.acOn && !testOn) {
    const int lim = out.setC <= 16 || out.mode == tg::COOL_FAST ? 1 : out.setC >= 30 ? 2 : 0;
    if (lim) d["lim"] = lim;
  }
#ifdef USE_IR
  if (taught) {
    // the settings the rules can choose for this family: any of those not taught is listed so the app can ask for it
    const int wish = ctrl.wishSet();
    JsonArray miss = d["teach"].to<JsonArray>();
    for (int c = max(16, wish - 1); c <= max(wish + 1, min(wish + 3, 27)); c++) if (!(taughtMask & (1UL << c))) miss.add(c);
  }
#endif
  d["ip"] = WiFi.localIP().toString();
  d["ssid"] = WiFi.SSID();                          // so adding a room can offer to keep this Wi-Fi
  d["room"] = roomNo;
  d["cloud"] = (bool)cloudUp;
  if (irHeardProto.length()) { d["irHeard"] = irHeardProto; d["irKnown"] = irHeardKnown; irHeardProto = ""; }
  irSentSinceTelemetry = false;
  String s; serializeJson(d, s);
  lastTelemetryJson = s; lastTelemetryJsonMs = millis();
  // retained: an app that opens gets the latest reading at once instead of waiting for the next one
  cloudPublish(T_TELEMETRY, s, true);
  if (!testOn && (millis() - lastPostMs >= HTTP_POST_MS || lastPostMs == 0)) {
    lastPostMs = millis();
    d["deviceId"] = DEVICE_ID;
    String p; serializeJson(d, p);
    queuePost(p);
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
// Why the rules chose this setting, in plain words, for the log of every automatic send.
String ruleWhy(tg::Mode m, tg::Mode before) {
  String w;
  if (before == tg::USER_HOLD && m != tg::USER_HOLD) w = "your 2-hour setting ended, ";
  switch (m) {
    case tg::PEAK: return w + "evening peak (7 to 11 PM): 2 C above your temperature, never above 26 C";
    case tg::EVENT: return w + "you are helping the grid: 3 C above your temperature, never above 27 C";
    case tg::COMFORT_GUARD: return w + "comfort first: the room stayed too warm for 10 minutes";
    case tg::NORMAL: return w + (before == tg::COOL_FAST ? "the room is cool now, holding your temperature" : "holding your temperature");
    default: return w + tg::modeName(m);
  }
}

void stepMinute(bool quick = false, bool extra = false) {
  float c; int rh;
  static bool sensorOk = true;
  // a step asked for by the family (remote or app) uses the reading from the last few seconds: no waiting on the sensor
  bool listening = false;
#if defined(USE_IR) && defined(USE_BLE_SETUP)
  listening = setupActive() && !isnan(lastC);   // setup is listening to the remote: use the last reading, do not read now
#endif
  if (testOn) listening = !isnan(lastC);   // a fast test step never waits on the sensor: it is read every 2 s anyway
  if (listening || (quick && !isnan(lastC) && millis() - lastReadMs < 15000UL)) {
  } else if (readSensor(c, rh, quick ? 1 : 3)) {   // a command from the family never waits for sensor retries
    lastC = c; lastRH = rh; lastReadMs = millis();
    if (!sensorOk) { sensorOk = true; sendEvent("SENSOR_OK", String(SENSOR_NAME) + " reading again"); }
  } else if (!quick) {
    Serial.println("[sensor] read failed, nothing invented");
    if (sensorOk) { sensorOk = false; sendEvent("SENSOR_ERROR", String(SENSOR_NAME) + " not answering, check the wiring"); }
  }

  int minute = currentMinute();
  float roomC = lastC;
  if (minute < 0 || isnan(lastC) || millis() - lastReadMs > 300000UL) {   // no clock (no internet yet) or no recent reading
    // The rules cannot run on their own without the time and the room temperature. But a command from the family
    // (app or remote) must still reach the AC at once: it is carried out as it is, and nothing else is decided.
    if (!quick) return;
    if (minute < 0) minute = 12 * 60;
    if (isnan(lastC) || millis() - lastReadMs > 300000UL) roomC = 26;
    Serial.println("[rules] no clock or no room reading yet: carrying out the family's command only");
  }
#ifdef USE_IR
  // A taught remote can only send the temperatures it was taught: the nearest one is used and shown, never a false one.
  if (taught && pendingUserSet >= 16) { int t = nearestTaught(pendingUserSet); if (t > 0) pendingUserSet = (int8_t)t; }
#endif

  bool eventSignal = dr.active && dr.start != optedOutStart;
#ifndef DEMO_MODE
  uint32_t n = nowEpoch();
  eventSignal = eventSignal && n >= dr.start && n < dr.end;
#endif
  if (testOn) {
    eventSignal = testEvent;                         // the test's own pretend request
    if (!isnan(testRoomC)) roomC = testRoomC;        // SIMULATED room, for the rules only
  }

  // Grid help started, ended, or the family answered it: the AC is told at once, not after the 5-minute gap.
  static bool lastEventSignal = false;
  if (!testOn && eventSignal != lastEventSignal) { lastEventSignal = eventSignal; ctrl.sendNow(); }

  // This family's learned preference (never in a TEST: the quick demo shows a new home), plus a "Too cold" /
  // "Too warm" tap. Learned from the real room only, never from a simulated one.
  const uint8_t rhNow = (uint8_t)constrain(lastRH, 0, 100);
  const int8_t pref = !testOn && !isnan(lastC) ? tg::blendOffset(learner, cloudProf, lastC, rhNow, (uint16_t)minute) : 0;
  const int8_t userChoice = pendingUserSet;
  const bool fromRemote = userChoice >= 16 && remoteSetC >= 16;
  tg::Controller& rules = testOn ? testCtrl : ctrl;
  out = rules.step(tg::Inputs{roomC, rhNow, acWanted, userChoice, eventSignal, (uint16_t)minute, pref,
                              (int8_t)(testOn ? 0 : nudge), fromRemote}, extra);
  pendingUserSet = -1;
  if (!testOn && rules.nudgeOver()) nudge = 0;       // the plan has moved on, for example from normal hours to the peak
  // The family chose a temperature: what it says about their own temperature is learned. Several presses in a row (the
  // remote's up button pressed three times) count as one choice: it is learned 10 s after the last press.
  if (!testOn && userChoice >= 16) {
    nudge = 0;
    if (rules.lessonC() < 0 && out.mode == tg::USER_HOLD) pendingChoice.atMs = millis();   // 16, then 17: still the same wish
    else pendingChoice = {rules.lessonC() >= 0 && !isnan(lastC) && out.acOn, rules.lessonC(), rules.baseSet(), out.setC, lastC, rhNow, (uint16_t)minute, millis(), false};
  }
  // TEST mode with a simulated room: it cools while the AC cools fast, so the whole "cool me fast" can be watched
  if (testOn && !extra && !isnan(testRoomC) && out.mode == tg::COOL_FAST) testRoomC -= 0.4f;
  const bool automatic = !quick;                     // nobody pressed anything: the rules decided this
  // The family's own remote already told the AC: sending the same setting again would only talk over their next press.
  // The rules may also answer with another setting (their remote still shows 16 C, the puck holds 24 C): the same wait.
  const bool sameAsRemote = (remoteOff && !out.acOn) || (remoteSetC >= 16 && out.acOn);
  remoteSetC = -1; remoteOff = false;
  // The family's remote was heard. The puck repeats that setting to the AC once they stop pressing, so the AC and
  // the app always agree even if the remote was not pointing at the AC. It waits for the pause so that its own
  // signal never talks over the next press.
  if (out.sendIr && sameAsRemote) {
    relayAtMs = millis() + REMOTE_RELAY_PAUSE_MS;
    Serial.printf("[ir] heard the family's remote (%s %d C), will send it to the AC after they stop pressing\n", out.acOn ? "on" : "off", out.setC);
  } else if (out.sendIr && automatic && !acPowerBelief) {
    // The rules never switch the AC on, and a temperature signal sent to an AC that may be off could do that.
    // So nothing is sent until the family switches the AC on; the app says why.
    ruleHeld = true;
    sendEvent("RULE_HELD", String("wanted ") + out.setC + " C (" + ruleWhy(out.mode, prevMode) + ") but the puck is not sure the AC is on: nothing sent");
  } else if (out.sendIr) {
    relayAtMs = 0;
    sendReason = !automatic && stepReason.length() ? stepReason : String("automatic: ") + ruleWhy(out.mode, prevMode);
    autoSend = automatic;
    sendToAc(out);
    autoSend = false;
  } else if (ruleHeld && out.acOn && acPowerBelief) {
    sendReason = String("automatic, sent now that the AC is on: ") + ruleWhy(out.mode, prevMode);
    autoSend = true;
    sendToAc(out);
    autoSend = false;
  }
  if (!out.acOn) ruleHeld = false;
  stepReason = "";

  if (out.mode != prevMode) {
    if (out.mode == tg::COMFORT_GUARD) sendEvent("COMFORT_GUARD", String("room too warm for 10 min, AC to ") + out.setC + " C");
    if (out.mode == tg::COOL_FAST) sendEvent("COOL_FAST", String("cooling fast at ") + out.setC + " C until the room is " + rules.wishSet() + " C");
    if (prevMode == tg::COOL_FAST && out.acOn) sendEvent("COOL_DONE", String("room ") + String(roomC, 1) + " C" + (testOn && !isnan(testRoomC) ? " (SIMULATED)" : "") + ", AC to " + out.setC + " C");
    if (out.mode == tg::USER_HOLD && prevMode != tg::USER_HOLD) sendEvent("USER_OVERRIDE", String("family setting ") + out.setC + " C held for 2 hours");
  }
  bool inEvent = out.mode == tg::EVENT;
  if (inEvent != prevEvent) sendEvent(inEvent ? "EVENT_START" : "EVENT_END", inEvent ? String("DISCOM help: AC at ") + out.setC + " C" : String("DISCOM help ended"));
  prevMode = out.mode;
  prevEvent = inEvent;

#if PIN_FAN_OUT >= 0
  analogWrite(PIN_FAN_OUT, out.fanSpeed == 0 ? 0 : (out.fanSpeed == 1 ? 80 : 255));
#endif
  static tg::Mode printedMode = tg::OFF;
  if (!testOn || out.sendIr || out.mode != printedMode || minute % 15 == 0)   // a fast test prints changes and each quarter hour
    Serial.printf("%s%02d:%02d %-12s room=%.1fC%s rh=%d%% ac=%s set=%dC fan=%d%s\n", testOn ? "TEST " : "", minute / 60, minute % 60,
                  tg::modeName(out.mode), lastC, testOn && !isnan(testRoomC) ? (String(" (rules use SIMULATED ") + String(testRoomC, 1) + "C)").c_str() : "",
                  lastRH, out.acOn ? "on" : "off", out.setC, out.fanSpeed, out.sendIr ? " <IR>" : "");
  printedMode = out.mode;
#ifdef USE_OLED
  draw();
#endif
}

// Loads the settings of the room in use (roomNo): comfort learning, the cloud profile and the AC remote.
// One puck, many rooms: each room keeps what its own AC was doing (on or off, the setting, the family's 2-hour
// choice), so switching rooms and back shows that room's own setting again. Nothing is sent to the AC for a switch.
struct RoomState {
  tg::Controller::Saved c;
  bool acWanted = false;
  uint32_t at = 0;   // when it was left (unix seconds, 0 if the clock was not set): the 2-hour choice keeps counting
};

void switchRoom(uint8_t r) {
  RoomState leaving;
  leaving.c = ctrl.save(); leaving.acWanted = acWanted; leaving.at = nowEpoch();
  prefs.putBytes(RK("acst"), &leaving, sizeof(leaving));
  roomNo = r;
  prefs.putUChar("room", roomNo);
  loadRoom();
  RoomState back;   // a room never used before: its AC is taken as off until the family switches it on
  if (prefs.getBytesLength(RK("acst")) == sizeof(back)) prefs.getBytes(RK("acst"), &back, sizeof(back));
  else back.acWanted = acPowerBelief;
  const uint32_t now = nowEpoch();
  if (back.at && now > back.at) {
    const uint32_t away = (now - back.at) / 60;
    back.c.holdLeftMin = away >= back.c.holdLeftMin ? 0 : (uint16_t)(back.c.holdLeftMin - away);
    back.c.fastLeftMin = away >= back.c.fastLeftMin ? 0 : (uint16_t)(back.c.fastLeftMin - away);
  }
  ctrl.restore(back.c);
  acWanted = back.acWanted;
  pendingUserSet = -1; remoteSetC = -1; remoteOff = false; relayAtMs = 0;   // a press heard for the old room stays there
  out.acOn = back.c.lastOn; out.setC = back.c.lastSet; out.fanSpeed = back.c.lastFan; out.sendIr = false;
  out.mode = !back.c.lastOn ? tg::OFF : back.c.fastLeftMin ? tg::COOL_FAST : back.c.holdLeftMin ? tg::USER_HOLD : tg::NORMAL;
  Serial.printf("[room] room %d in use: AC %s, %d C\n", r, out.acOn ? "on" : "off", (int)out.setC);
}

void loadRoom() {
  learner.reset(); nudge = 0; pendingChoice.on = false;
  cloudProf.clear();
  // learned by firmware before 1.1 against the old 27 / 28 C plan: no longer true, cleared
  if (prefs.isKey(RK("learn"))) prefs.remove(RK("learn"));
  if (prefs.isKey(RK("prof"))) prefs.remove(RK("prof"));
  if (prefs.getBytesLength(RK("learn2")) == sizeof(learner)) prefs.getBytes(RK("learn2"), &learner, sizeof(learner));
  if (prefs.getBytesLength(RK("prof2")) == sizeof(cloudProf)) prefs.getBytes(RK("prof2"), &cloudProf, sizeof(cloudProf));
  if (!cloudProf.valid()) cloudProf.clear();
#ifdef USE_IR
  taught = false; taughtToggle = false; rawMode = false; teaching = false; capLen = 0; capPrevLen = 0;
  taughtMask = 0; memset(slotLen, 0, sizeof slotLen);
  acProtocol = (decode_type_t)prefs.getInt(RK("acproto"), (int)AC_PROTOCOL);
  acPowerBelief = prefs.getBool(RK("acpow"), false);
  taught = prefs.getBool(RK("taught"), false);
  // A taught remote lost only by a misread brand (older firmware): its signals are still stored, so use them again.
  if (!taught && !prefs.getBool(RK("picked"), false) && LittleFS.begin(true)) {
    scanSlots();
    if (taughtMask >> 16) {
      taught = true; rawMode = false; prefs.putBool(RK("taught"), true); prefs.putBool(RK("raw"), false);
      Serial.println("[teach] taught remote found in storage: using it again");
    }
  }
  if (taught) { if (LittleFS.begin(true)) scanSlots(); else taught = false; }
  rawMode = prefs.getBool(RK("raw"), false);
  if (rawMode) {
    rawOnLen = prefs.getBytes(RK("rawon"), rawOn, sizeof rawOn) / 2;
    rawOffLen = prefs.getBytes(RK("rawoff"), rawOff, sizeof rawOff) / 2;
    if (!rawOnLen) rawMode = false;
  }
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
  irrecv.setTolerance(kTolerance + 15);   // cheap remotes and TSOPs drift; a wider window reads more brands
  irrecv.setUnknownThreshold(12);
  irrecv.enableIRIn();
  irsend.begin();
  buildBrandList();
#endif

  WiFi.mode(WIFI_STA);
#ifdef USE_BLE_SETUP
  WiFi.onEvent([](WiFiEvent_t, WiFiEventInfo_t info) { wifiLostReason = info.wifi_sta_disconnected.reason; },
               ARDUINO_EVENT_WIFI_STA_DISCONNECTED);
  pinMode(0, INPUT_PULLUP);
  prefs.begin("thandagrid", false);
  loadLocalKey();
  roomNo = prefs.getUChar("room", 0); if (roomNo > 7) roomNo = 0;
  if (prefs.getBytesLength("timer") == sizeof(acTimer)) prefs.getBytes("timer", &acTimer, sizeof(acTimer));
  String ssid = prefs.getString("ssid", WIFI_SSID);   // details from Bluetooth setup win over secrets.h
  String pass = prefs.getString("pass", WIFI_PASSWORD);
  WiFi.begin(ssid.c_str(), pass.c_str());
  loadRoom();
  setupBle();
#else
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
#endif
  configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
  mqttNet.setCACert(MQTT_ROOT_CA);   // EMQX Cloud, port 8883
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1024);   // a signed command is longer than the command alone
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(6);
  mqttNet.setHandshakeTimeout(8);    // seconds: an unreachable broker must not freeze the puck for long
  mqtt.setCallback(onMessage);
  cloudOutQ = xQueueCreate(8, sizeof(CloudOut));
  cloudPostQ = xQueueCreate(12, sizeof(CloudOut));
  cloudInQ = xQueueCreate(6, sizeof(CloudOut));
  Serial.printf("11 PM spread slot: +%u min\n", ctrl.spreadSlot());
}

String localKeyHex() {
  static const char* hx = "0123456789abcdef";
  String s; s.reserve(32);
  for (int i = 0; i < 16; i++) { s += hx[localKey[i] >> 4]; s += hx[localKey[i] & 15]; }
  return s;
}

void loadLocalKey() {
  if (prefs.getBytesLength("lkey") == sizeof(localKey)) prefs.getBytes("lkey", localKey, sizeof(localKey));
  else { esp_fill_random(localKey, sizeof(localKey)); prefs.putBytes("lkey", localKey, sizeof(localKey)); }
  localKeyOk = true;
}

static int hexVal(char c) { return c >= '0' && c <= '9' ? c - '0' : c >= 'a' && c <= 'f' ? c - 'a' + 10 : c >= 'A' && c <= 'F' ? c - 'A' + 10 : -1; }

/**
 * A request over Wi-Fi is {"c": "<the command JSON>", "s": "<HMAC-SHA256 of c with the pairing key, hex>"}, and the
 * command carries "ts" (unix seconds). Returns the command text when the signature is right and the time is close
 * to the puck's (a copied old request is refused); "" otherwise.
 */
String checkSigned(const String& body, const char*& why) {
  why = "not paired: set up this phone with the puck over Bluetooth";
  if (!localKeyOk) return "";
  JsonDocument outer;
  if (deserializeJson(outer, body)) { why = "not JSON"; return ""; }
  const char* c = outer["c"] | (const char*)nullptr;
  const char* sig = outer["s"] | "";
  if (!c || strlen(sig) != 64) return "";
  uint8_t mac[32];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), localKey, sizeof(localKey), (const uint8_t*)c, strlen(c), mac);
  uint8_t diff = 0;
  for (int i = 0; i < 32; i++) {
    const int hi = hexVal(sig[2 * i]), lo = hexVal(sig[2 * i + 1]);
    if (hi < 0 || lo < 0) return "";
    diff |= (uint8_t)((hi << 4) | lo) ^ mac[i];
  }
  if (diff) { why = "wrong signature"; return ""; }
  JsonDocument d;
  if (deserializeJson(d, c)) { why = "not JSON"; return ""; }
  const uint32_t ts = d["ts"] | 0, now = nowEpoch();
  if (now && (ts == 0 || (ts > now ? ts - now : now - ts) > 300)) { why = "too old or the phone clock is wrong"; return ""; }
  // No clock yet (the time servers cannot be reached on this Wi-Fi): take it from the paired phone's signed request,
  // so the comfort rules, Too cold / Too warm and the cloud work. The internet time still wins when it arrives.
  if (!now && ts > 1700000000UL) {
    struct timeval tv = {(time_t)ts, 0};
    settimeofday(&tv, nullptr);
    Serial.println("[time] clock set from the paired phone");
  }
  return String(c);
}

void refuseLocal(const char* why) {
  JsonDocument r; r["ok"] = false; r["error"] = why;
  String t; serializeJson(r, t);
  localServer.send(401, "application/json", t);
}

void serveLocal() {
  if (!localServerUp) {
    if (WiFi.status() != WL_CONNECTED) return;
    // read-only: the latest reading, the same JSON as the MQTT telemetry; commands still go through the cloud
    localServer.on("/t", HTTP_GET, []() {
      localServer.sendHeader("Access-Control-Allow-Origin", "*");
      localServer.sendHeader("Cache-Control", "no-store");
      if (!lastTelemetryJson.length() || millis() - lastTelemetryJsonMs > 10000UL) {
        localServer.send(503, "application/json", "{\"error\":\"no fresh reading\"}");
        return;
      }
      localServer.send(200, "application/json", lastTelemetryJson);
    });
    // read-only diagnostics: what the receiver heard, to see why a remote press was or was not read
    localServer.on("/ir", HTTP_GET, []() {
      String t = String("fw ") + FW_VERSION + ", AC brand in use: ";
#ifdef USE_IR
      t += taught ? String("taught remote, slots ") + String((unsigned long)taughtMask, HEX) + (taughtToggle ? " (one power button)" : "")
                  : rawMode ? String("copied remote signal") : typeToString(acProtocol);
#endif
      t += String("\ncloud (MQTT): ") + (cloudUp ? "connected" : "NOT connected") + " (state " + (int)cloudState + "), uptime " + millis() / 1000 + "s" +
           (mqttLastError[0] ? String("\nlast cloud failure: ") + mqttLastError : String("")) +
           "\ngrid request: " + (drHeardMs ? (dr.active ? String("ACTIVE, start ") + dr.start + ", end " + dr.end : String("none")) +
           ", came by " + drVia + ", " + (millis() - drHeardMs) / 1000 + " s ago" : String("nothing heard yet"));
      t += String("\nsaved on the website: ") + webSaved + ", failed: " + webFailed + ", last answer " + webLastCode + (webMem[0] ? ", memory set aside" : ", no memory set aside");
      t += String("\nmemory free ") + ESP.getFreeHeap() + ", largest block " + ESP.getMaxAllocHeap() + ", clock " + (timeKnown() ? "set" : "NOT set") + ", Wi-Fi signal " + WiFi.RSSI() + " dBm";
      t += String("\ncloud task: ") + (cloudTaskHandle ? String("running, least stack left ") + (unsigned)uxTaskGetStackHighWaterMark(cloudTaskHandle) + " bytes" : String("not started (Bluetooth setup is on)"));
      t += String("\nlast restart reason: ") + (int)esp_reset_reason() + " (1 power-on, 3 software, 4 crash, 5/6/7 watchdog, 9 brown-out)";
      t += String("\nAC believed ") + (acPowerBelief ? "on" : "off");
#ifdef USE_IR
      if (taught) {
        t += "\ntaught signals (slot:timings, 0 = off, 1 = on, 16..30 = temperature):";
        for (int slot = 0; slot <= 30; slot++) if (slotLen[slot]) t += String(" ") + slot + ":" + slotLen[slot];
      }
#endif
      t += "\n\nlast save attempts while teaching:\n";
      for (uint8_t i = 0; i < 12; i++) { const String& l = teachLog[(teachLogNext + i) % 12]; if (l.length()) t += l + "\n"; }
      if (teachRefusedRaw.length()) t += "last refused save, timings after clean-up (us):\n" + teachRefusedRaw + "\n";
      t += "\nlast commands from the app:\n";
      for (uint8_t i = 0; i < 6; i++) { const String& l = cmdLog[(cmdLogNext + i) % 6]; if (l.length()) t += l + "\n"; }
      t += "\nlast signals to the AC:\n";
      for (uint8_t i = 0; i < 6; i++) { const String& l = sendLog[(sendLogNext + i) % 6]; if (l.length()) t += l + "\n"; }
      t += String("\nread as an AC: ") + irCountKnown + ", not read: " + irCountUnknown + "\n\nlast signals (oldest first):\n";
      for (uint8_t i = 0; i < 10; i++) { const String& l = irLog[(irLogNext + i) % 10]; if (l.length()) t += l + "\n"; }
      t += "\nlast read timings (us):\n" + irLastKnownRaw + "\n\nlast not-read timings (us):\n" + irLastUnknownRaw + "\n";
      localServer.sendHeader("Cache-Control", "no-store");
      // sent in small pieces: with Bluetooth on, memory is short and one large write was cut off
      localServer.setContentLength(CONTENT_LENGTH_UNKNOWN);
      localServer.send(200, "text/plain", "");
      for (unsigned int i = 0; i < t.length(); i += 600) localServer.sendContent(t.substring(i, i + 600));
      localServer.sendContent("");
    });
    // the same commands as the cloud topic, straight over Wi-Fi: no internet needed between the app and the puck
    // Only a phone paired with this puck can use it: every request is signed with the pairing key (checkSigned).
    localServer.on("/cmd", HTTP_POST, []() {
      localServer.sendHeader("Access-Control-Allow-Origin", "*");
      const char* why = "";
      const String c = checkSigned(localServer.arg("plain"), why);
      if (!c.length()) { refuseLocal(why); return; }
      JsonDocument d;
      if (deserializeJson(d, c)) { localServer.send(400, "application/json", "{\"ok\":false}"); return; }
      handleCommand(d, "wifi");
      localServer.send(200, "application/json", "{\"ok\":true}");
    });
    // Pairing with the AC remote (see pairNonce): open a window, then collect the key after the press is heard.
    localServer.on("/pair", HTTP_POST, []() {
      JsonDocument d;
      if (deserializeJson(d, localServer.arg("plain"))) { localServer.send(400, "application/json", "{\"ok\":false}"); return; }
      const char* n = d["nonce"] | "";
      bool hex = strlen(n) == 32;
      for (int i = 0; hex && i < 32; i++) hex = hexVal(n[i]) >= 0;
      if (!hex) { localServer.send(400, "application/json", "{\"ok\":false,\"error\":\"nonce\"}"); return; }
      const bool open = pairUntil && (int32_t)(pairUntil - millis()) > 0;
      if (open && strcmp(n, pairNonce)) { localServer.send(409, "application/json", "{\"ok\":false,\"error\":\"busy\"}"); return; }
      if (!open) { strcpy(pairNonce, n); pairUntil = millis() + PAIR_WINDOW_MS; pairHeard = false; }
      Serial.println("[pair] waiting 60 s for a press on the AC remote");
      localServer.send(200, "application/json", "{\"ok\":true,\"seconds\":60}");
    });
    localServer.on("/pair", HTTP_GET, []() {
      localServer.sendHeader("Cache-Control", "no-store");
      const String n = localServer.arg("nonce");
      const bool open = pairUntil && (int32_t)(pairUntil - millis()) > 0;
      if (!open || n.length() != 32 || strcmp(n.c_str(), pairNonce)) { localServer.send(410, "application/json", "{\"ok\":false,\"error\":\"no window\"}"); return; }
      if (!pairHeard || !localKeyOk) { localServer.send(200, "application/json", "{\"ok\":true,\"waiting\":true}"); return; }
      JsonDocument r; r["ok"] = true; r["key"] = localKeyHex(); r["id"] = DEVICE_ID;
      String t; serializeJson(r, t);
      pairUntil = 0; pairHeard = false; pairNonce[0] = 0;          // handed over once, then the window closes
      Serial.println("[pair] key given to the phone (not shown)");
      sendEvent("PAIRED", "a phone was paired with the AC remote");
      localServer.send(200, "application/json", t);
    });
#ifdef USE_BLE_SETUP
    // Setup over Wi-Fi for a puck that is already online: the app posts the same requests it sends over Bluetooth
    // and collects the answers here, so setting up again needs no Bluetooth and no Wi-Fi step.
    localServer.on("/setup", HTTP_GET, []() {
      wifiSetupSeenMs = millis();
      uint32_t after = strtoul(localServer.arg("after").c_str(), nullptr, 10);
      if (after > setupSeq) after = 0;                           // the puck restarted since the app last asked
      if (setupSeq - after > 12) after = setupSeq - 12;
      String t = String("{\"fw\":\"") + FW_VERSION + "\",\"seq\":" + setupSeq + ",\"msgs\":[";
      for (uint32_t i = after; i < setupSeq; i++) { if (i > after) t += ','; t += setupOut[i % 12]; }
      t += "]}";
      localServer.sendHeader("Cache-Control", "no-store");
      localServer.send(200, "application/json", t);
    });
    localServer.on("/setup", HTTP_POST, []() {
      const char* why = "";
      const String c = checkSigned(localServer.arg("plain"), why);
      if (!c.length()) { refuseLocal(why); return; }
      JsonDocument d;
      if (deserializeJson(d, c)) { localServer.send(400, "application/json", "{\"ok\":false}"); return; }
      wifiSetupSeenMs = millis();
      takeSetupRequest(d, false);
      localServer.send(200, "application/json", String("{\"ok\":true,\"seq\":") + setupSeq + "}");
    });
#endif
    localServer.begin();
    localServerUp = true;
    Serial.printf("[local] readings at http://%s/t\n", WiFi.localIP().toString().c_str());
  }
  localServer.handleClient();
}

// The secure cloud connection needs the real time. The first time request used to go out before Wi-Fi was up and
// the retry came minutes later; now it is asked again the moment Wi-Fi connects and every 4 s until it arrives.
void syncClock() {
  static bool wifiWasUp = false, announced = false;
  static uint32_t lastAsk = 0;
  const bool wifiUp = WiFi.status() == WL_CONNECTED;
  if (wifiUp && !wifiWasUp) {
    Serial.printf("[wifi] connected, %lu s after power-on\n", millis() / 1000UL);
    // Some phone hotspots do not answer the puck's name lookups: Google's DNS first, the network's own as backup.
    const IPAddress own = WiFi.dnsIP(0);
    ip_addr_t d0, d1;
    IP_ADDR4(&d0, 8, 8, 8, 8);
    dns_setserver(0, &d0);
    if (own != IPAddress(0, 0, 0, 0) && own != IPAddress(8, 8, 8, 8)) { IP_ADDR4(&d1, own[0], own[1], own[2], own[3]); dns_setserver(1, &d1); }
    Serial.printf("[wifi] name lookups: 8.8.8.8, then %s\n", own.toString().c_str());
    // the last time server is a plain address (Google's), so the clock can come even without name lookups
    if (!timeKnown()) { configTzTime(TZ_INFO, "time.google.com", "pool.ntp.org", "216.239.35.0"); lastAsk = millis(); }
  }
  wifiWasUp = wifiUp;
  if (timeKnown()) {
    if (!announced) {
      announced = true;
      Serial.printf("[time] clock set, %lu s after power-on\n", millis() / 1000UL);
      lastMqttTry = millis() - 60000UL;   // connect to the cloud now, not at the next retry
    }
    return;
  }
  if (wifiUp && millis() - lastAsk > 4000UL) { lastAsk = millis(); sntp_restart(); }
}

// Repeats the setting from the family's own remote to the AC, once, after they have stopped pressing.
void relayRemote() {
  if (!relayAtMs || millis() < relayAtMs) return;
  relayAtMs = 0;
#ifdef USE_BLE_SETUP
  if (setupActive()) return;   // setup is listening to the remote: stay silent
#endif
  sendReason = "repeat of the family's remote";
  sendToAc(out);
  sendNow = true;
}

// The family's timer: due now, the AC goes off (or on) like their own command
void runTimer() {
  if (!acTimer.at) return;
  const uint32_t now = nowEpoch();
  if (!now || now < acTimer.at) return;
  const bool on = acTimer.on;
  const bool late = now - acTimer.at > 30UL * 60UL;
  acTimer = {0, 0};
  prefs.putBytes("timer", &acTimer, sizeof(acTimer));
  if (late) { sendEvent("TIMER", "timer missed: the puck was off at that time, nothing done"); sendNow = true; return; }
  acWanted = on;
  stepReason = String("family timer: AC ") + (on ? "on" : "off");
  sendEvent("TIMER", String("timer done: AC ") + (on ? "on" : "off"));
  stepNow = true;
}

void loop() {
  relayRemote();
  syncClock();
  // The cloud task starts only once Bluetooth setup is off: its memory is needed by Bluetooth until then.
  static bool cloudStarted = false;
  bool cloudMayStart = true;
#ifdef USE_BLE_SETUP
  cloudMayStart = !bleOn;
#endif
  if (!cloudStarted && cloudMayStart) {
    cloudStarted = xTaskCreatePinnedToCore(cloudTask, "cloud", 16384, nullptr, 1, &cloudTaskHandle, 0) == pdPASS;   // core 0: the infrared timing runs on core 1
    Serial.printf("[cloud] task %s, free heap %u\n", cloudStarted ? "started" : "NOT started", ESP.getFreeHeap());
  }
  readCloudInbox();
  serveLocal();
  runTimer();
#ifdef USE_IR
  readSerialCommands();
#endif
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
  // A rule minute is one real minute, or testStepMs in a fast test. A press from the family is carried out at
  // once as an extra step: it does not count as a minute and does not move the next minute.
  const bool due = firstStep || millis() - lastStepMs >= (testOn ? testStepMs : stepMs);
  // a temperature the family chose, learned once they stop pressing (one choice, not one per press)
  if (pendingChoice.on && millis() - pendingChoice.atMs > 10000UL) {
    pendingChoice.on = false;
    const float y = (float)pendingChoice.want - (float)pendingChoice.base;
    learner.learn(pendingChoice.roomC, pendingChoice.rh, pendingChoice.minute, y);
    prefs.putBytes(RK("learn2"), &learner, sizeof(learner));
    // the tap's own nudge shrinks by what was just learned, so the setting stays where the family put it
    if (pendingChoice.tap && out.acOn && !isnan(lastC) && currentMinute() >= 0)
      nudge = (int8_t)((int)pendingChoice.target - (int)ctrl.planFor(tg::blendOffset(learner, cloudProf, lastC, (uint8_t)constrain(lastRH, 0, 100), (uint16_t)currentMinute())));
    // the part in [ ] is read by the cloud to learn the family's longer habits; keep its format (v=2: against 24 C)
    sendEvent("LEARNED", String("family likes ") + (int)pendingChoice.want + " C (" + learner.examples() +
                             " choices learned) [y=" + String(y, 1) + " room=" + String(pendingChoice.roomC, 1) +
                             " rh=" + pendingChoice.rh + " min=" + pendingChoice.minute + " r=" + roomNo + " v=2]");
    sendNow = true;
  }
  if (due || stepNow) {
    const bool pressed = stepNow;
    stepNow = false;
    if (due) lastStepMs = millis();
#ifdef DEMO_MODE
    if (!firstStep && due) demoMinute = (demoMinute + 1) % 1440;
#endif
    if (testOn && due && !firstStep) {
      testMinute = (testMinute + 1) % 1440;
      // one whole day, or 40 real minutes, and the test ends by itself
      if (++testSteps >= 1440 || millis() - testStartedMs > 40UL * 60000UL) testCommand(false, -1, 0, NAN, -1);
    }
    firstStep = false;
    stepMinute(pressed, pressed && !due);
    if (pressed || testOn) sendNow = true;   // in a fast test every step is reported, so the app follows it live
  }
  if (sendNow || millis() - lastTelemetryMs >= telemetryMs) {
    sendNow = false;
    lastTelemetryMs = millis();
    sendTelemetry();
  }
}
