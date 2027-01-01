// ThandaPuck firmware (ESP32 / ESP32-C3), Arduino core 3.x.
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

#include <esp_task_wdt.h>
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
#include <mbedtls/base64.h>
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
#include "tg_fan.h"
#undef private
#include "tg_capture.h"
#include "tg_fanmix.h"
#include "tg_learn.h"
#include "tg_brain.h"
#include "tg_update.h"
#include <esp_ota_ops.h>
#include <mbedtls/pk.h>
#include <mbedtls/sha256.h>
#include <mbedtls/base64.h>
#include "tg_wifi.h"
#include "tg_line.h"
#include "tg_help.h"
#include "tg_timer.h"
#include <functional>
struct WebLink;                     // one secure connection to the website (below); named here for the Arduino builder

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
#ifdef USE_NIMBLE
  #include <NimBLEDevice.h>           // the small Bluetooth library: the same setup in far less room, so two copies of the program fit
  #define BLE_CONN , NimBLEConnInfo& info
  #define BLE_LEFT , NimBLEConnInfo& info, int reason
  #define BLE_READ NIMBLE_PROPERTY::READ
  #define BLE_WRITE (NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_NR)
  #define BLE_NOTIFY NIMBLE_PROPERTY::NOTIFY
#else
  #include <BLEDevice.h>
  #include <BLEServer.h>
  #include <BLE2902.h>
  #define BLE_CONN
  #define BLE_LEFT
  #define BLE_READ BLECharacteristic::PROPERTY_READ
  #define BLE_WRITE (BLECharacteristic::PROPERTY_WRITE | BLECharacteristic::PROPERTY_WRITE_NR)
  #define BLE_NOTIFY BLECharacteristic::PROPERTY_NOTIFY
#endif
  #include <esp_bt.h>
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
  volatile uint32_t byeMs = 0;        // the app said setup is over: Bluetooth goes off at once and the cloud can open
  // Bluetooth and TLS do not fit in the ESP32's memory together: with Bluetooth on only ~65 KB is free and
  // every TLS handshake fails (mbedTLS then reports "certificate verification failed"). So Bluetooth setup
  // stays on while the app is connected and for this long after Wi-Fi works and no app is connected, then
  // switches off (about 190 KB free). MQTT and HTTPS start after that. Hold BOOT 3 s to set up again.
  static const uint32_t BLE_SETUP_WINDOW_MS = 60UL * 1000UL;
  // A puck that is set up and back on its Wi-Fi after a power cut goes to the cloud sooner: the app can ask an online puck
  // for Bluetooth, and a puck without Wi-Fi keeps it on. The full minute stays for a first setup, once an app has connected,
  // and when Bluetooth was asked for.
  static const uint32_t BLE_SHORT_WINDOW_MS = 10UL * 1000UL;
  bool bleFullWindow = true;
  volatile bool pendingWifi = false, pendingTest = false, pendingScan = false;
  volatile bool pendingTeachKeep = false;   // teach more temperatures: keep the signals already stored
  volatile bool pendingUseRaw = false, pendingTeachStart = false, pendingTeachDone = false, pendingTeachForce = false;
  volatile int pendingTeachSlot = -1;
  volatile bool pendingStatus = false;
  volatile bool pendingBluetooth = false;   // the app asks for Bluetooth setup while the puck is on Wi-Fi
  uint32_t restartAtMs = 0;                 // restart then, with Bluetooth setup on
  volatile uint32_t bleShowAtMs = 0;        // be findable again from then on: started in loop(), never inside a Bluetooth callback
  uint32_t bleLowestHeap = 0;               // least free memory seen while Bluetooth was on, for http://<puck>/ir
  volatile bool pendingStatusBle = false;   // asked over Bluetooth: the answer may carry the pairing key
  volatile uint8_t wifiLostReason = 0;      // why the last Wi-Fi join failed (ESP-IDF reason code)
  volatile int pendingTry = -1, pendingPick = -1;   // brand search: try brand i / keep brand i
  volatile int pendingRoom = -1;                    // adding a room: switch to room n before teaching its remote
  String pendingSsid, pendingPass;
  volatile bool pendingHotspot = false;     // the family said it is a phone's hotspot
  tg::WifiKeeper wifiKeeper;          // home Wi-Fi and the family's hotspots: which saved network is in use
  uint8_t wifiCount = 1;              // networks saved
  uint8_t wifiWrong = 0, wifiGood = 0; // bit n: network n refused its password / let the puck in since power-on
  uint32_t wifiMoves = 0;             // how often the puck went to another network since power-on
  uint32_t wifiUseAt = 0; int8_t wifiUseNext = -1; // picked in the app: go there once the app has its answer
  int8_t wifiNotSeen = -1;            // the picked network was not around
  char wifiLookNote[64] = "";         // the last search, for the /ir page
  uint32_t wifiListUntil = 0;         // the app shows the list: it goes with each reading until then
  bool netAnswers();                  // the internet answers on this Wi-Fi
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
// A new version is not accepted at start-up but when it has reached the family again (watchTrial).
extern "C" bool verifyRollbackLater() { return true; }

static const String T_BASE = String("thandagrid/v1/") + DEVICE_ID;
static const String T_TELEMETRY = T_BASE + "/telemetry";
static const String T_EVENT = T_BASE + "/event";
static const String T_CMD = T_BASE + "/cmd";
static const String T_STATUS = T_BASE + "/status";
static const String T_DR = String("thandagrid/v1/feeder/") + FEEDER_ID + "/dr";

// The library's secure connection (ESP32 core 2.0.17) forgets its socket number as 0 when it closes, and closes file 0 when
// it is closed again (every web request does that). File 0 can be a taught signal the puck is reading at that moment:
// the puck then crashed in the middle of a send. Here a closed connection is marked as closed. Use only this class.
class PuckTls : public WiFiClientSecure {
 public:
  // The library waits 120 s for an answer that never comes, when the Wi-Fi changes in the middle of opening a connection.
  PuckTls() { setHandshakeTimeout(10); }
  ~PuckTls() { stop(); }
  void stop() override { WiFiClientSecure::stop(); sslclient->socket = -1; }
};
PuckTls mqttNet;
PubSubClient mqtt(mqttNet);
tg::Controller ctrl(DEVICE_NUM);

// ---------- state ----------
struct Dr { bool active = false; uint32_t start = 0, end = 0; } dr;
static const char* T_DR_HTTPS = "https:dr";   // the same request, read from the website when MQTT is blocked
String drVia = "";                             // how the latest grid help request came: MQTT or HTTPS
uint32_t drHeardMs = 0;
tg::HelpAnswer helpAnswer;         // the AC helps the DISCOM only after the family said yes to that request (kept over a power cut)
bool acWanted = true;              // follows the family's remote, the app and the AC command
int8_t pendingUserSet = -1;        // set by the family's remote or "I feel hot", consumed by the next step
float lastC = NAN; int lastRH = -1; uint32_t lastReadMs = 0;
tg::Outputs out{false, 24, 0, false, tg::OFF};
tg::Mode prevMode = tg::OFF;
// Personal comfort (tg_learn.h): learned from this family's own choices, kept in flash across restarts.
tg::ComfortLearner learner;
TG_SLOW_MEM tg::Brain brain;         // the whole-day plan (tg_brain.h): one room's belief, kept in flash per room
// software update over Wi-Fi: the cloud task downloads, the main loop meanwhile only answers the app
volatile int8_t updating = -1;     // -1 = no, 0 to 100 = percent written
volatile bool updateAsked = false, updateDone = false;
char updateTo[20] = "", updateWhy[48] = "";     // why the last one did not work, for the app
// A newer version the website offers, found by the puck itself (askForNews) and installed in a quiet moment (updateByItself)
char newsV[20] = ""; volatile bool newsReady = false;
bool byItself = false; int newsFails = 0;
uint32_t newsAskMs = 50000UL;      // first after the app and the AC are connected, then about every hour
bool newsDue() { return (int32_t)(millis() - newsAskMs) >= 0 && !newsReady && updating < 0 && !updateAsked; }
bool onTrial = false;              // this version was just installed and has not proved itself yet
bool sharing = false;              // the family lets the puck share its 13-number summary with the model of all homes (START)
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
// The AC's own fan and how fast this room cools (tg_fan.h).
tg::AcFanRule fanRule, testFanRule;
tg::AcFan acFanWant = tg::AC_FAN_AUTO;      // what the fan rule wants now
tg::AcFan acFanSent = tg::AC_FAN_AUTO;      // what the last signal really carried (auto = left to the AC or the remote)
uint8_t acFanUser = 0;                      // the family's own choice on Home: 0 = auto (the rule above), 1 low, 2 medium, 3 high
bool acFanNow = false;                      // they changed it just now: the AC is told at once, not in 15 minutes
tg::PaceMeter pace;
// A taught remote replays whole signals, and each one also carries the fan speed the remote showed. So the family can
// teach a few extra signals: a temperature with the fan on low or high. They are kept beside the taught ones, never
// over them, and are only used when both the temperature and the fan fit. bit n = temperature n.
uint32_t fanLowMask = 0, fanHighMask = 0;
// Newer and simpler (tg_fanmix.h): each fan speed is taught once and is put into every taught temperature signal.
tgmix::FanMix fanMix;
uint32_t fanTeachUntil = 0;                 // listening for such a signal until then (ms); presses are not commands meanwhile
uint32_t fanTeachSeq = 0;                   // counts answers, so the app knows a new one
String fanTeachRes;                         // the last answer: ok, same, unclear, none, storage
uint8_t fanTeachHeard = 0;                  // presses heard since the last save
bool fanListening() { return fanTeachUntil && (int32_t)(fanTeachUntil - millis()) > 0; }
int8_t nudge = 0;                   // "Too cold" / "Too warm" right now, on top of the learned preference; ends when the plan changes mode
// The timers the family set (in the app or by asking Saathi): switch the AC on or off at a time. Kept in flash.
tg::Timers timers;
void saveTimers() { prefs.putBytes("timers", &timers.t, sizeof(timers.t)); }
// A choice not yet learned: their own temperature it speaks for (want, -1 = it says nothing), against the start (base).
// was = what the AC was set to before they touched it.
struct PendingChoice { bool on; int8_t want; uint8_t base, target; float roomC; uint8_t rh; uint16_t minute; uint32_t atMs; bool tap; uint8_t was; }
  pendingChoice = {false, -1, 24, 24, 0, 0, 0, 0, false, 24};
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
volatile bool lineUp = false;      // the live line over port 443 is open instead (this router blocks the MQTT ports)
volatile bool useLine = false;     // use the live line on this Wi-Fi
// The Wi-Fi networks where only the live line worked are remembered, so after a power cut it is opened first there, without
// waiting for MQTT to fail again. Set by the cloud task, written to flash by the main loop.
volatile int8_t lineNetNote = -1;  // 1: this Wi-Fi needs the line, 0: MQTT works here
volatile uint32_t ownDns = 0; volatile bool dnsAsk = false;   // the network's own name server; both are to be asked
volatile bool netSeen = false;     // the main loop has set the names and the line for the Wi-Fi just joined
volatile uint32_t netLostMs = 0, netMoveMs = 0;   // when the connection was lost, how long the last change of network took
uint32_t wifiHash() { uint32_t h = 2166136261UL; for (char c : WiFi.SSID()) h = (h ^ (uint8_t)c) * 16777619UL; return h ? h : 1; }
volatile bool mqttWorkedHere = false;            // MQTT has connected on this Wi-Fi: a failure is a passing one
volatile bool answerWaiting = false;             // the family's answer to the DISCOM waits to be saved: it does not wait for taps
volatile uint32_t rowSaved = 0;    // the row an open app has just saved on the website for the puck (its number)
uint32_t appCloudMs = 0;           // an app far away is open: last heard through the cloud
bool appListening() { return appCloudMs && millis() - appCloudMs < 30000UL; }
// Just back in the cloud: an open app says hello within 3 s. Saving on the website closes the only connection for some
// seconds, so it waits this long first; before, the hello was lost and the app said "offline" 20 s too long.
volatile uint32_t cloudBackMs = 0;
bool pausedToSave = false;             // the puck closed the connection itself, only to save (cloud task only)
void cloudIsBack() { if (!pausedToSave) cloudBackMs = millis() | 1; pausedToSave = false; }
bool justBack() { return cloudBackMs && millis() - cloudBackMs < 8000UL; }
static const char* T_LINE = "line:cmd";

// One puck, many rooms: each room keeps its own remote signals, AC brand and comfort learning. Room 0 uses the
// original names (nothing stored before is lost); room n adds "_r<n>". The family switches rooms from the app.
uint8_t roomNo = 0;
String rk(const char* k) { return roomNo ? String(k) + "_r" + roomNo : String(k); }
#define RK(k) rk(k).c_str()
void loadRoom();
void keepBrain();
String checkSigned(const String& body, const char*& why);
void switchRoom(uint8_t r);
volatile int cloudState = -1;
TaskHandle_t cloudTaskHandle = nullptr;
uint8_t mqttFails = 0;
char mqttLastError[160] = "";       // why the last cloud connection failed, for http://<puck>/ir
String lastIds[8]; uint8_t lastIdNext = 0;       // ids of the last commands carried out: never done twice, and told to the app
uint32_t lastIdMs = 0;
String cmdLog[6]; uint8_t cmdLogNext = 0;        // the last commands from the app, and how they arrived
String sendLog[6]; uint8_t sendLogNext = 0;      // the last signals sent to the AC
void handleCommand(JsonDocument& d, const char* via);
String irLog[10]; uint8_t irLogNext = 0;        // the last 10 signals heard, for http://<puck>/ir
String teachLog[12]; uint8_t teachLogNext = 0;  // the last 12 save attempts while teaching, with the reason if refused
String teachRefusedRaw;                         // the timings of the last refused save, to see what was wrong
String irLastUnknownRaw, irLastKnownRaw;          // their timings, to see why a press was not read
uint32_t irCountKnown = 0, irCountUnknown = 0;
uint32_t lastIrHeardMs = 0;        // when the receiver last heard a remote: the sensor read waits so it cannot spoil the next press
uint32_t tempAtMs = 0;             // the power-on signal is out, its temperature follows then (0 = nothing waiting)
uint32_t relayAtMs = 0;            // when to repeat the family's remote setting to the AC (0 = nothing waiting)
static const uint32_t REMOTE_RELAY_PAUSE_MS = 1200;
bool acPowerBelief = false;        // whether the AC is on, as far as the puck knows (its own sends and the family's remote)
int8_t remoteSetC = -1;            // the setting the family just made on their own remote; the AC already has it
bool remoteOff = false;
// Direct link on the home Wi-Fi (or the phone's hotspot): the app reads http://<puck ip>/t without the cloud.
WebServer localServer(80);
bool localServerUp = false;
uint32_t appAskedMs = 0;               // last request from an app on this Wi-Fi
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
// Some routers (the college one) also block the internet time servers. Without a clock MQTT was never tried and the live
// line never opened. The website's own secure answer carries the time, so the puck takes it from there.
static const char* DATE_HEADER[] = {"Date"};
void clockFromWebsite(const String& date) {
  if (timeKnown()) return;
  const uint32_t t = tg::httpDate(date.c_str());
  if (t < 1700000000UL) return;
  struct timeval tv = {(time_t)t, 0};
  settimeofday(&tv, nullptr);
  Serial.println("[time] clock set from the website");
}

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
  PuckTls probe;
  probe.setTimeout(5);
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
// The live connection needs two such blocks itself. If they are not there beside the ones set aside, it gets all the memory:
// a try that cannot work costs 5 to 10 seconds.
void webMemBeforeLive(bool failed) {
  if (!failed) keepWebMem();
  void* a = malloc(17000); void* b = malloc(17000);
  const bool room = a && b;
  free(a); free(b);
  if (failed || !room) {
    if (!failed) Serial.printf("[mem] no room to set memory aside, free heap %u, largest block %u\n", ESP.getFreeHeap(), ESP.getMaxAllocHeap());
    lendWebMem();
  }
}
uint32_t webSaved = 0, webFailed = 0;            // shown on the puck's /ir page
int webLastCode = 0;

