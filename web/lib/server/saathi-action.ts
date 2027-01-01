// Saathi can suggest one action on the AC. The model only suggests it: this file checks it against a fixed list,
// and the family app asks "Yes / No" before anything is sent to the puck. Anything else is dropped.

import { isHinglish, isTanglish } from "./saathi-style";

export type SaathiAction =
  | { kind: "set_temp"; setC: number }
  | { kind: "feel"; dir: 1 | -1 } // 1 = too cold (warmer), -1 = too warm (cooler)
  | { kind: "ac"; on: boolean }
  | { kind: "plan" }
  | ({ kind: "timer" } & TimerStep)
  | { kind: "timers"; list: TimerStep[] } // "on from 5 to 7", or several timers: only for an app and puck that keep more than one
  | { kind: "cancel_timer"; times?: string[] }; // times = only the timers at these clock times, without it all of them
export type TimerStep = { on: boolean; at?: string; inMinutes?: number };
export const MAX_TIMERS = 8;

/** What Gemini is asked to return (Gemini structured output). */
export const SAATHI_SCHEMA = {
  type: "OBJECT",
  properties: {
    answer: { type: "STRING" },
    say: { type: "STRING", description: "only when answer is an Indian language in English letters: the same words in the letters of that language, for the voice. Otherwise empty" },
    action: {
      type: "OBJECT",
      properties: {
        kind: { type: "STRING", enum: ["none", "set_temp", "feel", "ac", "plan", "timer", "cancel_timer"] },
        setC: { type: "INTEGER", description: "only for set_temp: the temperature, 18 to 30" },
        dir: { type: "INTEGER", description: "only for feel: 1 = they feel cold (warmer), -1 = they feel hot (cooler)" },
        on: { type: "BOOLEAN", description: "for ac and timer: true = switch the AC on, false = switch it off" },
        at: { type: "STRING", description: "for timer at a clock time: 24-hour HH:MM, for example 7:50 PM is 19:50" },
        inMinutes: { type: "INTEGER", description: "for timer after some time: minutes from now, 1 to 1440" },
      },
      required: ["kind"],
    },
  },
  required: ["answer", "action"],
};

/** The same, for a home whose puck keeps several timers. */
export const SAATHI_SCHEMA_TIMERS = {
  ...SAATHI_SCHEMA,
  properties: {
    ...SAATHI_SCHEMA.properties,
    action: {
      ...SAATHI_SCHEMA.properties.action,
      properties: {
        ...SAATHI_SCHEMA.properties.action.properties,
        kind: { type: "STRING", enum: [...SAATHI_SCHEMA.properties.action.properties.kind.enum, "timers"] },
        times: { type: "ARRAY", items: { type: "STRING" }, description: "only for cancel_timer, when not all: the 24-hour HH:MM of each timer to cancel" },
        list: {
          type: "ARRAY",
          description: "only for timers: every switch on and off, in the order of time",
          items: {
            type: "OBJECT",
            properties: {
              on: { type: "BOOLEAN", description: "true = switch the AC on, false = switch it off" },
              at: { type: "STRING", description: "24-hour HH:MM" },
              inMinutes: { type: "INTEGER", description: "instead of at: minutes from now, 1 to 1440" },
            },
            required: ["on"],
          },
        },
      },
    },
  },
};

export const SAATHI_TIMERS_TEXT = `THIS HOME CAN HAVE UP TO ${MAX_TIMERS} TIMERS, so these rules come before the ones above:
- {"kind":"timers","list":[{"on":true,"at":"05:00"},{"on":false,"at":"07:00"}]}  the AC goes on at 5 in the morning and off at 7
Use "timers" whenever the family gives a start AND an end ("on from 5 to 7", "subah 5 se 7 baje tak chala do"), or more than one time. Put EVERY on and every off in "list", in the order they happen. It is one action with one card: never ask them to say the second time separately.
"On from 5 to 7" is always two entries: on at the start, off at the end. Morning or night said once counts for both times, unless the end is clearly after it (night 10 to 5 = 22:00 and 05:00).
A new timer is added to the ones already set.
- {"kind":"cancel_timer"}  cancel ALL timers. {"kind":"cancel_timer","times":["05:00","07:00"]}  cancel only the timers at these times: take them from the timers in the facts, for "on from 5 to 7" both of them. If no timer in the facts fits, use kind "none" and say which timers are set.
Every timer works ONE time only, never daily. If they say every day, daily, roz, रोज़, हर दिन, தினமும்: suggest it for the next time only, and the answer MUST say that it works only this one time and has to be set again for the next day. Never say "roz" or "daily" as if it will repeat.`;

