// ThandaPuck IR LED test. Nothing else runs: no Wi-Fi, no Bluetooth, no library.
// It lights the IR LEDs on GPIO 26 for 1 second (38 kHz, the same light the puck sends to an AC),
// then keeps them off for 1 second, for ever. The blue onboard LED (GPIO 2) is on at the same moments.
//
// How to read it: look at the IR LEDs through a phone camera (the selfie camera shows infrared best).
//   IR LEDs blink together with the blue LED  -> the LEDs and their wiring are fine.
//   Blue LED blinks, IR LEDs stay dark        -> wiring: LED the wrong way round, the transistor, or no power.
//   IR LEDs glow all the time                 -> the driver is inverted (tell us, the firmware has a switch for it).
// Board: ESP32 Dev Module. Upload, then open the serial monitor at 115200.

const int PIN_IR_LED = 26;
const int PIN_ONBOARD_LED = 2;

void setup() {
  Serial.begin(115200);
  pinMode(PIN_IR_LED, OUTPUT);
  pinMode(PIN_ONBOARD_LED, OUTPUT);
  digitalWrite(PIN_IR_LED, LOW);
  Serial.println("IR LED test on GPIO 26: 1 s on (38 kHz), 1 s off");
}

void loop() {
  Serial.println("IR LEDs ON");
  digitalWrite(PIN_ONBOARD_LED, HIGH);
  uint32_t start = millis();
  while (millis() - start < 1000) {          // 38 kHz carrier, half on and half off, like a remote
    digitalWrite(PIN_IR_LED, HIGH);
    delayMicroseconds(13);
    digitalWrite(PIN_IR_LED, LOW);
    delayMicroseconds(13);
  }
  Serial.println("IR LEDs off");
  digitalWrite(PIN_ONBOARD_LED, LOW);
  digitalWrite(PIN_IR_LED, LOW);
  delay(1000);
}