// One secure connection to the website, used for everything that waits: opening a new one takes the puck 2 to 4 seconds,
// the next row on the same one well under a second.
struct WebLink {
  PuckTls net;
  HTTPClient http;
  bool begin(const String& url) {
    net.setCACert(HTTPS_ROOT_CA);   // Vercel
    http.setTimeout(6000);
    http.setReuse(true);
    return http.begin(net, url);
  }
};

// true when the website answered, also with a refusal: sending the same thing again would not help
bool postJson(const String& body, WebLink& web) {
  if (WiFi.status() != WL_CONNECTED) return false;
#ifdef USE_BLE_SETUP
  if (bleOn) return false;            // not enough memory for TLS until Bluetooth setup is off
#endif
  PuckTls& net = web.net;
  HTTPClient& http = web.http;
  const bool reused = net.connected();
  int code = -1;
  for (int go = 0; go < 2; go++) {
    if (!web.begin(API_TELEMETRY_URL)) return false;
    http.addHeader("Content-Type", "application/json");
    http.addHeader("x-tg-secret", API_SECRET);
    http.collectHeaders(DATE_HEADER, 1);
    code = http.POST(body);
    if (code > 0) { http.getString(); break; }   // read to the end, or the next answer on this connection starts with it
    if (!reused || go) break;
    http.end(); net.stop();                      // the website had closed the kept connection: once more on a new one
  }
  webLastCode = code;
  if (code > 0) clockFromWebsite(http.header("Date"));
  if (code == 200) webSaved++; else webFailed++;
  if (code != 200) {
    char tlsError[100] = "";
    net.lastError(tlsError, sizeof tlsError);
    Serial.printf("[http] POST %d, free heap %u, largest block %u%s%s\n", code, ESP.getFreeHeap(), ESP.getMaxAllocHeap(),
                  tlsError[0] ? ", TLS: " : "", tlsError);
  }
  http.end();
  static bool probed = false;
  if (code < 0 && !probed && !cloudUp && !lineUp) {   // takes seconds: never while the family is connected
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
  if (cloudUp || (lineUp && topic == T_TELEMETRY && (appListening() || justBack()))) cloudPut(cloudOutQ, topic.c_str(), body, retain);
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
    if (!strcmp(type, "EVENT_REPLY")) answerWaiting = true;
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
  void onConnect(BLEServer* server BLE_CONN) override {
    bleConnected = true;
    bleFullWindow = true;
    byeMs = 0;
    bleShowAtMs = millis() + 3000;   // a phone paired in Settings must not hide the puck from the app (see manageBle)
  }
  void onDisconnect(BLEServer* server BLE_LEFT) override {
    bleConnected = server->getConnectedCount() > 1;
    bleIdleSince = millis();
    bleShowAtMs = millis() + 100;
  }
};

// One setup request from the app (over Bluetooth, or over Wi-Fi when the puck is already online): only note it
// here, the work happens in loop(). Wi-Fi details can only be changed over Bluetooth.
void takeSetupRequest(JsonDocument& d, bool overBle) {
  const char* type = d["type"] | "";
  if (!strcmp(type, "wifi")) {
    if (!overBle) return;
    pendingHotspot = d["hotspot"] | false;
    pendingSsid = String((const char*)(d["ssid"] | ""));
    pendingPass = String((const char*)(d["password"] | ""));
    pendingWifi = true;
  } else if (!strcmp(type, "status")) {
    if (overBle) pendingStatusBle = true;
    pendingStatus = true;
  } else if (!strcmp(type, "bluetooth")) {
    pendingBluetooth = true;
  } else if (!strcmp(type, "bye")) {
    if (overBle) byeMs = millis() | 1;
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
  void onWrite(BLECharacteristic* c BLE_CONN) override {
    bleLastWriteMs = millis();
    String raw = String(c->getValue().c_str());
    JsonDocument d;
    if (raw.length() == 0 || deserializeJson(d, raw)) return;
    takeSetupRequest(d, true);
  }
};

void setupBle() {
#ifndef USE_NIMBLE
  // The library also starts classic Bluetooth (headphones, speakers), which the puck never uses. Its memory is given
  // back first and only Bluetooth LE is started: with Wi-Fi on as well only about 20 KB was free, so messages to the
  // app were lost without an error in the middle of setup and teaching.
  esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT);
  esp_bt_controller_config_t cfg = BT_CONTROLLER_INIT_CONFIG_DEFAULT();
  cfg.mode = ESP_BT_MODE_BLE;
  if (esp_bt_controller_init(&cfg) != ESP_OK || esp_bt_controller_enable(ESP_BT_MODE_BLE) != ESP_OK)
    Serial.println("[ble] could not start Bluetooth LE");
#endif
  const String bleName = String("ThandaPuck-") + DEVICE_ID;
  BLEDevice::init(bleName.c_str());
  BLEServer* server = BLEDevice::createServer();
  server->setCallbacks(new TgServerCallbacks());
  BLEService* service = server->createService(BLE_SERVICE_UUID);
  BLECharacteristic* w = service->createCharacteristic(BLE_WRITE_UUID, BLE_WRITE);
  w->setCallbacks(new TgWriteCallbacks());
  bleNotify = service->createCharacteristic(BLE_NOTIFY_UUID, BLE_NOTIFY | BLE_READ);
#ifndef USE_NIMBLE
  bleNotify->addDescriptor(new BLE2902());
#endif
  service->start();
  BLEAdvertising* adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE_UUID);
#ifdef USE_NIMBLE
  adv->enableScanResponse(true);
  adv->setName(bleName.c_str());
#else
  adv->setScanResponse(true);
#endif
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
  const bool idleWindowOver = !bleConnected && now - bleIdleSince > (bleFullWindow ? BLE_SETUP_WINDOW_MS : BLE_SHORT_WINDOW_MS);
  const bool setupFinished = (setupDoneMs && now - setupDoneMs > 30000UL) || (byeMs && now - byeMs > 700UL && now - byeMs < 0x80000000UL);
  // a press on the remote counts too: a family teaching slowly must not lose the connection
  const bool appSilent = bleConnected && now - max(max((uint32_t)bleLastWriteMs, bleIdleSince), lastIrHeardMs) > 180000UL;
  if (bleOn) {
    const uint32_t heap = ESP.getFreeHeap();
    if (!bleLowestHeap || heap < bleLowestHeap) bleLowestHeap = heap;
  }
  if (bleOn && bleShowAtMs && (int32_t)(now - bleShowAtMs) >= 0) { bleShowAtMs = 0; BLEDevice::startAdvertising(); }
  if (restartAtMs && (int32_t)(now - restartAtMs) >= 0) {
    Serial.println("[ble] restarting with Bluetooth setup on, as the app asked");
    prefs.putBool("bleask", true);
    delay(50);
    ESP.restart();
  }
  // Every power-on opens Bluetooth setup (see BLE_SHORT_WINDOW_MS), so a sealed puck needs no button: plug it in and set
  // it up. Readings and commands over the home Wi-Fi work meanwhile; only the cloud waits until Bluetooth is off.
  if (bleOn && wifiUp && (idleWindowOver || setupFinished || appSilent)) {
    bleNotify = nullptr;
    BLEDevice::deinit(true);
#ifdef USE_NIMBLE
    esp_bt_controller_mem_release(ESP_BT_MODE_BLE);   // its memory goes to the secure connections; Bluetooth comes back with a restart
#endif
    bleOn = false;
    Serial.printf("[ble] setup window over, Bluetooth off (free heap %u). Hold BOOT 3 s to set up again\n",
                  ESP.getFreeHeap());
  }
  static uint32_t pressedAt = 0;
  if (digitalRead(0) == LOW) {
    if (!pressedAt) pressedAt = millis();
    if (millis() - pressedAt > 3000) {
      Serial.println("[ble] BOOT held: restarting with Bluetooth setup on");
      prefs.putBool("bleask", true);
      delay(100);
      ESP.restart();
    }
  } else {
    pressedAt = 0;
  }
}

bool afterPowerOn = false;           // the send in progress is the temperature that follows a power-on
String sendReasonOn;                 // why the AC was switched on, for the temperature that follows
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
String fanPath(int temp, bool high);
String fanSpeedPath(uint8_t f);
uint16_t loadFanSpeed(uint8_t f, uint16_t* buf);
uint16_t loadFanSignal(int temp, bool high, uint16_t* buf);
void scanFanSignals();
void clearFanSignals();
bool sendFanSignal(int temp, bool high);
tg::AcFan fanPossible(int temp, tg::AcFan want);
bool sendFanMix(int temp, uint8_t f);
void loadFanMix();
void fanSpeedSave(uint8_t f);
void fanTeachSave(int temp, bool high);
void fanTeachEnd();
int nearestTaught(int c);
int matchTaught(const uint16_t* buf, uint16_t n);
bool heardOwnSignal();
#endif

// The saved networks, 0 = set up last. The names and passwords stay in the puck's own memory.
String wifiKey(const char* what, int n) { return n ? String(what) + (n + 1) : String(what); }   // ssid, ssid2, ssid3 ...
String wifiName(int n) { return prefs.getString(wifiKey("ssid", n).c_str(), n < 2 ? WIFI_SSID : ""); }
String wifiPass(int n) { return prefs.getString(wifiKey("pass", n).c_str(), n < 2 ? WIFI_PASSWORD : ""); }
void joinSaved(int n, int channel = 0) {   // channel: where the search saw it, so joining does not search again
  const String ssid = wifiName(n), pass = wifiPass(n);
  wifiLostReason = 0;
  wifiKeeper.use = n;
  wifiKeeper.since = millis();
  wifiKeeper.refused = false;
  WiFi.setAutoReconnect(true);
  WiFi.begin(ssid.c_str(), pass.c_str(), channel);
}
void countSaved() {
  wifiCount = 1;
  while (wifiCount < tg::WifiKeeper::MAX) {
    const String name = wifiName(wifiCount);
    if (!name.length() || (wifiCount == 1 && name == wifiName(0))) break;
    wifiCount++;
  }
  wifiKeeper.home = prefs.getUChar("wifihome", 0) & ((1 << wifiCount) - 1);
}
// Saves one network. first: it was just joined and becomes number 0; otherwise it goes to the end of the list. A known name
// only gets the new password. False when the list is full.
bool saveWifi(const String& name, const String& pass, bool isHome, bool first) {
  struct { String name, pass; bool home; } list[tg::WifiKeeper::MAX + 1];
  const String inUse = wifiName(wifiKeeper.use);
  int count = 0, at = -1;
  if (first) list[count++] = {name, pass, isHome};
  for (int i = 0; i < wifiCount; i++) {
    const String old = wifiName(i);
    if (old == name) { if (first) continue; at = count; }
    list[count++] = {old, wifiPass(i), (bool)(wifiKeeper.home >> i & 1)};
  }
  if (!first && at < 0) at = count++;
  if (!first) list[at] = {name, pass, isHome};
  if (count > tg::WifiKeeper::MAX) { if (!first) return false; count = tg::WifiKeeper::MAX; }
  writeWifi([&](int i) { return i < count ? list[i].name : String(""); }, [&](int i) { return i < count ? list[i].pass : String(""); },
            [&](int i) { return i < count && list[i].home; }, first ? name : inUse);
  return true;
}
bool forgetWifi(const String& name) {
  int gone = -1;
  for (int i = 0; i < wifiCount; i++) if (wifiName(i) == name) gone = i;
  if (gone < 0 || wifiCount < 2 || gone == wifiKeeper.use) return false;    // never the one in use, never the last one
  const String inUse = wifiName(wifiKeeper.use);
  const uint8_t home = wifiKeeper.home; const int left = wifiCount - 1;
  auto from = [=](int i) { return i < gone ? i : i + 1; };
  writeWifi([&](int i) { return i < left ? wifiName(from(i)) : String(""); }, [&](int i) { return i < left ? wifiPass(from(i)) : String(""); },
            [&](int i) { return i < left && (home >> from(i) & 1); }, inUse);
  return true;
}
// An empty name is written, not removed: a missing one would bring back the network from secrets.h.
void writeWifi(std::function<String(int)> name, std::function<String(int)> pass, std::function<bool(int)> home, const String& inUse) {
  uint8_t homes = 0;
  for (int i = 0; i < tg::WifiKeeper::MAX; i++) {
    const String n = name(i), p = pass(i);
    if (home(i)) homes |= 1 << i;
    if (n != prefs.getString(wifiKey("ssid", i).c_str(), "\n")) prefs.putString(wifiKey("ssid", i).c_str(), n);
    if (p != prefs.getString(wifiKey("pass", i).c_str(), "\n")) prefs.putString(wifiKey("pass", i).c_str(), p);
  }
  prefs.putUChar("wifihome", homes);
  countSaved();
  wifiWrong = wifiGood = 0;
  for (int i = 0; i < wifiCount; i++) if (wifiName(i) == inUse) wifiKeeper.use = i;
  prefs.putUChar("wifiuse", wifiKeeper.use);
}

// Looks at what is around, beside everything else. The library gives up after 20 x the time per channel (2.4 s). A puck that is
// connected goes back to its own channel between the others and needs longer: a cut-off search then looked like "not there".
struct WifiLook : WiFiScanClass { static void patient() { _scanTimeout = 9000; } };
void lookAround(int only) {   // only: ask for this saved network by its name, -1 = everything
  static char name[33];       // the driver reads it while it searches
  strlcpy(name, only >= 0 ? wifiName(only).c_str() : "", sizeof name);
  WiFi.scanNetworks(true, false, false, bleOn ? 300 : 120, 0, name[0] ? name : nullptr);
  WifiLook::patient();
}

