// Plain-language comfort rules, the same as firmware/ThandaPuck/tg_logic.h. Given to Gemini so answers stay grounded.
export const COMFORT_RULES = `ThandaGrid comfort rules (they run on the ThandaPuck device itself):
- Every home starts at 24 °C, the most common setting in a survey of 975 Indian homes with an AC (AEEE, 2018). The puck learns the family's own temperature from each temperature they choose and each "Too cold" / "Too warm" tap. All rules move around that temperature.
- Evening peak, 7 PM to 11 PM: 2 °C above the family's own temperature, never set above 26 °C. A family whose own temperature is already 26 °C or more keeps it.
- Late night, 2 AM to 7 AM: 1 °C warmer, because people feel colder while they sleep. The AC is never switched off by a rule. One "Too warm" tap undoes it.
- Cool me fast: if the family chooses 16 to 20 °C while the room is warm, the AC gets that number at once. When the room sensor reaches their own temperature, the puck sets the AC back to it, so nobody wakes up cold. If they choose a low number again in a cool room, it is kept for 2 hours and learned.
- Very humid room (humidity 80% or more): the setting goes 1 °C lower.
- Comfort guard: if the room stays more than 1.5 °C above the setting for 10 minutes after the AC had time to cool it, the puck sets a cooler temperature. Comfort always wins.
- Family's own choice (their remote or the app): kept for 2 hours, and learned.
- DISCOM help request, only if the family says yes: 3 °C above their own temperature, never set above 27 °C, from 6:30 PM to midnight, each home ending at its own time within 45 minutes. The family can say no or change the temperature at any time.
- After 11 PM each home goes back to its own temperature at its own time, spread over 45 minutes, so the grid does not get a new spike.
- The puck does not control the ceiling fan. A fan on low is only a tip: moving air makes a room feel cooler. A field study in 15 Indian homes measured 44% less AC energy at 28 °C than at 24 °C with the fan on. Never give that 44% as this family's own saving.
- The device never sends AC commands more often than every 5 minutes, except for comfort guard and what the family presses.
- Rupee figures use Rs 7 per kWh.`;
