# ThandaPuck hardware

Three stages of the same device. The breadboard prototype is the one real puck that runs today. The v1 PCB is
designed and ready to order. The production design is what the costs in our proposal are based on.

| Stage | Status | Brain | Sensor | Power |
|---|---|---|---|---|
| Breadboard prototype | Built, runs our firmware every day | ESP32 DevKit | DHT11 | USB |
| v1 PCB | Designed, Gerbers ready, not yet ordered | ESP32-DevKitC-32E plugged in | DHT11 or SHT31 header | Screw terminal, switch, buck to 5 V |
| Production design | Schematic and PCB drawn, cost estimate | ESP32-C3-MINI-1 | SHT31 | USB-C 5 V |

## Files

| File | What it is |
|---|---|
| `fig/puck_schematic.png` | Production design schematic, 33 parts, USB-C 5 V only |
| `fig/puck_pcb.png` | Production design, 2 layer PCB, 29 vias, 0 DRC errors |
| `cad/thandapuck_shell.step` | 62 mm enclosure with a twist-on wall plate |
| `pcb/gerbers/ThandaPuck_v1_gerbers.zip` | v1 PCB: Gerbers, drill file and pick-and-place, ready to send to a PCB maker |
| `pcb/placement.png`, `pcb/routed.png` | v1 PCB: part placement and routed copper |
| `pcb/_netlist.txt`, `pcb/_sch_parts.txt` | v1 PCB: netlist and part list exported from EAGLE |
| `pcb/*.scr`, `pcb/*.py` | Scripts that build the v1 schematic, board, routing and labels in EAGLE, step by step |
| `fig/opendss.png` | OpenDSS feeder check of the first version (from the simulation, not hardware) |

## Breadboard prototype (the one real device)

ESP32 DevKit with:

| Part | ESP32 pin |
|---|---|
| DHT11 temperature and humidity sensor, data (10k pull-up to 3V3) | GPIO 33 |
| IR LEDs through a transistor driver (sends to the AC) | GPIO 26 |
| TSOP38238 IR receiver (hears the family's own remote and learns it) | GPIO 13 |
| Ceiling fan request output (an LED on the prototype, or a relay driver) | GPIO 25 |
| Status LED (on the DevKit) | GPIO 2 |
| Optional SSD1306 OLED, I2C | SDA 21, SCL 22 |

Pins are set in `firmware/ThandaPuck/tg_config.h`.

## v1 PCB parts (from `pcb/_sch_parts.txt`)

| Ref | Part | Job |
|---|---|---|
| U1 | ESP32-DevKitC-32E | The brain, plugged into headers, same pins as the prototype |
| U2 | TSOP38238, 38 kHz | IR receiver, GPIO 13 |
| D1, D2, D3 | TSAL6100 IR LEDs, 5 mm | Send to the AC, pointed three ways |
| R3, R4, R5 | 33 Ω | One per IR LED, from 5 V |
| Q1 | 2N2222 | Switches the three IR LEDs, driven from GPIO 26 |
| R1, R2 | 220 Ω, 10k | Q1 base resistor and pull-down |
| JP1 | 3-pin header | DHT11 (data on GPIO 33) |
| JP2 | 4-pin header | SHT31 over I2C (SDA 21, SCL 22) |
| R6, C3 | 100 Ω, 10 µF | Clean supply for the IR receiver |
| U3 | Mini-360 buck module, set to 5 V | Makes 5 V for the board |
| J1 (POWER), J2 (SWITCH) | 2-pin 5.08 mm screw terminals | Power in, and an outside on/off switch in series |
| D4 | 1N5819 Schottky diode | Protects against power connected the wrong way round |
| C1, C2 | 100 µF, 0.1 µF | 5 V smoothing |

The v1 PCB has no fan output yet; on the prototype it is GPIO 25.

## Production design: bill of materials (estimate at 10,000 units, as in our proposal)

| Part | Cost |
|---|---|
| ESP32-C3-MINI-1 module | Rs 190 |
| SHT31 temperature and humidity sensor | Rs 120 |
| 3 IR LEDs, TSOP38238 IR receiver, MOSFET | Rs 60 |
| USB-C connector, LDO regulator, passives | Rs 70 |
| PCB, case, assembly | Rs 210 |
| **Total** | **about Rs 650** |

These are our cost estimates for volume production, not quotes. The same comfort rules (`tg_logic.h`) run on
all three stages; only the pins in `tg_config.h` change.