// Keeps the puck online by itself: when a phone leaves with its hotspot, the puck looks once at what is around and joins the
// home Wi-Fi or the strongest hotspot of someone still at home. The search runs beside everything else.
void keepWifi() {
  if (bleConnected) {                                // a phone is setting the puck up: leave the radio alone
    if (wifiKeeper.searching) { WiFi.scanDelete(); WiFi.setAutoReconnect(true); }
    wifiKeeper.restart(millis());
    return;
  }
  const bool up = WiFi.status() == WL_CONNECTED;
  if (wifiUseAt && !wifiKeeper.searching && (int32_t)(millis() - wifiUseAt) >= 0) { wifiUseAt = 0; wifiKeeper.want = wifiUseNext; }
  static bool wasUp = false;
  static uint32_t searchedAt = 0, firstLookMs = 0;
  static uint8_t looks = 0;
  if (up && !wasUp) {
    wifiWrong &= ~(1 << wifiKeeper.use);
    wifiGood |= 1 << wifiKeeper.use;
    wifiLostReason = 0;
    if (prefs.getUChar("wifiuse", 0) != wifiKeeper.use) prefs.putUChar("wifiuse", wifiKeeper.use);   // first after a power cut
  }
  wasUp = up;
  if (wifiKeeper.searching) {
    const int asked = wifiKeeper.want;
    const int seen = WiFi.scanComplete();            // -1 = still looking, -2 = it did not work
    if (seen == WIFI_SCAN_RUNNING && millis() - searchedAt < 10000UL) return;
    if (seen < 0 && looks < 4) {                     // the radio was still busy with the lost network: again
      if (millis() - searchedAt < 400UL) return;
      looks++; searchedAt = millis();
      lookAround(asked);
      return;
    }
    int8_t dbm[tg::WifiKeeper::MAX];
    int channel[tg::WifiKeeper::MAX] = {};
    for (int i = 0; i < tg::WifiKeeper::MAX; i++) {
      dbm[i] = tg::WifiKeeper::UNSEEN;
      if (i >= wifiCount || seen <= 0) continue;
      const String name = wifiName(i);
      for (int j = 0; j < seen; j++) if (WiFi.SSID(j) == name && WiFi.RSSI(j) > dbm[i]) { dbm[i] = (int8_t)WiFi.RSSI(j); channel[i] = WiFi.channel(j); }
    }
    WiFi.scanDelete();
    if (asked >= 0 && asked < wifiCount && seen >= 0 && dbm[asked] == tg::WifiKeeper::UNSEEN && looks < 4) {
      looks = 4; searchedAt = millis();              // one missed answer is not "not there": a second look, at everything
      lookAround(-1);
      return;
    }
    snprintf(wifiLookNote, sizeof wifiLookNote, "%d found, %d looks, %lu ms%s", seen, (int)looks, (unsigned long)(millis() - firstLookMs),
             asked < 0 ? "" : dbm[asked] == tg::WifiKeeper::UNSEEN ? ", picked one not seen" : ", picked one seen");
    const int n = wifiKeeper.found(dbm, wifiCount, millis());
    if (n < 0) {
      if (asked >= 0 && seen >= 0) { wifiNotSeen = (int8_t)asked; sendNow = true; Serial.println("[wifi] the picked network is not around: staying"); }
      return;
    }
    wifiMoves++;
    Serial.printf("[wifi] to saved network %d of %d (%d dBm)\n", n + 1, wifiCount, dbm[n]);
    if (up) WiFi.disconnect();
    joinSaved(n, channel[n]);
    return;
  }
  const uint8_t r = wifiLostReason;
  // a hotspot that is just being switched off can answer the same way: its password worked before, so it is not blamed
  if (!up && (r == 15 || r == 202 || r == 204) && !(wifiGood >> wifiKeeper.use & 1)) wifiWrong |= 1 << wifiKeeper.use;
  wifiKeeper.refused = !up && (r == 2 || r == 15 || r == 202 || r == 203 || r == 204);
  const bool idle = !appListening() && !(appAskedMs && millis() - appAskedMs < 60000UL) && !setupActive();
  if (wifiKeeper.tick(up, r == 201, wifiCount, netAnswers(), idle, millis()) != tg::WifiKeeper::SEARCH) return;   // 201 = not found
  if (!up) { WiFi.setAutoReconnect(false); WiFi.disconnect(); }     // the driver's own tries would stop the search
  lookAround(wifiKeeper.want);                                 // about 2 s for all channels, 3 s while connected
  searchedAt = firstLookMs = millis(); looks = 1;
}

// Wi-Fi details from the app: try them, keep them only if they work, and tell the app.
void handleBleActions() {
  if (pendingBluetooth) {
    // Bluetooth cannot be switched on again while running (its memory was given back), so the puck restarts with it on.
    pendingBluetooth = false;
    bleSend(String("{\"type\":\"bluetooth\",\"ok\":true,\"on\":") + (bleOn ? "true" : "false") + "}");
    if (!bleOn) restartAtMs = millis() + 1500;   // time for the app to collect the answer
  }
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
        // the networks used until now stay saved behind it
        saveWifi(pendingSsid, pendingPass, !pendingHotspot, true);
        bleSend("{\"type\":\"wifi\",\"ok\":true}");
      } else {
        Serial.printf("[wifi] could not join, status %d, reason %u\n", (int)WiFi.status(), r);
        // only a refused password is called a password problem: 2 and 202 = refused, 15 and 204 = key exchange failed
        if (refused()) bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"password\"}");
        else if (!seen) bleSend("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"notfound\"}");   // name not in the scan (or 5 GHz only)
        else bleSend(String("{\"type\":\"wifi\",\"ok\":false,\"reason\":\"join\",\"code\":") + r + "}");
        // go back to the network that worked before, so a failed change never leaves the puck offline
        WiFi.disconnect();
        joinSaved(wifiKeeper.use);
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
    if (ok && !keep) { for (int slot = 0; slot <= 30; slot++) LittleFS.remove(slotPath(slot)); clearFanSignals(); }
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
    loadFanMix();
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
    acFanWant = tg::AC_FAN_AUTO;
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
  if (millis() - lastTry < (fanListening() ? 8000UL : SAMPLE_MS)) return;   // a read can cut a hole in a signal being taught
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
  if (tempAtMs) {                      // the family changed their mind in between: the power-on is still reported
    tempAtMs = 0;
    sendEvent("IR_SENT", String("taught remote signal: power on | ") + sendReasonOn);
  }
  String why = String("reason: ") + sendReason;
  if (cmdAtMs && millis() - cmdAtMs < 10000UL) why += String(", ") + (millis() - cmdAtMs) + " ms after the app command";
  cmdAtMs = 0;
  Serial.printf("[ir] sending to the AC, %s\n", why.c_str());
  irSentAtMs = millis();
  irSentSinceTelemetry = true;
  ruleHeld = false;
#ifdef USE_BLE_SETUP
  // the last setting told to the AC, so after a power cut the app shows it at once instead of "AC is off"
  if (!testOn && o.acOn && prefs.getUChar(RK("lset"), 0) != o.setC) prefs.putUChar(RK("lset"), o.setC);