/** An older app or puck: a new timer takes the place of the one before, so "on from 5 to 7" cannot be done. */
export const SAATHI_ONE_TIMER_TEXT = `THIS HOME CAN HAVE ONLY ONE TIMER; a new one takes the place of the old one. If the family gives a start AND an end, or more than one time, use kind "none": setting only the start would leave the AC running. Say that this home can keep one timer until the app and the puck are updated, and ask which one they want.`;

export const SAATHI_ACTIONS_TEXT = `YOU CAN ALSO SUGGEST ONE ACTION ON THE AC. The family sees a card and must tap Yes before anything happens.
Suggest an action ONLY when the family clearly asks you to change the AC, now or at a time. For questions, use kind "none".
Actions (put them in "action"):
- {"kind":"set_temp","setC":24}  set the AC to a temperature (18 to 30 C), kept for 2 hours like their remote
- {"kind":"feel","dir":1}  they feel cold: 1 C warmer now, and the puck learns it. {"kind":"feel","dir":-1}  they feel hot or warm: 1 C cooler now
- {"kind":"ac","on":false}  switch the AC off now; {"kind":"ac","on":true}  switch it on now
- {"kind":"plan"}  go back to the ThandaGrid plan
- {"kind":"timer","on":false,"at":"19:50"}  switch the AC off at a clock time (24-hour HH:MM, today or tomorrow, whichever comes first)
- {"kind":"timer","on":false,"inMinutes":30}  switch the AC off after some minutes (1 to 1440). Use "on":true to switch it on.
- {"kind":"cancel_timer"}  cancel the timer
A timer MUST have "at" or "inMinutes": work out the 24-hour time from the family's words (night 11 = 23:00, morning 6 = 06:00).
- {"kind":"none"}  no action
When you suggest an action, say in the answer what will happen and that they need to tap Yes. Never say it is already done.
With kind "none" there is no card: then never tell them to tap Yes.
If they ask for two changes at once, suggest the first one and say in the answer that they can ask for the other one after it.
A clock time without morning or night (just "11 baje") is unclear: ask which one, with kind "none".
If the request is unclear (for example "change the AC" with no direction), ask a short question and use kind "none".
If the answer is Hinglish, Tanglish or another Indian language in English letters, put the same words in "say", EVERY word in the letters of that language (Devanagari, Tamil), the English ones too, so a voice can read them aloud ("AC ka timer 26 pe set, bas Yes tap karo" -> "एसी का टाइमर छब्बीस पे सेट, बस येस टैप करो"). Otherwise leave "say" empty.
Return JSON only: {"answer": "...", "say": "...", "action": {...}}.`;

const HHMM = /^([01]?\d|2[0-3]):([0-5]\d)$/;

/** The model's action, checked. Returns null for "none" or anything not on the list. */
export function parseAction(raw: unknown): SaathiAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.kind) {
    case "set_temp": {
      const setC = Math.round(Number(a.setC));
      return Number.isFinite(setC) && setC >= 18 && setC <= 30 ? { kind: "set_temp", setC } : null;
    }
    case "feel":
      return a.dir === 1 || a.dir === -1 ? { kind: "feel", dir: a.dir } : null;
    case "ac":
      return typeof a.on === "boolean" ? { kind: "ac", on: a.on } : null;
    case "plan":
      return { kind: "plan" };
    case "timer": {
      if (typeof a.on !== "boolean") return null;
      if (typeof a.at === "string" && HHMM.test(a.at.trim())) {
        const [h, m] = a.at.trim().split(":");
        return { kind: "timer", on: a.on, at: `${h.padStart(2, "0")}:${m}` };
      }
      const inMinutes = Math.round(Number(a.inMinutes));
      if (Number.isFinite(inMinutes) && inMinutes >= 1 && inMinutes <= 1440) return { kind: "timer", on: a.on, inMinutes };
      return null;
    }
    case "timers": {
      if (!Array.isArray(a.list) || a.list.length < 1 || a.list.length > MAX_TIMERS) return null;
      const list: TimerStep[] = [];
      for (const one of a.list) {
        const step = parseAction({ ...(one as object), kind: "timer" });
        if (step?.kind !== "timer") return null; // half of "on from 5 to 7" would leave the AC running
        list.push(step.at ? { on: step.on, at: step.at } : { on: step.on, inMinutes: step.inMinutes });
      }
      return list.length === 1 ? { kind: "timer", ...list[0] } : { kind: "timers", list };
    }
    case "cancel_timer": {
      if (!Array.isArray(a.times) || a.times.length === 0) return { kind: "cancel_timer" };
      const times = a.times.map((x) => parseAction({ kind: "timer", on: false, at: x }));
      // one that is not a time: not done, never "all" instead
      return times.every((x) => x?.kind === "timer" && x.at) ? { kind: "cancel_timer", times: times.map((x) => (x as TimerStep).at!) } : null;
    }
    default:
      return null;
  }
}

