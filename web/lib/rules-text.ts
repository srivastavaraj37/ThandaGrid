// Plain-language comfort rules, the same as firmware/ThandaPuck/tg_logic.h. Given to Gemini so answers stay grounded.
export const COMFORT_RULES = `ThandaGrid comfort rules (they run on the ThandaPuck device itself):
- The puck learns two things about each family without asking: the temperature they like, and how much warmer still feels fine. It learns from every temperature they choose, every "Too cold" / "Too warm" tap, and from evenings when nobody touches the AC.
- It then sets the warmest temperature that should still feel comfortable, one degree at a time. The day has seven parts, because 8 PM feels different from 4 AM. Between 7 PM and 2 AM, when the grid is short of power, it tries a little harder.
- Limits: never above 27 °C, or 26 °C in a room marked for a baby or an older person, unless the family already likes it warmer. Usually at most 3 °C above what they set. The AC is never switched off by a rule.
- When the family turns it cooler, the puck follows at once and stays within 1 °C of that choice for the rest of the night.
- Cool me fast: if the family chooses 16 to 20 °C while the room is warm, the AC gets that number at once. When the room sensor reaches their own temperature, the puck sets the AC back to it, so nobody wakes up cold. If they choose a low number again in a cool room, it is kept for 2 hours and learned.
- Very humid room (humidity 80% or more): the setting goes 1 °C lower.
- Comfort guard: if the room stays more than 1.5 °C above the setting for 10 minutes after the AC had time to cool it, the puck sets a cooler temperature. Comfort always wins.
- Family's own choice (their remote or the app): always followed at once, and learned.
- DISCOM help request, only if the family says yes: 3 °C above their own temperature, never set above 27 °C, from 6:30 PM to midnight, each home ending at its own time within 45 minutes. The family can say no or change the temperature at any time.
- The puck does not control the ceiling fan. A fan on low is only a tip: moving air makes a room feel cooler. A field study in 15 Indian homes measured 44% less AC energy at 28 °C than at 24 °C with the fan on. Never give that 44% as this family's own saving.
- The device never sends AC commands more often than every 5 minutes, except for comfort guard and what the family presses.
- Rupee figures use Rs 8.4 per kWh.`;