#endif
#ifdef USE_IR
  if (taught) {
    String did;
    if (!o.acOn) {
      // a remote with one power signal toggles: only send it when the AC is believed to be on
      if ((taughtMask & 1) && (!taughtToggle || acPowerBelief)) { sendSlot(0); did = "power off"; }
      else did = (taughtMask & 1) ? "already off, nothing sent" : "power off was not taught, nothing sent";
    } else {
      // a send decided by the rules never carries a power signal: only the family switches the AC on or off
      if (!autoSend && !acPowerBelief && (taughtMask & 2)) {
        // On first. The AC needs a pause before the temperature: the puck does not stand still for it, so the app
        // gets its answer at once and a quick "off" is not held up (finishPowerOn sends the temperature).
        const uint32_t sentAt = millis();
        sendSlot(1);
        acPowerBelief = true; prefs.putBool(RK("acpow"), true);
        sendReasonOn = sendReason;
        tempAtMs = (sentAt + 550) | 1;
        irSentAtMs = millis();
        blink(300);
        return;
      }
      if (afterPowerOn) did = "power on, ";
      int t = nearestTaught(o.setC);
      const tg::AcFan fan = t > 0 ? fanPossible(t, acFanWant) : tg::AC_FAN_AUTO;
      acFanSent = tg::AC_FAN_AUTO;
      if (t > 0 && sendFanMix(t, (uint8_t)(fan == tg::AC_FAN_AUTO ? 0 : fan))) {
        acFanSent = fan;
        did += String(t) + " C, AC fan " + (fan == tg::AC_FAN_HIGH ? "high" : fan == tg::AC_FAN_MEDIUM ? "medium" : fan == tg::AC_FAN_LOW ? "low" : "auto");
      }
      else if (fan != tg::AC_FAN_AUTO && sendFanSignal(t, fan == tg::AC_FAN_HIGH)) {
        acFanSent = fan;
        did += String(t) + " C, AC fan " + (fan == tg::AC_FAN_HIGH ? "high" : "low");
      }
      else if (t > 0 && sendSlot(t)) did += String(t) + " C" + (t != o.setC ? String(" (nearest taught to ") + o.setC + " C)" : String(""));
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
  // the AC's own fan (tg_fan.h); the ceiling fan is a separate output
  s.fanspeed = acFanWant == tg::AC_FAN_LOW ? stdAc::fanspeed_t::kLow : acFanWant == tg::AC_FAN_MEDIUM ? stdAc::fanspeed_t::kMedium
             : acFanWant == tg::AC_FAN_HIGH ? stdAc::fanspeed_t::kHigh : stdAc::fanspeed_t::kAuto;
  s.swingv = stdAc::swingv_t::kAuto;
  s.swingh = stdAc::swingh_t::kOff;
  s.sleep = -1;
  s.clock = -1;
  // Some brands (Hitachi, for one) have a power "toggle" signal: the library needs the AC's state before this
  // command, or every command would flip the power. So it is told what the AC was doing.
  stdAc::state_t before = s;
  before.power = acPowerBelief;
  const bool sent = irac.sendAc(s, &before);
  if (sent) acFanSent = o.acOn ? acFanWant : tg::AC_FAN_AUTO;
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

// ---- the AC fan with a taught remote: extra signals beside the taught ones (see fanLowMask) ----
String fanPath(int temp, bool high) { return String("/f") + roomNo + "_" + temp + (high ? "h" : "l") + ".bin"; }

uint16_t loadFanSignal(int temp, bool high, uint16_t* buf) {
  File f = LittleFS.open(fanPath(temp, high), "r");
  if (!f) return 0;
  const size_t size = f.size();
  size_t r = 0;
  if (size >= 2 && size <= (size_t)RAW_MAX * 2) r = f.read((uint8_t*)buf, size);
  f.close();
  return (uint16_t)(r / 2);
}

String fanSpeedPath(uint8_t f) { return String("/f") + roomNo + "_s" + f + ".bin"; }

uint16_t loadFanSpeed(uint8_t f, uint16_t* buf) {
  File file = LittleFS.open(fanSpeedPath(f), "r");
  if (!file) return 0;
  const size_t size = file.size();
  size_t r = 0;
  if (size >= 2 && size <= (size_t)RAW_MAX * 2) r = file.read((uint8_t*)buf, size);
  file.close();
  return (uint16_t)(r / 2);
}

void scanFanSignals() {
  fanLowMask = fanHighMask = 0;
  for (int t = 16; t <= 30; t++) {
    if (LittleFS.exists(fanPath(t, false))) fanLowMask |= 1UL << t;
    if (LittleFS.exists(fanPath(t, true))) fanHighMask |= 1UL << t;
  }
}

void clearFanSignals() {
  for (int t = 16; t <= 30; t++) { LittleFS.remove(fanPath(t, false)); LittleFS.remove(fanPath(t, true)); }
  for (uint8_t f = 0; f < tgmix::SPEEDS; f++) LittleFS.remove(fanSpeedPath(f));
  fanLowMask = fanHighMask = 0;
  fanMix.clear();
}

// ---- each fan speed taught once, used with every temperature (tg_fanmix.h) ----
void loadFanMix() {
  fanMix.clear();
  for (int t = 16; t <= 30; t++) if (taughtMask & (1UL << t)) { const uint16_t n = loadSlot(t, rawOff); if (n) fanMix.addTemp(rawOff, n); }
  for (uint8_t f = 0; f < tgmix::SPEEDS; f++) {
    uint16_t n = loadFanSpeed(f, rawOff);
    // taught the older way, for one temperature: it holds the same fan speed, so the family need not teach it again
    const uint32_t old = f == 1 ? fanLowMask : f == 3 ? fanHighMask : 0;
    for (int t = 16; !n && t <= 30; t++) if (old & (1UL << t)) n = loadFanSignal(t, f == 3, rawOff);
    if (n) fanMix.addSpeed(f, rawOff, n);
  }
  const int why = fanMix.learn();
  Serial.printf("[fan] speeds known %d, usable with every temperature %d (%d)\n", fanMix.have(), fanMix.ready(), why);
}

bool sendFanMix(int temp, uint8_t f) {
  if (!(fanMix.ready() >> f & 1)) return false;
  const uint16_t n = loadSlot(temp, rawOn);
  if (!n || !fanMix.apply(rawOn, n, f)) return false;
  irrecv.resume();
  irsend.sendRaw(rawOn, n, 38);
  lastEcho = echoOfSlot(n);
  Serial.printf("[ir] %d C with fan speed %d sent, %u timings: %s\n", temp, f, n, lastEcho.c_str());
  return true;
}

// The family pressed the fan button once for this speed and tapped Save.
void fanSpeedSave(uint8_t f) {
  const char* res = "ok";
  const uint16_t want = expectedTempLen(0);
  if (!capLen) res = "none";
  else if (tgcap::damageReason(capBuf, capLen) || (want && capLen != want)) res = "unclear";
  else {
    // tried first, stored only when it fits: a wrong press never replaces a speed that works
    if (!fanMix.addSpeed(f, capBuf, capLen)) res = "unfit";
    else {
      const tgmix::FanMix::Why why = fanMix.learn();
      if (why == tgmix::FanMix::SAME) res = "same";
      else if (why == tgmix::FanMix::NO_READ || why == tgmix::FanMix::NO_SUM) res = "unfit";
      else if (fanMix.have() != (1 << f) && why == tgmix::FanMix::FEW) res = "few";
    }
    if (res[0] == 'o') {
      File file = LittleFS.open(fanSpeedPath(f), "w");
      const size_t size = (size_t)capLen * 2;
      const size_t w = file ? file.write((const uint8_t*)capBuf, size) : 0;
      if (file) file.close();
      if (w != size) { LittleFS.remove(fanSpeedPath(f)); res = "storage"; }
    }
    if (res[0] != 'o') loadFanMix();
  }
  Serial.printf("[fan] teach speed %d: %s (%u timings)\n", f, res, capLen);
  if (strcmp(res, "none")) { capLen = 0; fanTeachHeard = 0; }
  fanTeachRes = res; fanTeachSeq++;
}

// What a taught remote can do of the fan speed wanted at this temperature; auto = its normal signal, as it was taught.
tg::AcFan fanPossible(int temp, tg::AcFan want) {
  if (want != tg::AC_FAN_AUTO && (fanMix.ready() >> want & 1)) return want;
  if (want == tg::AC_FAN_MEDIUM && (fanMix.ready() >> tg::AC_FAN_HIGH & 1)) return tg::AC_FAN_HIGH;
  if (want == tg::AC_FAN_LOW && (fanLowMask & (1UL << temp))) return tg::AC_FAN_LOW;
  if (want >= tg::AC_FAN_MEDIUM && (fanHighMask & (1UL << temp))) return tg::AC_FAN_HIGH;
  return tg::AC_FAN_AUTO;
}

bool sendFanSignal(int temp, bool high) {
  const uint16_t n = loadFanSignal(temp, high, rawOn);
  if (!n) return false;
  irrecv.resume();
  irsend.sendRaw(rawOn, n, 38);
  lastEcho = echoOfSlot(n);
  Serial.printf("[ir] %d C with the AC fan %s sent, %u timings: %s\n", temp, high ? "high" : "low", n, lastEcho.c_str());
  return true;
}

// The family pressed Save: the last press heard is checked like every taught signal and kept as an extra one.
void fanTeachSave(int temp, bool high) {
  const char* res = "ok";
  if (!capLen) res = "none";
  else if (tgcap::damageReason(capBuf, capLen) || (expectedTempLen(temp) && capLen != expectedTempLen(temp))) res = "unclear";
  else {
    // the same as a signal already stored: the fan (or the temperature) on the remote did not change
    for (int s = 16; s <= 30 && res[0] == 'o'; s++)
      if ((taughtMask & (1UL << s)) && slotLen[s] == capLen && sameFrame(rawOff, loadSlot(s, rawOff), capBuf, capLen)) res = s == temp ? "same" : "temp";
    const uint16_t other = loadFanSignal(temp, !high, rawOff);
    if (res[0] == 'o' && other && sameFrame(rawOff, other, capBuf, capLen)) res = "same";
  }
  if (res[0] == 'o') {
    File f = LittleFS.open(fanPath(temp, high), "w");
    const size_t want = (size_t)capLen * 2;
    const size_t w = f ? f.write((const uint8_t*)capBuf, want) : 0;
    if (f) f.close();
    if (w != want) { LittleFS.remove(fanPath(temp, high)); res = "storage"; }
    scanFanSignals();
  }
  Serial.printf("[fan] teach %d C fan %s: %s (%u timings)\n", temp, high ? "high" : "low", res, capLen);
  if (strcmp(res, "none")) { capLen = 0; fanTeachHeard = 0; }
  fanTeachRes = res; fanTeachSeq++;
}

// Teaching is over: the AC also heard those presses, so it is told the right setting again. Never a power signal.
void fanTeachEnd() {
  fanTeachUntil = 0; capLen = 0; fanTeachHeard = 0;
  if (out.acOn && acPowerBelief) relayAtMs = millis() + REMOTE_RELAY_PAUSE_MS;
  sendNow = true;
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
#ifdef USE_BLE_SETUP
    if (fanListening() && !setupActive()) {      // a fan signal is being taught: kept for Save, not taken as a command
      if (heardLen) { memcpy(capBuf, heardRaw, heardLen * sizeof(uint16_t)); capLen = heardLen; if (fanTeachHeard < 250) fanTeachHeard++; }
      irHeardProto = ""; sendNow = true;
      blink(80);
      irrecv.resume();
      return;
    }
#endif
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
    if (helpAnswer.request(dr.active, dr.start, millis())) prefs.putUInt("helpyes", helpAnswer.yesTo);
    Serial.printf("[dr] active=%d start=%u end=%u\n", dr.active, dr.start, dr.end);
    return;
  }
  if (t != T_CMD && t != T_LINE) return;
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
  handleCommand(d, t == T_LINE ? "live line" : "cloud");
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
  if (!strcmp(type, "HI")) {
    // an app far away is open: it gets readings on the live line and the radio stays awake. Without a sensor reading
    // the puck still answers, so the app knows it is there.
    const bool first = !appListening();
    appCloudMs = millis(); if (!appCloudMs) appCloudMs = 1;
    if (isnan(lastC) || millis() - lastReadMs > 15000UL) {
      if (cloudUp) cloudPublish(T_STATUS, "online", true);
      cloudPublish(T_TELEMETRY, noReadingNote());
    } else if (first || (d["now"] | false)) sendNow = true;     // "now": this app has not heard the puck yet
    return;
  }
  if (!strcmp(type, "SAVED")) { rowSaved = d["n"] | 0; return; }   // not a tap: nothing to carry out or to report
  // the last few ids, not only the last one: with quick taps the cloud copy of an older tap can arrive after a newer one
  if (id[0]) {
    sendNow = true;                                // the next reading tells the app this command was carried out
    lastIdMs = millis();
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
    // {list: [[unix seconds, 1 or 0], ...]}, or {inMin, on} from an older app. The family's own choice, so switching the
    // AC on or off here is theirs, not a rule's.
    const uint32_t now = nowEpoch();
    tg::Timers::One more[tg::Timers::MAX];
    int n = 0;
    JsonArray list = d["list"];
    const int inMin = d["inMin"] | -1;
    if (!list.isNull()) {
      if (list.size() <= (size_t)tg::Timers::MAX)
        for (JsonArray one : list) more[n++] = {one[0] | (uint32_t)0, (uint32_t)((one[1] | 0) == 1)};
    } else if (inMin >= 1 && inMin <= 24 * 60) more[n++] = {now + (uint32_t)inMin * 60UL, (uint32_t)((d["on"] | false) ? 1 : 0)};
    if (!timers.add(more, n, now)) { sendEvent("TIMER", "ignored: no clock yet, a time out of range, or the list is full"); return; }
    saveTimers();
    String said = "family set a timer:";
    for (int i = 0; i < n; i++) said += String(i ? ", AC " : " AC ") + (more[i].on ? "on" : "off") + " in " + (more[i].at - now + 30) / 60 + " min";
    sendEvent("TIMER", said);
    sendNow = true;
  } else if (!strcmp(type, "UPDATE")) {
    // The family tapped "Update" in the app. What is offered is read and checked by the cloud task (runUpdate).
    if (updating >= 0 || updateAsked) return;
    const char* v = d["v"] | "";
    const uint32_t next = timers.t[0].at, now = nowEpoch();
    bool setup = false;
#ifdef USE_BLE_SETUP
    setup = bleOn || setupActive();
#endif
    const char* why = !tg::newer(v, FW_VERSION) ? "it is not newer" : !esp_ota_get_next_update_partition(nullptr) ? "no room for a second copy"
                    : tg::notNow(setup, teaching, testOn, next > now ? next - now : next ? 0 : 0xFFFFFFFFUL);
    strlcpy(updateWhy, why ? why : "", sizeof updateWhy);
    if (why) { sendEvent("UPDATE", String("not now: ") + why); sendNow = true; return; }
    strlcpy(updateTo, v, sizeof updateTo);
    byItself = false; updateAsked = true; sendNow = true;
  } else if (!strcmp(type, "TIMER_CANCEL")) {
    // {at: [unix seconds, ...]} = only those, without it = all of them
    const int had = timers.count();
    JsonArray which = d["at"];
    if (which.isNull()) timers.clear();
    else for (JsonVariant at : which) timers.cancel(at | (uint32_t)0);
    if (timers.count() != had) { saveTimers(); sendEvent("TIMER", "family cancelled a timer"); }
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
    pendingChoice = {want >= 0 && !isnan(lastC) && currentMinute() >= 0, want, ctrl.baseSet(), (uint8_t)target, lastC, rh, m, millis(), true, pendingChoice.on ? pendingChoice.was : out.setC};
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
  } else if (!strcmp(type, "CARE")) {
    // Room setup in the app: a baby or an older person sleeps here. The plan then never goes above 26 C.
    brain.setCare(d["on"] | false);
    keepBrain();
    sendEvent("PROFILE", brain.s.care ? "a baby or an older person sleeps here: never above 26 C" : "the 26 C limit for a baby or an older person is off");
    if (!testOn) ctrl.sendNow();
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "START")) {
    // The start numbers of the model shared by all homes, brought by the family app. Without numbers: the family only lets the
    // puck share its own summary. Checked before use; the comfort limits are not part of it.
    if (!sharing) { sharing = true; prefs.putBool("sharing", true); }
    JsonArrayConst w = d["w"].as<JsonArrayConst>();
    if (w.isNull() || (d["v"] | 0) == brain.shared.version) return;
    tg::SharedStart n; n.clear();
    bool ok = w.size() == tg::SharedStart::N;
    n.version = d["v"] | 0; n.homes = d["n"] | 0;
    for (int i = 0; ok && i < tg::SharedStart::N; i++) n.w[i] = w[i] | 0;
    if (!ok || !n.valid()) { sendEvent("PROFILE", "ignored: the shared start was not valid"); return; }
    brain.setShared(n);
    prefs.putBytes("start1", &brain.shared, sizeof(brain.shared));
    keepBrain();
    sendEvent("PROFILE", String("shared start from ") + n.homes + " homes in use");
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "PROFILE_CLEAR")) {
    sharing = false; prefs.putBool("sharing", false);
    if (brain.shared.version) { tg::SharedStart n; n.clear(); brain.setShared(n); prefs.remove("start1"); keepBrain(); }
    cloudProf.clear(); prefs.remove(RK("prof2"));
    sendEvent("PROFILE", "family switched off the cloud comfort profile");
    stepNow = true; sendNow = true;
#if defined(USE_IR) && defined(USE_BLE_SETUP)
  } else if (!strcmp(type, "FAN")) {
    // The family's own fan speed for the AC, kept until they pick auto again or use their remote. Never a power signal.
    const int f = d["f"] | -1;
    if (f < 0 || f > 3 || testOn) return;
    acFanUser = (uint8_t)f;
    prefs.putUChar(RK("fanu"), acFanUser);
    sendEvent("USER_OVERRIDE", String("family app: AC fan ") + (f == 0 ? "auto" : f == 1 ? "low" : f == 2 ? "medium" : "high"));
    acFanNow = true;
    stepNow = true; sendNow = true;
  } else if (!strcmp(type, "BLUETOOTH")) {
#ifdef USE_BLE_SETUP
    pendingBluetooth = true;                       // from a paired phone, from anywhere: setup needs no unplugging
#endif
  } else if (!strcmp(type, "WIFI_LIST") || !strcmp(type, "WIFI_ADD") || !strcmp(type, "WIFI_FORGET") || !strcmp(type, "WIFI_KIND") || !strcmp(type, "WIFI_USE")) {
    // the family's Wi-Fi list, from the app. The password comes locked with the pairing key (unlockText).
#ifdef USE_BLE_SETUP
    wifiListUntil = millis() + 40000UL; if (!wifiListUntil) wifiListUntil = 1;
    sendNow = true;
    String name = d["ssid"] | "";
    name.trim();
    if (!strcmp(type, "WIFI_FORGET")) forgetWifi(name);
    if (!strcmp(type, "WIFI_USE"))
      for (int i = 0; i < wifiCount; i++)
        if (wifiName(i) == name) { wifiNotSeen = -1; wifiUseNext = (int8_t)i; wifiUseAt = (millis() + 800UL) | 1; }   // the answer goes out first
    if (!strcmp(type, "WIFI_KIND"))
      for (int i = 0; i < wifiCount; i++)
        if (wifiName(i) == name) {
          const uint8_t homes = (wifiKeeper.home & ~(1 << i)) | ((d["home"] | false) ? 1 << i : 0);
          if (homes != wifiKeeper.home) { wifiKeeper.home = homes; prefs.putUChar("wifihome", homes); }
        }
    if (!strcmp(type, "WIFI_ADD") && name.length() && name.length() <= 32) {
      String pass;
      if (unlockText(d["n"] | "", d["p"] | "", pass) && (pass.length() == 0 || (pass.length() >= 8 && pass.length() <= 63)))
        saveWifi(name, pass, d["home"] | false, false);
    }
#endif
  } else if (!strcmp(type, "FAN_TEACH")) {
    // listen for a few extra signals of the taught remote (a temperature with the fan on low or high)
    if (!(d["on"] | false)) { if (fanTeachUntil) fanTeachEnd(); return; }
    if (!taught || teaching || setupActive()) { fanTeachRes = "busy"; fanTeachSeq++; sendNow = true; return; }
    if (!fanListening()) { capLen = 0; fanTeachHeard = 0; fanTeachRes = ""; }
    fanTeachUntil = millis() + 180000UL; if (!fanTeachUntil) fanTeachUntil = 1;
    relayAtMs = 0;
    sendNow = true;
  } else if (!strcmp(type, "FAN_SAVE")) {
    const int t = d["t"] | 0, f = d["f"] | -1;
    if (!fanListening() || (t ? t < 16 || t > 30 : f < 0 || f > 3)) return;
    fanTeachUntil = millis() + 180000UL; if (!fanTeachUntil) fanTeachUntil = 1;
    if (t) { fanTeachSave(t, f == 3); loadFanMix(); }     // one temperature with one speed: apps before 1.5.4
    else fanSpeedSave((uint8_t)f);
    sendNow = true;
  } else if (!strcmp(type, "FAN_CLEAR")) {
    clearFanSignals();
    sendNow = true;
#endif
  } else if (!strcmp(type, "TIME")) {
    // nothing to do: the paired phone's signed request has already set the clock if it was missing (checkSigned)
  } else if (!strcmp(type, "LEARN_RESET")) {
    learner.reset(); nudge = 0; pendingChoice.on = false;
    prefs.putBytes(RK("learn2"), &learner, sizeof(learner));
    brain.reset(); prefs.putBytes(RK("brain1"), &brain.s, sizeof(brain.s));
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
    if (!testOn) brain.again();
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
    if (helpAnswer.request(dr.active, dr.start, millis())) prefs.putUInt("helpyes", helpAnswer.yesTo);
    Serial.printf("[dr] from the app: active=%d start=%u end=%u\n", dr.active, dr.start, dr.end);
    stepNow = true;
  } else if (!strcmp(type, "EVENT_REPLY")) {
    bool accept = d["accept"] | true;
    if (helpAnswer.reply(accept, dr.active, dr.start, millis())) prefs.putUInt("helpyes", helpAnswer.yesTo);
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
    static uint8_t noClock = 0;       // the live line works without a clock (a paired phone's command sets it): no endless wait
    if (++noClock >= 3) { noClock = 0; if (!mqttFails) mqttFails = 1; }
    return;
  }
  String id = String(DEVICE_ID) + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  if (mqtt.connect(id.c_str(), MQTT_USER, MQTT_PASSWORD, T_STATUS.c_str(), 1, true, "offline")) {
    mqtt.publish(T_STATUS.c_str(), "online", true);
    mqtt.subscribe(T_CMD.c_str(), 1);
    mqtt.subscribe(T_DR.c_str(), 1);
    cloudIsBack();
    cloudUp = true;
    sendNow = true;                   // the first reading goes out at once, right behind "online"
    mqttFails = 0; mqttWorkedHere = true; lineNetNote = 0;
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
#ifndef LINE_HOST
    static bool probed = false;
    if (!probed) { probed = true; tlsProbe("mqtt", MQTT_HOST, MQTT_PORT, MQTT_ROOT_CA); }
#endif
  }
}

#ifdef LINE_HOST
// The live line (tg_line.h): opened when this Wi-Fi blocks the MQTT ports. Used by the cloud task only. Commands from it
// go the same way as MQTT ones: into the inbox, then the signature check. The channel's name comes from the pairing key.
String localKeyHex();
class LiveLine {
 public:
  uint32_t opened = 0;

