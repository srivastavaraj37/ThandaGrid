// Plain-language comfort rules, the same as firmware/ThandaPuck/tg_logic.h. Given to Gemini so answers stay grounded.
export const COMFORT_RULES = `ThandaGrid comfort rules (they run on the ThandaPuck device itself):
- Normal: AC at 27 °C with the ceiling fan on (low).
- Pre-cool: from 5:30 PM to 7 PM, if the room is above 27 °C, the AC goes to 25 °C.
- Evening peak, 7 PM to 11 PM: AC at 28 °C with the fan on. 28 °C with a fan feels as comfortable as 24 °C without one (field study in Indian homes) and uses much less power.
- Humid room (humidity 70% or more): the setting goes 1 °C lower.
- Comfort guard: if the room stays above 28.5 °C for 10 minutes, the AC goes to 26 °C and the fan to medium. Comfort always wins.
- Family's own remote: if the family presses their remote (or "I feel hot" in the app), their choice is followed for 2 hours.
- DISCOM help request: only the fan goes up to medium; the AC stays at 28 °C and is never set warmer. The family can say no.
- After 11 PM each home goes back to 27 °C at its own time, spread over 45 minutes, so the grid does not get a new spike.
- The device never sends AC commands more often than every 5 minutes, except for comfort guard and switching on or off.
- Rupee figures use Rs 7 per kWh.`;
