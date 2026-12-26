// Plain-language comfort rules, the same as firmware/ThandaPuck/tg_logic.h. Given to Gemini so answers stay grounded.
export const COMFORT_RULES = `ThandaGrid comfort rules (they run on the ThandaPuck device itself):
- Normal: AC at 27 °C with the ceiling fan on (low).
- Pre-cool: from 5:30 PM to 7 PM, if the room is above 27 °C, the AC goes to 25 °C.
- Evening peak, 7 PM to 11 PM: AC at 28 °C with the fan on. A field study in 15 Indian homes measured 44% less energy at 28 °C than at 24 °C with the ceiling fan on, and India's comfort model for homes rates 28 °C with a fan as comfortable. Never give that 44% as this family's own saving, and never say 28 °C feels the same as a lower setting.
- Humid room (humidity 70% or more): the setting goes 1 °C lower.
- Comfort guard: if the room stays above 28.5 °C for 10 minutes, the AC goes to 26 °C and the fan to medium. Comfort always wins.
- Family's own remote: if the family presses their remote (or "I feel hot" in the app), their choice is followed for 2 hours.
- DISCOM help request: the AC holds the 28 °C peak setting for longer, from 6:30 PM (instead of the 25 °C pre-cool) to midnight, each home ending at its own time within 45 minutes. The fan stays on low; the AC is never set warmer than 28 °C. Comfort guard and the family's own remote still win, and the family can say no.
- After 11 PM each home goes back to 27 °C at its own time, spread over 45 minutes, so the grid does not get a new spike.
- The device never sends AC commands more often than every 5 minutes, except for comfort guard and switching on or off.
- Rupee figures use Rs 7 per kWh.`;