  bool open() {
    close();
    if (!topic_.length()) {
      uint8_t mac[32]; char hex[33];
      static const char* label = "thandagrid line v1";
      mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), localKey, sizeof(localKey), (const uint8_t*)label, strlen(label), mac);
      for (int i = 0; i < 16; i++) snprintf(hex + 2 * i, 3, "%02x", mac[i]);
      topic_ = String("realtime:tg-") + hex;
    }
    net_.setCACert(HTTPS_ROOT_CA);
    net_.setTimeout(8);
    net_.setHandshakeTimeout(10);
    if (!net_.connect(LINE_HOST, 443)) {
      char why[80] = ""; net_.lastError(why, sizeof why);
      Serial.printf("[line] could not open, free heap %u, largest block %u %s\n", ESP.getFreeHeap(), ESP.getMaxAllocHeap(), why);
      net_.stop();
      return false;
    }
    uint8_t raw[16]; char key[32]; size_t n = 0;
    esp_fill_random(raw, sizeof raw);
    mbedtls_base64_encode((uint8_t*)key, sizeof key, &n, raw, sizeof raw); key[n] = 0;
    net_.print(String("GET /realtime/v1/websocket?apikey=") + LINE_KEY + "&vsn=1.0.0 HTTP/1.1\r\nHost: " + LINE_HOST +
               "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: " + key + "\r\n\r\n");
    char tail[5] = "", head[16] = ""; size_t got = 0;
    const uint32_t start = millis();
    while (strcmp(tail, "\r\n\r\n")) {
      if (millis() - start > 8000UL || got > 4000 || (!net_.connected() && !net_.available())) { Serial.println("[line] no answer"); net_.stop(); return false; }
      const int b = net_.available() ? net_.read() : -1;
      if (b < 0) { vTaskDelay(1); continue; }
      if (got < sizeof(head) - 1) { head[got] = (char)b; head[got + 1] = 0; }
      got++;
      memmove(tail, tail + (strlen(tail) == 4 ? 1 : 0), 4); const size_t e = strlen(tail); tail[e] = (char)b; tail[e + 1] = 0;
    }
    if (!strstr(head, " 101")) { Serial.printf("[line] refused: %s\n", head); net_.stop(); return false; }
    in_.reset();
    opened = heardMs_ = beatMs_ = millis();
    joined_ = false; open_ = true;
    return text(topic_, "phx_join", "{\"config\":{\"broadcast\":{\"ack\":false,\"self\":false},\"presence\":{\"key\":\"\"},\"postgres_changes\":[],\"private\":false}}");
  }

  void close() {
    if (open_) net_.stop();
    open_ = joined_ = false; lineUp = false;
  }

  bool isOpen() const { return open_; }

  /** Reads what has arrived. False when the line is closed. */
  bool loop() {
    if (!open_) return false;
    uint8_t buf[256];
    int n;
    while (open_ && net_.available() > 0 && (n = net_.read(buf, sizeof buf)) > 0) {
      heardMs_ = millis();
      for (int i = 0; i < n && open_; i++) if (in_.feed(buf[i])) message();
      if (in_.bad) { Serial.println("[line] the stream makes no sense"); close(); }
    }
    const uint32_t now = millis();
    if (open_ && now - beatMs_ > 25000UL) { beatMs_ = now; text("phoenix", "heartbeat", "{}"); }
    if (open_ && (!net_.connected() || now - heardMs_ > 60000UL || (!joined_ && now - opened > 10000UL))) { Serial.println("[line] lost"); close(); }
    return open_;
  }

  /** One message to the apps on the channel. */
  void send(const char* event, const char* json) {
    if (!joined_) return;
    String b; b.reserve(strlen(json) + 64);
    b += "{\"type\":\"broadcast\",\"event\":\""; b += event; b += "\",\"payload\":"; b += json; b += "}";
    text(topic_, "broadcast", b.c_str());
  }

 private:
  PuckTls net_;
  tg::WsReader<1600> in_;
  String topic_;
  uint32_t heardMs_ = 0, beatMs_ = 0, ref_ = 0;
  bool open_ = false, joined_ = false;

  bool frame(uint8_t op, const uint8_t* data, size_t len) {
    uint8_t mask[4]; esp_fill_random(mask, 4);
    uint8_t* f = (uint8_t*)malloc(len + 8);
    if (!f) return false;
    const size_t h = tg::wsHead(f, op, len, mask);
    for (size_t i = 0; i < len; i++) f[h + i] = data[i] ^ mask[i & 3];
    const bool ok = net_.write(f, h + len) == h + len;
    free(f);
    if (!ok) close();
    return ok;
  }
  bool text(const String& topic, const char* event, const char* payload) {
    String m; m.reserve(strlen(payload) + 120);
    m += "{\"topic\":\""; m += topic; m += "\",\"event\":\""; m += event; m += "\",\"payload\":"; m += payload;
    m += ",\"ref\":\""; m += ++ref_; m += "\"}";
    return frame(tg::WS_TEXT, (const uint8_t*)m.c_str(), m.length());
  }
  void message() {
    if (in_.op == tg::WS_PING) { frame(tg::WS_PONG, in_.controlBytes(), in_.controlLen()); return; }
    if (in_.op == tg::WS_CLOSE) { close(); return; }
    if (in_.op != tg::WS_TEXT) return;
    JsonDocument d;
    if (deserializeJson(d, (const char*)in_.body, in_.len) || topic_ != (d["topic"] | "")) return;
    const char* event = d["event"] | "";
    if (!strcmp(event, "phx_reply")) {
      if (strcmp(d["payload"]["status"] | "", "ok")) { if (!joined_) { Serial.println("[line] join refused"); close(); } }
      else if (!joined_) {
        cloudIsBack();
        joined_ = true; lineUp = true; sendNow = true;   // an open app sees at once that the puck is back
        if (!mqttWorkedHere) lineNetNote = 1;
        Serial.printf("[line] open, %lu s after power-on\n", millis() / 1000UL);
        if (!bootSent) { bootSent = true; sendEvent("BOOT", String("firmware ") + FW_VERSION + ", " + SENSOR_NAME + ", live line " + millis() / 1000UL + " s after power-on, memory free " + ESP.getFreeHeap() + ", largest block " + ESP.getMaxAllocHeap()); }
      }
    } else if (!strcmp(event, "phx_close") || !strcmp(event, "phx_error")) close();
    else if (!strcmp(event, "broadcast") && !strcmp(d["payload"]["event"] | "", "cmd")) {
      String c; serializeJson(d["payload"]["payload"], c);
      CloudOut m{strdup(T_LINE), c.length() <= 1000 ? strdup(c.c_str()) : nullptr, false};
      if (!m.topic || !m.body || xQueueSend(cloudInQ, &m, 0) != pdTRUE) { free(m.topic); free(m.body); }
    }
  }
};
LiveLine line;
uint32_t lastLineTry = 0;
uint8_t lineFails = 0;

// Which of the two this Wi-Fi gets. MQTT first; where it is blocked, the live line. While nobody uses the app, MQTT is
// tried again every 15 minutes, in case it was only a passing fault.
void keepLine() {
  if (!useLine) {
    if (mqttFails >= (mqttWorkedHere ? 3 : 1)) { useLine = true; lineFails = 0; lastLineTry = 0; Serial.println("[line] MQTT is not reached on this Wi-Fi: using the live line"); }
    else return;
  }
  if (line.loop()) {
    lineFails = 0;
    if (millis() - line.opened < 15UL * 60000UL || appListening()) return;
    line.close();
  } else {
    if (lastLineTry && millis() - lastLineTry < 3000UL * (lineFails + 1)) return;
    if (lineFails < 3) {
      webMemBeforeLive(lineFails);
      if (!line.open()) lineFails++;
      lastLineTry = millis(); if (!lastLineTry) lastLineTry = 1;
      return;
    }
  }
  useLine = false; mqttFails = 0; mqttWorkedHere = false; lastMqttTry = millis() - 60000UL;   // MQTT once more
}
#endif

// What waits to be published goes out on whichever is open.
void drainCloudOut() {
  CloudOut o;
  while (xQueueReceive(cloudOutQ, &o, 0) == pdTRUE) {
    if (cloudUp) mqtt.publish(o.topic, o.body, o.retain);
#ifdef LINE_HOST
    else if (lineUp && T_TELEMETRY == o.topic) line.send("telemetry", o.body);
#endif
    free(o.topic); free(o.body);
  }
}

// DISCOM grid help request over HTTPS (port 443), only while MQTT is not connected: some networks block the MQTT
// ports. Asked once a minute; a change goes to the main loop like an MQTT message (cloudMessage, T_DR_HTTPS).
// Asked on the connection that just saved a row, so it costs no new one; alone only when nothing was saved for a while.
bool postsWait();
void pollDrOverHttps(WebLink* saved) {
  static uint32_t lastAsk = 0;
  static String lastBody = "-";
  if (cloudUp || (lastAsk && millis() - lastAsk < (saved ? 45000UL : 90000UL))) return;
  if (!saved && (postsWait() || (lineUp && !webMem[0]))) return;   // taps first; no room beside the live line: the next save asks
  lastAsk = millis();
  if (!saved) lendWebMem();
  String url = API_TELEMETRY_URL;
  const int at = url.indexOf("/api/");
  if (at < 0) return;
  url = url.substring(0, at) + "/api/dr?feeder=" + FEEDER_ID;
  std::unique_ptr<WebLink> own(saved ? nullptr : new WebLink());
  WebLink& web = saved ? *saved : *own;
  HTTPClient& http = web.http;
  if (!web.begin(url)) return;
  http.collectHeaders(DATE_HEADER, 1);
  const int code = http.GET();
  if (code > 0) clockFromWebsite(http.header("Date"));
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
  if (!saved) { own.reset(); if (cloudUp || lineUp) keepWebMem(); }
}

// Saves one row on the website. If there is no memory for a second secure connection after all, MQTT is closed for the few
// seconds this takes and opens again right after, at most once a minute.
// An event that could not be saved goes back to the front and is tried again: what the family did is not dropped. A reading
// is not: the next one is a minute away. The family's answer to the DISCOM does not wait for the minute to pass.
uint32_t keptMs = 0, keptWait = 0;              // no web posts until keptWait ms after keptMs
// Saving takes the cloud task a few seconds, and a tap would wait for it: while the family is pressing buttons it is put
// off, for 45 s at most. Their answer to the DISCOM is not.
bool postsWait() {
  if (millis() - keptMs < keptWait) return true;
  if (justBack() && !appListening() && !answerWaiting && (cloudUp || lineUp)) return true;
  static uint32_t since = 0;
  if (answerWaiting || !(cloudUp || lineUp) || !cmdAtMs || millis() - cmdAtMs > 6000UL) { since = 0; return false; }
  if (!since) since = millis();
  return millis() - since < 45000UL && uxQueueMessagesWaiting(cloudPostQ) < 20;
}
void keepEvent(const String& body, uint32_t wait) {
  CloudOut m{nullptr, strdup(body.c_str()), false};
  if (!m.body || xQueueSendToFront(cloudPostQ, &m, 0) != pdTRUE) free(m.body);
  keptMs = millis(); keptWait = wait;
}
bool isEventRow(const String& body) { return body.indexOf("\"kind\":\"event\"") >= 0; }

bool saveOrKeep(const String& body, WebLink& web) {
  const bool answered = postJson(body, web);
  if (answered && webLastCode < 500) return true;
  if (!isEventRow(body)) return answered;
  keepEvent(body, 5000);
  return false;
}

// Everything that waits, on the one connection, for at most `forMs`. A live connection is served in between, and a new
// tap stops it: the rest waits.
void saveWaiting(WebLink& web, uint32_t forMs) {
  const uint32_t start = millis();
  const bool live = cloudUp || lineUp;
  CloudOut m;
  while (millis() - start < forMs && WiFi.status() == WL_CONNECTED) {
#ifdef LINE_HOST
    if (lineUp) line.loop();
#endif
    if (cloudUp) cloudUp = mqtt.loop();
    if (live && !cloudUp && !lineUp) break;      // the live connection dropped: opening it again comes first
    if (live) { vTaskDelay(pdMS_TO_TICKS(20)); drainCloudOut(); }   // the main loop acts on what came in
    if (postsWait() || xQueueReceive(cloudPostQ, &m, 0) != pdTRUE) break;
    const String body(m.body);
    free(m.topic); free(m.body);
    if (body.indexOf("EVENT_REPLY") >= 0) answerWaiting = false;
    if (!saveOrKeep(body, web)) break;
  }
}

// While an app is open it saves the rows for the puck: the puck has memory for one secure connection, and saving by itself
// would close the live line for some seconds. Each row is signed with the website's secret, which the app does not have, so
// the website knows it is the puck's own. One row at a time, until the app says it is saved.
struct Handed { char* body = nullptr; uint32_t n = 0, sentMs = 0; uint8_t tries = 0; } handed;
uint32_t handOffMs = 0;                          // when the app last could not save (an older app or website), 0 = never
void takeBackRow() {
  if (!handed.body) return;
  CloudOut m{nullptr, handed.body, false};
  handed.body = nullptr;
  if (xQueueSendToFront(cloudPostQ, &m, 0) != pdTRUE) free(m.body);
}
void sendHandedRow() {
  uint8_t mac[32]; char sign[65];
  mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), (const uint8_t*)API_SECRET, strlen(API_SECRET),
                  (const uint8_t*)handed.body, strlen(handed.body), mac);
  for (int i = 0; i < 32; i++) snprintf(sign + 2 * i, 3, "%02x", mac[i]);
  JsonDocument d;
  JsonObject o = d["save"].to<JsonObject>();
  o["n"] = handed.n; o["b"] = (const char*)handed.body; o["s"] = (const char*)sign;
  String out; serializeJson(d, out);
  handed.sentMs = millis(); handed.tries++;
  cloudPublish(T_TELEMETRY, out);
}
// True: an open app takes care of what is to be saved, the live line stays as it is.
bool appSavesRows() {
  if (!appListening() || !(cloudUp || lineUp)) { takeBackRow(); return false; }
  if (handed.body) {
    if (rowSaved == handed.n) { free(handed.body); handed.body = nullptr; handOffMs = 0; webSaved++; }
    else if (millis() - handed.sentMs < 7000UL) return true;
    else if (handed.tries < 2) { sendHandedRow(); return true; }
    else { takeBackRow(); handOffMs = millis() | 1; Serial.println("[http] the open app could not save for the puck: the rows wait until it is closed"); }
  }
  // The live line is never closed for saving while an app is open: a tap would be lost. Only the family's answer to the
  // DISCOM may do that. The list keeps the newest rows; the app is asked again every minute.
  if (handOffMs && millis() - handOffMs < 60000UL) return !answerWaiting;
  CloudOut m;
  if (xQueueReceive(cloudPostQ, &m, 0) != pdTRUE) return true;
  free(m.topic);
  if (strstr(m.body, "EVENT_REPLY")) answerWaiting = false;
  static uint32_t n = 0;
  if (!n) n = esp_random() >> 8;
  handed.body = m.body; handed.n = ++n; handed.tries = 0;
  sendHandedRow();
  return true;
}

WebLink* webKept = nullptr;                      // the connection to the website, kept between saves while an app is open
uint32_t webKeptMs = 0;
void dropWebLink() { delete webKept; webKept = nullptr; }
#ifdef USE_BLE_SETUP
bool netAnswers() { return cloudUp || lineUp || bleOn || (webLastCode > 0 && webSaved); }
#endif

// Is there a newer version for this puck? Asked on a website connection that is open anyway. Only the version is read here;
// the signature is checked before the download (readOffer). False when the website did not answer.
bool askForNews(WebLink& web) {
  String url = API_TELEMETRY_URL;
  const int at = url.indexOf("/api/");
  if (at < 0 || !web.begin(url.substring(0, at) + "/api/firmware?device=" + DEVICE_ID)) return false;
  web.http.addHeader("x-tg-secret", API_SECRET);
  const int code = web.http.GET();
  JsonDocument d;
  const bool read = code == 200 && !deserializeJson(d, web.http.getString());
  web.http.end();
  newsAskMs = millis() + tg::nextAskMs(read, esp_random());
  if (read) {
    const char* v = d["v"] | "";
    if (strcmp(v, newsV)) newsFails = 0;
    strlcpy(newsV, v, sizeof newsV);
    newsReady = tg::tryByItself(newsV, FW_VERSION, prefs.getString("updbad", "").c_str(), prefs.getInt("updbadn", 0), newsFails);
    Serial.printf("[update] asked the website: %s\n", newsReady ? newsV : "nothing new to install");
  }
  return code > 0;
}

