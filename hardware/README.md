# ThandaPuck hardware

| File | What it is |
|---|---|
| `fig/puck_schematic.png` | Schematic, 33 parts, USB-C 5 V only |
| `fig/puck_pcb.png` | 2 layer PCB, 29 vias, 0 DRC errors |
| `fig/opendss.png` | OpenDSS feeder check (from the simulation) |
| `cad/thandapuck_shell.step` | 62 mm enclosure with a twist-on wall plate |

## Bill of materials (estimate at 10,000 units, from our deck)

| Part | Cost |
|---|---|
| ESP32-C3-MINI-1 module | Rs 190 |
| SHT31 temperature and humidity sensor | Rs 120 |
| 3 IR LEDs, TSOP38238 IR receiver, MOSFET | Rs 60 |
| USB-C connector, LDO regulator, passives | Rs 70 |
| PCB, case, assembly | Rs 210 |
| **Total** | **about Rs 650** |

These are our cost estimates for volume production, not quotes.

## Breadboard prototype (the one real device)

ESP32 DevKit, DHT11 sensor (data on GPIO 15), optional IR LED with a transistor on GPIO 4 and a TSOP38238 on
GPIO 14, optional SSD1306 OLED on I2C (SDA 21, SCL 22). Pins are set in `firmware/ThandaPuck/tg_config.h`.