/**
 * A time in the family's own words, for a timer the model left without one: "7:50 pm", "at 9 am", "in 30 minutes",
 * "after 2 hours", "30 मिनट". A clock time needs am or pm (else it is unclear); null when nothing clear is found.
 */
export function timeFromWords(question: string): { at: string } | { inMinutes: number } | null {
  const q = question.toLowerCase();
  const span = q.match(/(\d{1,4})\s*(minutes?|mins?|मिनट|நிமிட\S*|hours?|hrs?|घंटे|घंटा|மணி\s*நேர\S*)/);
  if (span) {
    const n = Number(span[1]);
    const minutes = /^(h|घ|ம)/.test(span[2]) ? n * 60 : n;
    if (minutes >= 1 && minutes <= 1440) return { inMinutes: minutes };
  }
  const hhmm = (h: number, m: number) => ({ at: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` });
  const clock = q.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)/);
  if (clock) {
    let h = Number(clock[1]);
    const m = Number(clock[2] ?? 0);
    if (h < 1 || h > 12 || m > 59) return null;
    const pm = clock[3].startsWith("p");
    if (h === 12) h = 0;
    if (pm) h += 12;
    return hhmm(h, m);
  }
  // no am / pm: a word for the time of day decides ("रात 11 बजे", "11 at night", "சாயங்காலம் 7 மணி")
  const plain = q.match(/(\d{1,2})(?:[:.](\d{2}))?\s*(?:बजे|baje|o'?clock|மணி)?/);
  const night = /(रात|raat|night|tonight|இரவு)/.test(q);
  const evening = /(शाम|दोपहर|shaam|evening|afternoon|மாலை|சாயங்காலம்|மதியம்)/.test(q);
  const morning = /(सुबह|subah|morning|காலை)/.test(q);
  if (plain && (night || evening || morning)) {
    let h = Number(plain[1]);
    const m = Number(plain[2] ?? 0);
    if (h < 1 || h > 12 || m > 59) return null;
    if (morning) h = h === 12 ? 0 : h;
    else if (evening) h = h === 12 ? 12 : h + 12;
    else h = h === 12 ? 0 : h <= 4 ? h : h + 12; // night: 11 is 23:00, 2 is 2 AM
    return hhmm(h, m);
  }
  return null;
}

type Tongue = "english" | "hindi" | "tamil" | "hinglish" | "tanglish";
type Fixed = { answer: string; say?: string };

const HINDI = {
  time: "किस समय? सुबह या रात भी बताइए, जैसे रात 11 बजे, या 30 मिनट बाद।",
  action: "माफ़ कीजिए, मैं यह नहीं कर पाया। कृपया आसान शब्दों में फिर से बोलिए।",
  retry: "माफ़ कीजिए, अभी जवाब नहीं दे पाया। कृपया फिर से पूछिए।",
};
const TAMIL_SAYS = {
  time: "எந்த நேரம்? காலையா இரவா என்றும் சொல்லுங்கள், உதாரணமாக இரவு 11 மணி, அல்லது 30 நிமிடத்தில்.",
  action: "மன்னிக்கவும், அதைச் செய்ய முடியவில்லை. எளிய வார்த்தைகளில் மீண்டும் சொல்லுங்கள்.",
  retry: "மன்னிக்கவும், இப்போது பதில் சொல்ல முடியவில்லை. மீண்டும் கேளுங்கள்.",
};
/** Saathi's own sentences for when the model's reply cannot be used: also in the language of the chat. */
const FIXED: Record<Tongue, Record<keyof typeof HINDI, Fixed>> = {
  english: {
    time: { answer: "What time? Please also say morning or night, for example 11 at night, or in 30 minutes." },
    action: { answer: "Sorry, I could not do that. Please say it again in simple words." },
    retry: { answer: "Sorry, I could not answer just now. Please ask again." },
  },
  hindi: { time: { answer: HINDI.time }, action: { answer: HINDI.action }, retry: { answer: HINDI.retry } },
  tamil: { time: { answer: TAMIL_SAYS.time }, action: { answer: TAMIL_SAYS.action }, retry: { answer: TAMIL_SAYS.retry } },
  hinglish: {
    time: { answer: "Kitne baje? Subah ya raat bhi bata do, jaise raat 11 baje, ya 30 minute baad.", say: "कितने बजे? सुबह या रात भी बता दो, जैसे रात ग्यारह बजे, या तीस मिनट बाद।" },
    action: { answer: "Sorry, yeh nahi ho paya. Simple words mein phir se bol do.", say: "सॉरी, यह नहीं हो पाया। सिंपल वर्ड्स में फिर से बोल दो।" },
    retry: { answer: "Sorry, abhi jawab nahi de paya. Phir se pooch lo.", say: "सॉरी, अभी जवाब नहीं दे पाया। फिर से पूछ लो।" },
  },
  tanglish: {
    time: { answer: "Entha time? Kaalaiya illa raathiriya nu sollunga, raathiri 11 mani maathiri, illa 30 minute la.", say: "எந்த டைம்? காலையா இல்ல ராத்திரியா னு சொல்லுங்க, ராத்திரி பதினொரு மணி மாதிரி, இல்ல முப்பது நிமிஷத்துல." },
    action: { answer: "Sorry, atha panna mudiyala. Simple ah thirumba sollunga.", say: "சாரி, அத பண்ண முடியல. சிம்பிளா திரும்ப சொல்லுங்க." },
    retry: { answer: "Sorry, ippo badhil solla mudiyala. Thirumba kelunga.", say: "சாரி, இப்போ பதில் சொல்ல முடியல. திரும்ப கேளுங்க." },
  },
};

function tongueOf(text: string): Tongue {
  if (/[\u0900-\u097F]/.test(text)) return "hindi";
  if (/[\u0B80-\u0BFF]/.test(text)) return "tamil";
  return isHinglish(text) ? "hinglish" : isTanglish(text) ? "tanglish" : "english";
}

/** What Saathi says when no usable answer came, in the language of the question. */
export const retryFailed = (question: string): Fixed => FIXED[tongueOf(question)].retry;

/**
 * The model's whole reply: {answer, action}. A plain-text reply (older or confused model) is kept as the answer.
 * A timer without a time takes it from the family's words; if there is none, Saathi asks again instead of
 * promising a card that is not there.
 */
/** True when the model's reply is the whole JSON answer (not cut short or plain text). */
export function isCompleteReply(text: string): boolean {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    const data = JSON.parse(body) as { answer?: unknown };
    return typeof data.answer === "string" && data.answer.trim().length > 0;
  } catch {
    return false;
  }
}

/** The answer in the letters an Indian voice reads well, when the answer itself is in English letters. */
export function spokenVersion(raw: string): string | undefined {
  try {
    const { answer, say } = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "")) as { answer?: unknown; say?: unknown };
    if (typeof say !== "string" || typeof answer !== "string") return undefined;
    const indian = /[\u0900-\u0DFF]/;
    return indian.test(say) && !indian.test(answer) ? say.trim().slice(0, 1000) : undefined;
  } catch {
    return undefined;
  }
}

export function parseSaathiReply(text: string, question = ""): { answer: string; say?: string; action: SaathiAction | null } {
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "").trim();
  try {
    const data = JSON.parse(body) as { answer?: unknown; action?: Record<string, unknown> | null };
    const answer = typeof data.answer === "string" ? data.answer.trim() : "";
    if (answer) {
      const raw = data.action && typeof data.action === "object" ? data.action : null;
      let action = parseAction(raw);
      if (!action && raw?.kind === "timer" && typeof raw.on === "boolean") {
        const when = timeFromWords(question);
        action = when ? parseAction({ kind: "timer", on: raw.on, ...when }) : null;
        if (!action) return { ...FIXED[tongueOf(answer)].time, action: null };
      }
      // the model meant an action but it did not pass the checks: never leave "tap Yes" with no card
      if (!action && raw && raw.kind !== "none" && raw.kind !== undefined)
        return { ...FIXED[tongueOf(answer)].action, action: null };
      return { answer, say: spokenVersion(text), action };
    }
  } catch {
    // not JSON
  }
  return { answer: text.trim(), action: null };
}