// An empty body saves nothing: it only asks for news.
void saveOnWebsite(const String& body) {
  static uint32_t lastPause = 0;
  const bool answer = body.indexOf("EVENT_REPLY") >= 0;
  if (answer) answerWaiting = false;
  const bool live = cloudUp || lineUp;
  if (live && !webMem[0] && !webKept) keepWebMem();     // the memory may be free again since the last time
  const bool noRoom = live && !webMem[0] && !webKept;   // a second secure connection cannot open: do not lose time trying
  lendWebMem();
  bool saved = false;
  if (!live || !noRoom) {
    if (!webKept) webKept = new WebLink();
    WebLink& web = *webKept;
    if (!body.length()) saved = askForNews(web);
    else if (!live) saved = saveOrKeep(body, web);
    else saved = postJson(body, web) && (webLastCode < 500 || !isEventRow(body));
    if (saved) { saveWaiting(web, live ? 15000 : 4000); if (!live || !postsWait()) pollDrOverHttps(&web); if (newsDue() && !postsWait()) askForNews(web); }
    // while an app is open the connection stays, if there is memory for it: the next save then holds up no tap
    webKeptMs = millis();
    if (!saved || !live || !appListening() || ESP.getFreeHeap() < 25000 || ESP.getMaxAllocHeap() < 7000) dropWebLink();
  }
  if (!live) return;
  if (saved) { if (!webKept && (cloudUp || lineUp)) keepWebMem(); return; }
  // No memory for a second connection: the live one closes for the few seconds this takes. While an app is open that is at
  // most every 3 minutes, and what is to be saved waits for it, readings too.
  if (answer || !lastPause || millis() - lastPause > (appListening() ? 180000UL : 60000UL)) {
    lastPause = millis();
    Serial.println("[http] the live connection closed for a moment to save on the website");
    drainCloudOut();                             // what is waiting to be published goes first
    vTaskDelay(pdMS_TO_TICKS(60));
#ifdef LINE_HOST
    line.close(); lastLineTry = 0;
#endif
    pausedToSave = true;
    if (cloudUp) { mqtt.disconnect(); mqttNet.stop(); }
    cloudUp = false;
    {
      WebLink web;
      if (!body.length()) askForNews(web);
      else if (saveOrKeep(body, web)) { saveWaiting(web, 4000); pollDrOverHttps(&web); if (newsDue()) askForNews(web); }
    }
    lastMqttTry = millis() - 20000UL;            // connect again at once
  } else if (body.length()) keepEvent(body, 2000);                  // closed only a moment ago: this waits its turn
  if (cloudUp || lineUp) keepWebMem();
}

// Some phone hotspots do not answer the puck's name lookups, and some routers (the college one) block Google's name server:
// a lookup then hung for many seconds before the second server was asked. So both are asked, and the first to answer leads.
void setDns(bool ownFirst) {
  ip_addr_t google, own;
  IP_ADDR4(&google, 8, 8, 8, 8);
  const IPAddress o(ownDns);
  if (!ownDns || o == IPAddress(8, 8, 8, 8)) { dns_setserver(0, &google); return; }
  IP_ADDR4(&own, o[0], o[1], o[2], o[3]);
  dns_setserver(0, ownFirst ? &own : &google);
  dns_setserver(1, ownFirst ? &google : &own);
}
void pickDns() {
  if (!ownDns) return;
  // "where is vercel.app", as a plain DNS question
  static const uint8_t ask[] = {0x54, 0x47, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 6, 'v', 'e', 'r', 'c', 'e', 'l', 3, 'a', 'p', 'p', 0, 0, 1, 0, 1};
  const IPAddress own(ownDns), google(8, 8, 8, 8);
  WiFiUDP udp;
  if (!udp.begin(20000 + esp_random() % 20000)) return;
  bool found = false, ownFirst = true;
  for (int go = 0; go < 3 && !found; go++) {
    for (const IPAddress& to : {own, google}) if (udp.beginPacket(to, 53)) { udp.write(ask, sizeof ask); udp.endPacket(); }
    for (const uint32_t start = millis(); millis() - start < 400UL && !found; vTaskDelay(pdMS_TO_TICKS(10))) {
      uint8_t a[12];
      if (udp.parsePacket() < 12 || udp.read(a, sizeof a) < 12 || a[0] != 0x54 || a[1] != 0x47 || (a[3] & 15) || !(a[6] | a[7])) continue;
      found = true; ownFirst = udp.remoteIP() == own;
    }
  }
  udp.stop();
  if (found) setDns(ownFirst);
  Serial.printf("[wifi] name lookups: %s\n", !found ? "nobody answered yet" : ownFirst ? "the network's own server first" : "8.8.8.8 first");
}

// The cloud task: keeps the secure MQTT connection, publishes, and sends the web posts. It may block for seconds
// when the internet is slow or missing; nothing else waits for it.
// Reads what the website offers this puck. The signature covers the puck's own name, the version, the size and the file's fingerprint.
bool readOffer(const String& base, uint32_t& size, String& sha) {
  std::unique_ptr<WebLink> web(new WebLink());
  if (!web->begin(base + "?device=" + DEVICE_ID)) return false;
  web->http.addHeader("x-tg-secret", API_SECRET);
  if (web->http.GET() != 200) return false;
  JsonDocument d;
  if (deserializeJson(d, web->http.getString())) return false;
  web->http.end();
  const char *v = d["v"] | "", *s = d["sha"] | "", *sig = d["sig"] | "";
  size = d["size"] | 0;
  if (strcmp(v, updateTo) || !tg::newer(v, FW_VERSION) || !tg::shaOk(s)) return false;
  char text[180]; tg::updateText(text, sizeof text, DEVICE_ID, v, size, s);
  uint8_t hash[32], raw[80]; size_t n = 0;
  mbedtls_sha256_ret((const uint8_t*)text, strlen(text), hash, 0);
  if (mbedtls_base64_decode(raw, sizeof raw, &n, (const uint8_t*)sig, strlen(sig))) return false;
  mbedtls_pk_context pk; mbedtls_pk_init(&pk);
  const bool ok = !mbedtls_pk_parse_public_key(&pk, (const uint8_t*)tg::UPDATE_PUBLIC_KEY, sizeof tg::UPDATE_PUBLIC_KEY) &&
                  !mbedtls_pk_verify(&pk, MBEDTLS_MD_SHA256, hash, sizeof hash, raw, n);
  mbedtls_pk_free(&pk);
  if (!ok) { strlcpy(updateWhy, "the signature is not ours", sizeof updateWhy); return false; }
  sha = s;
  return true;
}

// Every piece of the download goes straight into the free half of the program memory, and into the fingerprint.
class UpdateSink : public Stream {
 public:
  UpdateSink(esp_ota_handle_t o, mbedtls_sha256_context& s, uint32_t n) : ota(o), sum(s), size(n) {}
  uint32_t have = 0; bool broken = false;
  size_t write(const uint8_t* b, size_t n) override {
    if (broken || have + n > size || esp_ota_write(ota, b, n) != ESP_OK) { broken = true; return 0; }
    mbedtls_sha256_update_ret(&sum, b, n);
    have += n; updating = (int8_t)(have * 100ULL / size);
    return n;
  }
  size_t write(uint8_t b) override { return write(&b, 1); }
  int available() override { return 0; }
  int read() override { return -1; }
  int peek() override { return -1; }
 private:
  esp_ota_handle_t ota; mbedtls_sha256_context& sum; uint32_t size;
};

// Downloads beside the running program and switches over only when every byte is right. A dropped connection goes on where it was.
bool runUpdate() {
  String base = API_TELEMETRY_URL;
  const int at = base.indexOf("/api/");
  if (at < 0) return false;
  base = base.substring(0, at) + "/api/firmware";
  const esp_partition_t* part = esp_ota_get_next_update_partition(nullptr);
  uint32_t size = 0; String sha;
  strlcpy(updateWhy, "the update could not be read", sizeof updateWhy);
  for (int go = 0; go < 3 && !sha.length(); go++) { if (readOffer(base, size, sha)) break; vTaskDelay(pdMS_TO_TICKS(1500)); }
  if (!sha.length() || !part) return false;
  if (size < 100000 || size > part->size) { strlcpy(updateWhy, "the file does not fit", sizeof updateWhy); return false; }
  esp_ota_handle_t ota = 0;
  if (esp_ota_begin(part, OTA_WITH_SEQUENTIAL_WRITES, &ota) != ESP_OK) { strlcpy(updateWhy, "the memory could not be opened", sizeof updateWhy); return false; }
  mbedtls_sha256_context sum; mbedtls_sha256_init(&sum); mbedtls_sha256_starts_ret(&sum, 0);
  UpdateSink sink(ota, sum, size);
  uint32_t& have = sink.have; bool& broken = sink.broken;
  for (int go = 0; go < 8 && have < size && !broken; go++) {
    if (go) vTaskDelay(pdMS_TO_TICKS(2000));
    std::unique_ptr<WebLink> web(new WebLink());
    if (WiFi.status() != WL_CONNECTED || !web->begin(base + "?device=" + DEVICE_ID + "&file=" + updateTo + "&from=" + have)) continue;
    web->http.addHeader("x-tg-secret", API_SECRET);
    if (web->http.GET() == 200) web->http.writeToStream(&sink);      // whole or in pieces, as the website sends it
    web->http.end();
  }
  uint8_t got[32]; mbedtls_sha256_finish_ret(&sum, got); mbedtls_sha256_free(&sum);
  char hex[65]; for (int i = 0; i < 32; i++) snprintf(hex + 2 * i, 3, "%02x", got[i]);
  if (have != size || sha != hex) { esp_ota_abort(ota); strlcpy(updateWhy, broken ? "the memory could not be written" : have != size ? "the internet connection broke off" : "the file was damaged on the way", sizeof updateWhy); return false; }
  if (esp_ota_end(ota) != ESP_OK || esp_ota_set_boot_partition(part) != ESP_OK) { strlcpy(updateWhy, "the new version was refused", sizeof updateWhy); return false; }
  updateWhy[0] = 0;
  return true;
}

