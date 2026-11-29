# ThandaPuck firmware

tg_logic.h      comfort controller (pre cool, peak save, DISCOM help, comfort guard, family override, spread step down)
test_logic.cpp  14 unit tests. Run: g++ -std=c++17 test_logic.cpp -o t && ./t
sketch.ino      ESP32 code: SHT31/DHT22, OLED, IR LED, buttons
diagram.json    Wokwi circuit, libraries.txt lists the 3 libraries

Run in Wokwi (5 minutes)
1. wokwi.com, New Project, ESP32.
2. Paste sketch.ino in the sketch tab.
3. Add a new file named tg_logic.h and paste it.
4. Replace diagram.json with ours. Add the libraries from libraries.txt (Library Manager).
5. Press Play. Clock runs 1 second = 1 minute from 5:20 PM.
6. Watch: 5:30 PM pre cool to 25 C, 7 PM peak save at 28 C with fan.
7. Red button = DISCOM asks for help (fan goes up, AC stays at 28 C).
8. Click the DHT22 and push room temperature to 30 C: after 10 minutes comfort guard takes over.
9. Blue button = family presses 22 C on their own remote: device respects it for 2 hours.
10. Save, Share, send the link.
