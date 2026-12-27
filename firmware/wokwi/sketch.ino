// ThandaPuck firmware (ESP32). Wokwi demo build.
// Demo clock: 1 real second = 1 minute, starting 5:20 PM, so a whole evening plays in a few minutes.
// In Wokwi, click the DHT22 to change room temperature and humidity.
// Buttons: green = family turns AC on/off, red = DISCOM asks for help, blue = family sets 16 C on their own remote (cool me fast).
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHTesp.h>
#include "tg_logic.h"

// Production build uses IRremoteESP8266 (IRac class) which already speaks to most AC brands sold in India.
// #define USE_IRAC
#ifdef USE_IRAC
#include <IRac.h>
IRac ac(4);
#endif

#define PIN_DHT      15
#define PIN_IR_LED    4    // IR LED through a transistor. In Wokwi it is a normal LED so you can see each command
#define PIN_FAN_LED  25    // shows fan speed request (production: IR fan or app nudge)
#define BTN_AC       27
#define BTN_EVENT    26
#define BTN_REMOTE   14

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
DHTesp dht;
tg::Controller ctrl(0x5A17);
uint16_t minuteOfDay = 17 * 60 + 20;
bool acWanted = true, eventOn = false;
int8_t userSet = -1;
uint32_t lastTick = 0;
bool lastA = HIGH, lastE = HIGH, lastR = HIGH;
uint32_t irFlashUntil = 0;

void sendToAc(const tg::Outputs& o) {
#ifdef USE_IRAC
  stdAc::state_t s{};
  s.protocol = decode_type_t::VOLTAS;          // chosen once during setup in the app
  s.power = o.acOn; s.mode = stdAc::opmode_t::kCool; s.degrees = o.setC; s.celsius = true;
  s.fanspeed = stdAc::fanspeed_t::kAuto;
  ac.sendAc(s, nullptr);
#endif
  irFlashUntil = millis() + 300;              // blink so the demo shows a command was sent
}

bool pressed(int pin, bool& last) {
  bool now = digitalRead(pin);
  bool p = (last == HIGH && now == LOW);
  last = now;
  return p;
}

void draw(float c, int rh, const tg::Outputs& o) {
  char b[28];
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  snprintf(b, sizeof b, "ThandaPuck   %02u:%02u", minuteOfDay / 60, minuteOfDay % 60);
  oled.print(b);
  oled.setCursor(0, 12);
  oled.setTextSize(2);
  oled.print(tg::modeName(o.mode));
  oled.setTextSize(1);
  oled.setCursor(0, 34);
  snprintf(b, sizeof b, "Room %4.1fC  RH %d%%", c, rh);
  oled.print(b);
  oled.setCursor(0, 45);
  if (o.acOn) snprintf(b, sizeof b, "AC set %dC  fan %d", o.setC, o.fanSpeed);
  else snprintf(b, sizeof b, "AC off");
  oled.print(b);
  oled.setCursor(0, 56);
  oled.print(eventOn ? "DISCOM: help needed" : "DISCOM: normal");
  oled.display();
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_IR_LED, OUTPUT);
  pinMode(PIN_FAN_LED, OUTPUT);
  pinMode(BTN_AC, INPUT_PULLUP);
  pinMode(BTN_EVENT, INPUT_PULLUP);
  pinMode(BTN_REMOTE, INPUT_PULLUP);
  dht.setup(PIN_DHT, DHTesp::DHT22);
  Wire.begin(21, 22);
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  Serial.println("ThandaPuck demo. Click the DHT22 to change the room. Buttons: AC, DISCOM, 16C remote.");
}

void loop() {
  if (pressed(BTN_AC, lastA)) acWanted = !acWanted;
  if (pressed(BTN_EVENT, lastE)) eventOn = !eventOn;
  if (pressed(BTN_REMOTE, lastR)) userSet = 16;
  digitalWrite(PIN_IR_LED, millis() < irFlashUntil ? HIGH : LOW);

  if (millis() - lastTick < 1000) return;
  lastTick = millis();
  minuteOfDay = (minuteOfDay + 1) % 1440;

  TempAndHumidity th = dht.getTempAndHumidity();
  float c = isnan(th.temperature) ? 27.0f : th.temperature;
  int rh = isnan(th.humidity) ? 50 : (int)th.humidity;

  tg::Inputs in{c, (uint8_t)rh, acWanted, userSet, eventOn, minuteOfDay};
  tg::Outputs o = ctrl.step(in);
  userSet = -1;
  if (o.sendIr) sendToAc(o);
  analogWrite(PIN_FAN_LED, o.fanSpeed == 0 ? 0 : (o.fanSpeed == 1 ? 60 : 255));
  draw(c, rh, o);
  Serial.printf("%02u:%02u  %-12s room=%.1fC rh=%d%%  ac=%s set=%dC fan=%d %s\n", minuteOfDay / 60, minuteOfDay % 60,
                tg::modeName(o.mode), c, rh, o.acOn ? "on" : "off", o.setC, o.fanSpeed, o.sendIr ? "<IR sent>" : "");
}