void cloudTask(void*) {
  for (;;) {
    if (updateAsked) {
      // the live connection closes: one secure connection at a time has the memory it needs
      dropWebLink(); lendWebMem();
      if (cloudUp) { mqtt.disconnect(); cloudUp = false; }
#ifdef LINE_HOST
      line.close();
#endif
      updating = 0; updateAsked = false;
      vTaskDelay(pdMS_TO_TICKS(300));          // the main loop finishes what it is sending to the AC
      Serial.printf("[update] to %s, free heap %u\n", updateTo, ESP.getFreeHeap());
      if (runUpdate()) { Serial.println("[update] written and checked: restarting"); updateDone = true; for (;;) vTaskDelay(1000); }
      Serial.printf("[update] did not work: %s\n", updateWhy);
      updating = -1;
      if (byItself) { newsFails++; newsAskMs = millis() + tg::nextAskMs(false, esp_random()); }
      sendEvent("UPDATE", String("did not work, ") + FW_VERSION + " goes on: " + updateWhy);
      if (byItself) updateWhy[0] = 0;          // nobody asked for it: the app has nothing to say about it
      sendNow = true;
    }
    bool ready = WiFi.status() == WL_CONNECTED && netSeen;
#ifdef USE_BLE_SETUP
    if (bleOn) ready = false;         // not enough memory for TLS until Bluetooth setup is off
#endif
    if (!ready) {
      dropWebLink();
      lendWebMem();
      // a clean goodbye does not make the cloud say "offline" by itself, and the app would go on believing "online"
      if (cloudUp) { if (WiFi.status() == WL_CONNECTED) mqtt.publish(T_STATUS.c_str(), "offline", true); mqtt.disconnect(); cloudUp = false; }
#ifdef LINE_HOST
      line.close();
#endif
      CloudOut m;                     // MQTT messages are only useful live: drop them; web posts wait
      while (xQueueReceive(cloudOutQ, &m, 0) == pdTRUE) { free(m.topic); free(m.body); }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }
    if (dnsAsk) { dnsAsk = false; pickDns(); }
    // given back when the live connection dropped (it needs the memory to open again) or nothing was saved for a while
    if (webKept && ((!cloudUp && !lineUp) || !appListening() || millis() - webKeptMs > 100000UL)) {
      dropWebLink();
      if (cloudUp || lineUp) keepWebMem();
    }
    if (!useLine) {
      if (!mqtt.connected()) {        // set aside first; after a failed try MQTT gets all the memory
        webMemBeforeLive(mqttFails);
      }
      ensureMqtt();
      cloudUp = mqtt.loop();
      cloudState = mqtt.state();
    }
#ifdef LINE_HOST
    if (!cloudUp) keepLine();
#endif
    if (netLostMs && (cloudUp || lineUp)) { netMoveMs = millis() - netLostMs; netLostMs = 0; Serial.printf("[wifi] back in the cloud %.1f s after the connection was lost\n", netMoveMs / 1000.0); }
    drainCloudOut();
    CloudOut m;
    const bool handing = appSavesRows();
    if (!handing) pollDrOverHttps(nullptr);      // an open app passes the DISCOM's request on itself
    if (!handing && !postsWait() && xQueueReceive(cloudPostQ, &m, 0) == pdTRUE) {
      String body(m.body);
      free(m.topic); free(m.body);
      saveOnWebsite(body);
    } else if (newsDue() && millis() - newsAskMs > 30000UL && !handing && !appListening() && !postsWait()) {
      newsAskMs = millis() + tg::nextAskMs(false, esp_random());   // nothing was saved for a while (no sensor): ask on its own
      saveOnWebsite(String());
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

// ---------- telemetry ----------
// The family's timers in the order of time; an older app knows only the next one
void addTimers(JsonDocument& d) {
  JsonArray tl = d["timers"].to<JsonArray>();
  for (int i = 0; i < timers.count(); i++) { JsonArray one = tl.add<JsonArray>(); one.add(timers.t[i].at); one.add(timers.t[i].on); }
  if (timers.t[0].at) { d["timerAt"] = timers.t[0].at; d["timerOn"] = timers.t[0].on == 1; }
}
// the last commands carried out: the app sends a command again until it sees it here
void addAck(JsonDocument& d) {
  JsonArray ack = d["ack"].to<JsonArray>();
  if (lastIdMs && millis() - lastIdMs < 30000UL)
    for (int i = 5; i < 8; i++) { const String& id = lastIds[(lastIdNext + i) % 8]; if (id.length()) ack.add(id); }
}
// Which version runs, and how an update over Wi-Fi is going
void addUpdate(JsonDocument& d) {
  if (esp_ota_get_next_update_partition(nullptr)) d["ota"] = 1;     // this puck can be updated without a cable
  if (updating >= 0 || updateAsked) d["upd"] = updating < 0 ? 0 : (int)updating;
  if (updateWhy[0]) d["updWhy"] = updateWhy;
}
// What the app gets when the sensor does not answer: no temperature, but a command still counts, the timers still show,
// and the puck can still be updated
String noReadingNote() {
  JsonDocument d;
  d["error"] = "no fresh reading";
  d["room"] = roomNo;
  d["fw"] = FW_VERSION;
  addTimers(d);
  addUpdate(d);
  addAck(d);
  String s; serializeJson(d, s);
  return s;
}

void sendTelemetry(bool asked) {
  if (isnan(lastC) || millis() - lastReadMs > 15000UL) {   // an old value is never sent again as a new reading
    if (asked || updating >= 0) cloudPublish(T_TELEMETRY, noReadingNote());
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
  if ((learner.examples() || cloudProf.valid() || brain.known()) && !isnan(lastC) && currentMinute() >= 0)
    d["learnC"] = brain.known() ? brain.own() - 24 : (int)tg::blendOffset(learner, cloudProf, lastC, (uint8_t)constrain(lastRH, 0, 100), (uint16_t)currentMinute());
  if (cloudProf.valid()) { d["profAt"] = cloudProf.at; d["profN"] = cloudProf.n; }   // the cloud profile in use
  // the whole-day plan: what it wants now, its highest setting, the 26 C room, and the last easy minutes before they switch off
  d["plan"] = brain.s.usual ? 2 : 1;                    // 2 = it knows this family's usual setting
  if (brain.s.usual) d["usual"] = brain.s.usual;
  d["planC"] = ctrl.planSet();
  if (!testOn && currentMinute() >= 0) { const int8_t* day = brain.day(); JsonArray a = d["day"].to<JsonArray>(); for (int i = 0; i < tg::Brain::PARTS; i++) a.add(day[i]); }
  if (brain.s.care) d["care"] = 1;
  if (brain.coasting()) d["ease"] = 1;
  if (nudge) d["nudge"] = nudge;
  d["wish"] = (testOn ? testCtrl : ctrl).wishSet();     // the family's own temperature now; the plan moves around it
  addTimers(d);
  // where a tap can change nothing: 1 = no cooler (already the coldest, or cooling fast), 2 = no warmer
  if (out.acOn && !testOn) {
    const int lim = out.setC <= 16 || out.mode == tg::COOL_FAST ? 1 : out.setC >= 30 ? 2 : 0;
    if (lim) d["lim"] = lim;
  }
#ifdef USE_IR
  bool halfTaught = teaching;       // in the middle of teaching the list is only half filled: not reported then, the app
#ifdef USE_BLE_SETUP               // would show it as "not taught yet" on Home until the next reading
  halfTaught = teaching && setupActive();   // left half way: what is missing is reported again
#endif
  if (taught && !halfTaught) {
    // the settings the rules can choose for this family: any of those not taught is listed so the app can ask for it
    const int wish = ctrl.wishSet();
    JsonArray miss = d["teach"].to<JsonArray>();
    for (int c = max(16, wish - 1); c <= max(wish + 1, min(wish + 5, brain.top())); c++) if (!(taughtMask & (1UL << c))) miss.add(c);
  }
#endif
#ifdef USE_IR
  // the AC's own fan: 2 = every speed (a known brand), 1 = with the extra signals of a taught remote, 0 = not possible
  d["fanCtl"] = taught ? 1 : rawMode ? 0 : 2;
  if (out.acOn) d["acFan"] = (int)acFanSent;
  d["fanSet"] = acFanUser;                          // what the family chose on Home, 0 = auto
  if (taught) {
    JsonArray lo = d["fanL"].to<JsonArray>(), hi = d["fanH"].to<JsonArray>();
    for (int t = 16; t <= 30; t++) { if (fanLowMask & (1UL << t)) lo.add(t); if (fanHighMask & (1UL << t)) hi.add(t); }
  }
  if (taught) { d["fanS"] = fanMix.have(); d["fanR"] = fanMix.ready(); }   // speeds taught once, and usable with every temperature: bit n = speed n
  if (fanListening()) d["fanHeard"] = fanTeachHeard;
  if (fanTeachSeq) { d["fanSeq"] = fanTeachSeq; d["fanRes"] = fanTeachRes; }
#endif
  // minutes this room needs for 1 C, measured by the puck's own sensor
  if (pace.pace.coolN) d["coolMin"] = lroundf(pace.pace.coolMin * 10) / 10.0;
  if (pace.pace.warmN) d["warmMin"] = lroundf(pace.pace.warmMin * 10) / 10.0;
  d["ip"] = WiFi.localIP().toString();
  d["ssid"] = WiFi.SSID();                          // so adding a room can offer to keep this Wi-Fi
  d["room"] = roomNo;
  d["cloud"] = cloudUp || lineUp;
  addUpdate(d);
  addAck(d);
  if (irHeardProto.length()) { d["irHeard"] = irHeardProto; d["irKnown"] = irHeardKnown; irHeardProto = ""; }
  irSentSinceTelemetry = false;
  bool listed = false;
#ifdef USE_BLE_SETUP
  if (wifiListUntil && (int32_t)(wifiListUntil - millis()) > 0) {   // names only, never a password
    listed = true;
    JsonArray nets = d["nets"].to<JsonArray>();
    for (int i = 0; i < wifiCount; i++) {
      JsonObject o = nets.add<JsonObject>();
      o["s"] = wifiName(i);
      if (wifiKeeper.home >> i & 1) o["h"] = 1;
      if (i == wifiKeeper.use && WiFi.status() == WL_CONNECTED) o["on"] = 1;
      if (wifiWrong >> i & 1) o["bad"] = 1;
      if (i == wifiNotSeen) o["no"] = 1;
    }
  } else wifiListUntil = 0;
#endif
  String s; serializeJson(d, s);
  lastTelemetryJson = s; lastTelemetryJsonMs = millis();
  // retained: an app that opens gets the latest reading at once instead of waiting for the next one
  cloudPublish(T_TELEMETRY, s, !listed);
  d.remove("nets");                   // the list is for the app only: not kept by MQTT, not saved on the website
  bool mayPost = !testOn;
#ifdef USE_BLE_SETUP
  if (bleOn) mayPost = false;         // nothing can be posted until Bluetooth is off: do not fill the memory with waiting rows
#endif
  if (mayPost && (millis() - lastPostMs >= HTTP_POST_MS || lastPostMs == 0)) {
    lastPostMs = millis();
    d["deviceId"] = DEVICE_ID;
    static uint32_t votedAt = 0;      // once an hour: the home's summary for the model of all homes
    if (sharing && brain.known() && (!votedAt || millis() - votedAt > 3600000UL)) {
      votedAt = millis() | 1;
      uint8_t v[tg::Brain::VOTE]; brain.vote(v);
      JsonArray a = d["vote"].to<JsonArray>(); a.add(brain.s.usual); a.add(brain.s.nights);
      for (uint8_t x : v) a.add(x);
    }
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
    case tg::PEAK: return w + (testOn ? "evening peak (7 to 11 PM): 2 C above your temperature, never above 26 C" : String("evening plan (7 to 11 PM): the warmest setting you are fine with, never above ") + brain.top() + " C");
    case tg::EVENT: return w + "you are helping the grid: 3 C above your temperature, never above " + brain.top() + " C";
    case tg::COMFORT_GUARD: return w + "comfort first: the room stayed too warm for 10 minutes";
    case tg::NORMAL: return w + (before == tg::COOL_FAST ? "the room is cool now, back to your plan" : brain.coasting() && !testOn ? "you usually switch off soon: the room stays cool by itself" : "your plan for this part of the day");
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

  bool eventSignal = helpAnswer.helps(dr.active, dr.start);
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
  tg::Inputs in{roomC, rhNow, acWanted, userChoice, eventSignal, (uint16_t)minute, pref, (int8_t)(testOn ? 0 : nudge), fromRemote};
  uint8_t setBefore = out.acOn ? out.setC : (uint8_t)max((int)userChoice, 16);
  // The whole-day plan. Not in a TEST (it shows a new home), and not without a clock or a fresh room reading.
  const bool smart = !testOn && currentMinute() >= 0 && !isnan(lastC) && millis() - lastReadMs <= 300000UL;
  if (smart) {
    if (fromRemote) in.oldNumber = brain.shownBefore(userChoice);   // their remote sends its old number with every "on"
    in.brain = (int8_t)brain.plan((uint16_t)minute, rhNow, acWanted, extra);
    if (!out.acOn && brain.known()) setBefore = (uint8_t)in.brain;    // switched on with a new number: a choice against the plan
    in.own = (int8_t)brain.own(); in.top = (uint8_t)brain.top();
    if (brain.moved() && nudge) { nudge = 0; in.nudge = 0; ctrl.sendNow(); }   // a tap lasts until the plan moves on
  }
  out = rules.step(in, extra);
  if (smart) {
    brain.ran(out.setC, out.mode == tg::NORMAL || out.mode == tg::PEAK || out.mode == tg::EVENT, out.mode == tg::COOL_FAST, extra);
    if (fromRemote && out.mode == tg::COOL_FAST) brain.lowHint(userChoice);
    keepBrain();
  }
  acFanWant = (testOn ? testFanRule : fanRule).step(out.acOn, out.mode, roomC, out.setC, rhNow);
  if (!testOn && acFanUser && (remoteSetC >= 16 || remoteOff)) {   // their own remote is the newer choice
    acFanUser = 0;
#ifdef USE_BLE_SETUP
    prefs.putUChar(RK("fanu"), 0);
#endif
  }
  if (!testOn && acFanUser && out.acOn) acFanWant = (tg::AcFan)acFanUser;
  pendingUserSet = -1;
  if (!testOn && rules.nudgeOver()) nudge = 0;       // the plan has moved on, for example from normal hours to the peak
  // The family chose a temperature: what it says about their own temperature is learned. Several presses in a row (the
  // remote's up button pressed three times) count as one choice: it is learned 10 s after the last press.
  if (!testOn && userChoice >= 16) {
    nudge = 0;
    if (rules.lessonC() < 0 && out.mode == tg::USER_HOLD) pendingChoice.atMs = millis();   // 16, then 17: still the same wish
    else pendingChoice = {rules.lessonC() >= 0 && !isnan(lastC) && out.acOn, rules.lessonC(), rules.baseSet(), out.setC, lastC, rhNow, (uint16_t)minute, millis(), false, pendingChoice.on ? pendingChoice.was : setBefore};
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
#ifdef USE_IR
  } else if (acFanNow && !testOn && out.acOn && acPowerBelief && !rawMode) {
    if (relayAtMs || fanListening()) { /* a send is on its way already and carries the new fan speed */ }
    else {
      sendReason = "the family chose the AC fan speed, the temperature stays";
      autoSend = true;
      sendToAc(out);
      autoSend = false;
    }
  } else if (automatic && !testOn && !extra && out.acOn && acPowerBelief && !relayAtMs && !fanListening() && !rawMode &&
             minute >= 7 * 60 && minute < 23 * 60 && millis() - irSentAtMs > 15UL * 60000UL &&
             (taught ? fanPossible(nearestTaught(out.setC), acFanWant) : acFanWant) != acFanSent) {
    // only the fan changes: at most every 15 minutes, and never at night, because the AC beeps at every signal
    sendReason = "automatic: only the AC fan changes, the temperature stays";
    autoSend = true;
    sendToAc(out);
    autoSend = false;
#endif
  }
  acFanNow = false;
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

// The plan's belief goes to flash only when something was learned: a few times a night at most.
void keepBrain() {
  if (brain.dirty() && prefs.putBytes(RK("brain1"), &brain.s, sizeof(brain.s)) != sizeof(brain.s)) Serial.println("[brain] could not be saved: storage full");
}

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
  pendingUserSet = -1; remoteSetC = -1; remoteOff = false; relayAtMs = 0; tempAtMs = 0;   // a press heard for the old room stays there
  out.acOn = back.c.lastOn; out.setC = back.c.lastSet; out.fanSpeed = back.c.lastFan; out.sendIr = false;
  out.mode = !back.c.lastOn ? tg::OFF : back.c.fastLeftMin ? tg::COOL_FAST : back.c.holdLeftMin ? tg::USER_HOLD : tg::NORMAL;
  Serial.printf("[room] room %d in use: AC %s, %d C\n", r, out.acOn ? "on" : "off", (int)out.setC);
}

void loadRoom() {
  learner.reset(); nudge = 0; pendingChoice.on = false;
  pace = tg::PaceMeter(); fanRule = tg::AcFanRule(); acFanWant = acFanSent = tg::AC_FAN_AUTO;
  acFanUser = min((uint8_t)3, prefs.getUChar(RK("fanu"), 0)); acFanNow = false;
  if (prefs.getBytesLength(RK("pace")) == sizeof(pace.pace)) prefs.getBytes(RK("pace"), &pace.pace, sizeof(pace.pace));
  cloudProf.clear();
  // learned by firmware before 1.1 against the old 27 / 28 C plan: no longer true, cleared
  if (prefs.isKey(RK("learn"))) prefs.remove(RK("learn"));
  if (prefs.isKey(RK("prof"))) prefs.remove(RK("prof"));
  if (prefs.getBytesLength(RK("learn2")) == sizeof(learner)) prefs.getBytes(RK("learn2"), &learner, sizeof(learner));
  if (prefs.getBytesLength(RK("prof2")) == sizeof(cloudProf)) prefs.getBytes(RK("prof2"), &cloudProf, sizeof(cloudProf));
  if (!cloudProf.valid()) cloudProf.clear();
  brain.s.version = 0;
  if (prefs.getBytesLength(RK("brain1")) == sizeof(brain.s)) prefs.getBytes(RK("brain1"), &brain.s, sizeof(brain.s));
  const bool kept = brain.load();
  // a room from before this version: start from what the puck and the cloud already learned about it
  if (!kept && (learner.examples() || cloudProf.valid())) { brain.seed(24 + tg::blendOffset(learner, cloudProf, 26, 60, 23 * 60)); keepBrain(); }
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
  fanLowMask = fanHighMask = 0; fanTeachUntil = 0;
  if (taught) { scanFanSignals(); loadFanMix(); } else fanMix.clear();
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
  {
    esp_ota_img_states_t st;
    onTrial = esp_ota_get_state_partition(esp_ota_get_running_partition(), &st) == ESP_OK && st == ESP_OTA_IMG_PENDING_VERIFY;
    const String to = prefs.getString("updto", "");
    if (to.length() && to != FW_VERSION) { strlcpy(updateWhy, "the new version did not start well", sizeof updateWhy); prefs.remove("updto");
      prefs.putInt("updbadn", prefs.getString("updbad", "") == to ? prefs.getInt("updbadn", 0) + 1 : 1); prefs.putString("updbad", to);
      Serial.println("[update] back on the old version"); }
    else if (onTrial) Serial.println("[update] new version on trial");
  }
  loadLocalKey();
  helpAnswer.yesTo = prefs.getUInt("helpyes", 0);
  roomNo = prefs.getUChar("room", 0); if (roomNo > 7) roomNo = 0;
  if (prefs.getBytesLength("timers") == sizeof(timers.t)) { prefs.getBytes("timers", &timers.t, sizeof(timers.t)); timers.check(); }
  else {
    struct { uint32_t at; uint8_t on; } old = {0, 0};    // the one timer of firmware before 1.7.3
    if (prefs.getBytesLength("timer") == sizeof(old)) prefs.getBytes("timer", &old, sizeof(old));
    timers.t[0] = {old.at, (uint32_t)(old.at && old.on ? 1 : 0)};
    saveTimers();
  }
  sharing = prefs.getBool("sharing", false);
  if (prefs.getBytesLength("start1") == sizeof(brain.shared)) prefs.getBytes("start1", &brain.shared, sizeof(brain.shared));
  if (!brain.shared.valid()) brain.shared.clear();
  countSaved();
  { const uint8_t last = prefs.getUChar("wifiuse", 0); joinSaved(last < wifiCount ? last : 0); }   // the one used last comes first
  loadRoom();
  // The rules wait for the clock (up to a minute after power-on). Until then the app shows what the AC was last told,
  // not "AC is off". Nothing is sent to the AC for this.
#ifdef USE_IR
  if (acPowerBelief) {
    out.acOn = true; out.mode = tg::NORMAL;
    const uint8_t last = prefs.getUChar(RK("lset"), 0);
    out.setC = last >= 16 && last <= 30 ? last : 24;
  }
#endif
  // set up = the family gave it a Wi-Fi and its AC remote (or its brand)
  bleFullWindow = prefs.getBool("bleask", false) || !prefs.isKey("ssid") || !(taught || prefs.isKey(RK("acproto")) || prefs.getBool(RK("raw"), false));
  if (prefs.isKey("bleask")) prefs.remove("bleask");
  setupBle();
#else
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
#endif
  configTzTime(TZ_INFO, "pool.ntp.org", "time.google.com");
  mqttNet.setCACert(MQTT_ROOT_CA);   // EMQX Cloud, port 8883
  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  mqtt.setBufferSize(1800);   // a signed command is longer than the command alone
  mqtt.setKeepAlive(30);
  mqtt.setSocketTimeout(6);
  mqttNet.setTimeout(4);             // seconds: a router that blocks the port gives no answer at all
  mqttNet.setHandshakeTimeout(8);    // seconds: an unreachable broker must not freeze the puck for long
  mqtt.setCallback(onMessage);
  cloudOutQ = xQueueCreate(8, sizeof(CloudOut));
  cloudPostQ = xQueueCreate(24, sizeof(CloudOut));
  cloudInQ = xQueueCreate(16, sizeof(CloudOut));
  Serial.printf("11 PM spread slot: +%u min\n", ctrl.spreadSlot());
  // If the main program ever stops for 75 s the puck restarts by itself. The longest normal wait is joining a new
  // Wi-Fi (three tries and a scan, under 50 s). What the family taught so far is already in flash.
  esp_task_wdt_init(75, true);
  enableLoopWDT();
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
 * A text the app locked with the pairing key: 64 bytes XORed with HMAC-SHA256(key, "thandagrid wifi v1:<n>:0") and ":1".
 * Whoever carries the command (Wi-Fi, cloud) cannot read it. The command's own signature protects it from changes.
 */
bool unlockText(const char* nonce, const char* hex, String& out) {
  if (!localKeyOk || strlen(hex) != 128 || strlen(nonce) < 16 || strlen(nonce) > 32) return false;
  char text[65];
  for (int block = 0; block < 2; block++) {
    const String label = String("thandagrid wifi v1:") + nonce + ":" + block;
    uint8_t mac[32];
    mbedtls_md_hmac(mbedtls_md_info_from_type(MBEDTLS_MD_SHA256), localKey, sizeof(localKey), (const uint8_t*)label.c_str(), label.length(), mac);
    for (int i = 0; i < 32; i++) {
      const int at = block * 32 + i, hi = hexVal(hex[2 * at]), lo = hexVal(hex[2 * at + 1]);
      if (hi < 0 || lo < 0) return false;
      text[at] = (char)((hi << 4 | lo) ^ mac[i]);
    }
  }
  text[64] = 0;
  out = text;
  memset(text, 0, sizeof text);
  return true;
}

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
      appAskedMs = millis();
      localServer.sendHeader("Access-Control-Allow-Origin", "*");
      localServer.sendHeader("Cache-Control", "no-store");
      if (!lastTelemetryJson.length() || millis() - lastTelemetryJsonMs > 10000UL) {
        localServer.send(503, "application/json", noReadingNote());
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
           "\nlive line (port 443): " + (lineUp ? "open" : useLine ? "opening" : "not needed") + ", app open far away: " + (appListening() ? "yes" : "no") +
           (mqttLastError[0] ? String("\nlast cloud failure: ") + mqttLastError : String("")) +
           "\ngrid request: " + (drHeardMs ? (dr.active ? String("ACTIVE, start ") + dr.start + ", end " + dr.end + (helpAnswer.helps(dr.active, dr.start) ? ", family said yes" : ", waiting for the family's yes") : String("none")) +
           ", came by " + drVia + ", " + (millis() - drHeardMs) / 1000 + " s ago" : String("nothing heard yet"));
      t += String("\nsaved on the website: ") + webSaved + ", failed: " + webFailed + ", last answer " + webLastCode + (webMem[0] ? ", memory set aside" : ", no memory set aside");
      t += String("\nmemory free ") + ESP.getFreeHeap() + ", largest block " + ESP.getMaxAllocHeap() + ", clock " + (timeKnown() ? "set" : "NOT set") + ", Wi-Fi signal " + WiFi.RSSI() + " dBm";
      t += String("\ncloud task: ") + (cloudTaskHandle ? String("running, least stack left ") + (unsigned)uxTaskGetStackHighWaterMark(cloudTaskHandle) + " bytes" : String("not started (Bluetooth setup is on)"));
      t += String("\nlast restart reason: ") + (int)esp_reset_reason() + " (1 power-on, 3 software, 4 crash, 5/6/7 watchdog, 9 brown-out)";
#ifdef USE_BLE_SETUP
      t += String("\nBluetooth setup: ") + (bleOn ? "on" : "off") + (bleConnected ? ", phone connected" : "") + ", least memory free while on: " + bleLowestHeap;
      t += String("\nsaved Wi-Fi networks: ") + wifiCount + ", using number " + (wifiKeeper.use + 1) + ", changes since power-on: " + wifiMoves +
           (netMoveMs ? ", last time back in the cloud after " + String(netMoveMs / 1000.0, 1) + " s" : String("")) + (wifiLookNote[0] ? String(", last search: ") + wifiLookNote : String(""));
#endif
      t += String("\nAC believed ") + (acPowerBelief ? "on" : "off");
#ifdef USE_IR
      if (taught) {
        t += "\ntaught signals (slot:timings, 0 = off, 1 = on, 16..30 = temperature):";
        for (int slot = 0; slot <= 30; slot++) if (slotLen[slot]) t += String(" ") + slot + ":" + slotLen[slot];
      }
#endif
      t += String("\nfan speeds taught ") + fanMix.have() + ", usable with every temperature " + fanMix.ready();
      t += String("\nAC fan: wanted ") + (int)acFanWant + ", last sent " + (int)acFanSent + " (0 left to the AC, 1 low, 2 medium, 3 high)";
      if (pace.pace.coolN || pace.pace.warmN) t += String("\nroom: 1 C cooler in ") + String(pace.pace.coolMin, 1) + " min, 1 C warmer in " + String(pace.pace.warmMin, 1) + " min";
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
      appAskedMs = millis();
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

// The radio naps between messages, which holds a tap up. While an app on this Wi-Fi is open (it asks every second) the
// radio stays awake; afterwards it naps again, so it makes no extra heat next to the sensor. Never with Bluetooth on:
// the two share the radio and the chip does not allow it.
void keepRadioAwake() {
  static bool awake = false;
  bool want = ((appAskedMs && millis() - appAskedMs < 30000UL) || appListening()) && WiFi.status() == WL_CONNECTED;
#ifdef USE_BLE_SETUP
  if (bleOn) want = false;
#endif
  if (want != awake && WiFi.setSleep(!want)) awake = want;
}

// The Wi-Fi networks where only the live line works, newest first: going from one to another then needs no failed try.
static const int LINE_NETS = 6;
int lineNets(uint32_t* net) {
  if (prefs.getBytesLength("linenets") == LINE_NETS * sizeof(uint32_t)) prefs.getBytes("linenets", net, LINE_NETS * sizeof(uint32_t));
  else net[0] = prefs.getUInt("linenet", 0);     // firmware 1.5.5 and before kept one
  int n = 0; while (n < LINE_NETS && net[n]) n++;
  return n;
}
bool lineNeeded(uint32_t wifi) {
  uint32_t net[LINE_NETS] = {}; const int n = lineNets(net);
  for (int i = 0; i < n; i++) if (net[i] == wifi) return true;
  return false;
}
void rememberLine(uint32_t wifi, bool needed) {
  if (lineNeeded(wifi) == needed) return;
  uint32_t net[LINE_NETS] = {}, now[LINE_NETS] = {}; const int n = lineNets(net);
  int k = 0;
  if (needed) now[k++] = wifi;
  for (int i = 0; i < n && k < LINE_NETS; i++) if (net[i] != wifi) now[k++] = net[i];
  prefs.putBytes("linenets", now, sizeof now);
}

// The secure cloud connection needs the real time. The first time request used to go out before Wi-Fi was up and
// the retry came minutes later; now it is asked again the moment Wi-Fi connects and every 4 s until it arrives.
void syncClock() {
  static bool wifiWasUp = false, announced = false;
  static uint32_t lastAsk = 0;
  const bool wifiUp = WiFi.status() == WL_CONNECTED;
  if (wifiUp && !wifiWasUp) {
    Serial.printf("[wifi] connected, %lu s after power-on\n", millis() / 1000UL);
    ownDns = (uint32_t)WiFi.dnsIP(0);
    setDns(true);                    // until the cloud task has asked both (pickDns)
    dnsAsk = true;
    // the last time server is a plain address (Google's), so the clock can come even without name lookups
    if (!timeKnown()) { configTzTime(TZ_INFO, "time.google.com", "pool.ntp.org", "216.239.35.0"); lastAsk = millis(); }
    webLastCode = 0;
    mqttWorkedHere = false; mqttFails = 0;                      // another network may allow what the last one did not
    useLine = lineNeeded(wifiHash());
#ifdef LINE_HOST
    lineFails = 0; lastLineTry = 0;
#endif
    if (timeKnown()) lastMqttTry = millis() - 60000UL;          // back on a network: to the cloud now, not at the next retry
  }
  if (!wifiUp && wifiWasUp) netLostMs = millis() | 1;
  wifiWasUp = netSeen = wifiUp;
  if (lineNetNote >= 0 && wifiUp) {
    rememberLine(wifiHash(), lineNetNote == 1);
    lineNetNote = -1;
  }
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

// The temperature that belongs to the power-on signal sent a moment ago.
void finishPowerOn() {
  if (!tempAtMs || (int32_t)(millis() - tempAtMs) < 0) return;
  tempAtMs = 0;
  sendReason = sendReasonOn;
  afterPowerOn = true;
  if (out.acOn) sendToAc(out);
  afterPowerOn = false;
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

// One of the family's timers is due: the AC goes off (or on) like their own command
void runTimer() {
  bool on, late;
  if (!timers.t[0].at || !timers.due(nowEpoch(), on, late)) return;
  saveTimers();
  if (late) { sendEvent("TIMER", "timer missed: the puck was off at that time, nothing done"); sendNow = true; return; }
  acWanted = on;
  stepReason = String("family timer: AC ") + (on ? "on" : "off");
  sendEvent("TIMER", String("timer done: AC ") + (on ? "on" : "off"));
  stepNow = true;
}

// A new version keeps its place only when it has reached the family again. Otherwise the old one comes back by itself, also when
// the new one crashes at start: the chip then starts the old one.
void watchTrial() {
  if (!onTrial) return;
  const bool reached = cloudUp || lineUp || (appAskedMs && WiFi.status() == WL_CONNECTED);
  const tg::Trial::What w = tg::Trial::decide(onTrial, reached, millis());
  if (w == tg::Trial::KEEP) {
    onTrial = false; esp_ota_mark_app_valid_cancel_rollback(); prefs.remove("updto"); prefs.remove("updbad"); prefs.remove("updbadn");
    sendEvent("UPDATE", String("version ") + FW_VERSION + " works and stays"); sendNow = true;
  } else if (w == tg::Trial::BACK) {
    Serial.println("[update] not reached anybody for 10 minutes: back to the old version");
    esp_ota_mark_app_invalid_rollback_and_reboot();
    onTrial = false;
  }
}

// Installs what askForNews found, when nobody is using the puck. The same rules as for a tap in the app, and a few more.
void updateByItself() {
  static uint32_t last = 0;
  if (!newsReady || updating >= 0 || updateAsked || onTrial || millis() - last < 1000UL) return;
  last = millis();
  bool setup = false;
#ifdef USE_BLE_SETUP
  setup = bleOn || setupActive();
#endif
  const uint32_t next = timers.t[0].at, now = nowEpoch();
  const bool appOpen = appListening() || (appAskedMs && millis() - appAskedMs < 30000UL);
  if (!esp_ota_get_next_update_partition(nullptr) || tg::notNow(setup, teaching, testOn, next > now ? next - now : next ? 0 : 0xFFFFFFFFUL) ||
      !tg::quietNow(millis(), appOpen, lastIdMs ? millis() - lastIdMs : 0xFFFFFFFFUL, dr.active)) return;
  strlcpy(updateTo, newsV, sizeof updateTo);
  sendEvent("UPDATE", String("by itself to ") + updateTo);
  byItself = true; newsReady = false; updateAsked = true;
}

void loop() {
  watchTrial();
  updateByItself();
  if (updating >= 0) {               // writing the program memory would spoil an infrared signal: nothing goes to the AC now
    sampleSensor(); serveLocal();
    if (millis() - lastTelemetryMs > 1000UL) { lastTelemetryMs = millis(); sendTelemetry(false); }
    if (updateDone) { prefs.putString("updto", updateTo); keepBrain(); for (uint32_t t = millis(); millis() - t < 1500UL;) { localServer.handleClient(); delay(5); } ESP.restart(); }
    delay(2);
    return;
  }
#if defined(USE_IR) && defined(USE_BLE_SETUP)
  if (fanTeachUntil && !fanListening()) fanTeachEnd();     // the app was closed in the middle
#endif
  finishPowerOn();
  relayRemote();
#ifdef USE_BLE_SETUP
  keepWifi();
#endif
  syncClock();
  keepRadioAwake();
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
    if (pendingChoice.tap) brain.tapped(pendingChoice.target < pendingChoice.was ? -1 : 1, pendingChoice.was, pendingChoice.target, pendingChoice.minute, pendingChoice.rh);
    else brain.chose(pendingChoice.want, pendingChoice.was, pendingChoice.minute, pendingChoice.rh);
    if (currentMinute() >= 0) ctrl.newPlan((int8_t)brain.plan((uint16_t)currentMinute(), (uint8_t)constrain(lastRH, 0, 100), acWanted, true), (int8_t)brain.own());
    keepBrain();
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
    if (due && !testOn && !isnan(lastC) && millis() - lastReadMs < 60000UL && pace.minute(out.acOn && acPowerBelief, lastC, out.setC)) {
      prefs.putBytes(RK("pace"), &pace.pace, sizeof(pace.pace));
      sendEvent("ROOM_PACE", String("this room: 1 C cooler in ") + String(pace.pace.coolMin, 1) + " min (" + pace.pace.coolN + " runs), 1 C warmer in " +
                             String(pace.pace.warmMin, 1) + " min (" + pace.pace.warmN + " runs)");
    }
    if (pressed || testOn) sendNow = true;   // in a fast test every step is reported, so the app follows it live
  }
  if (sendNow || millis() - lastTelemetryMs >= telemetryMs) {
    const bool asked = sendNow;
    sendNow = false;
    lastTelemetryMs = millis();
    sendTelemetry(asked);
  }
}
