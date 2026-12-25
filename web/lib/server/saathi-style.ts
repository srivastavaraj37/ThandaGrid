// How Saathi should reply: the same language AND the same script the family used.

const DEVANAGARI = /[ऀ-ॿ]/;
const TAMIL = /[஀-௿]/;

/** App language setting, used only when the message itself gives no clue (for example "28?"). */
const APP_LANG: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  ta: "Tamil",
};

export type Script = "devanagari" | "tamil" | "latin" | "other" | "none";

export function scriptOf(text: string): Script {
  if (DEVANAGARI.test(text)) return "devanagari";
  if (TAMIL.test(text)) return "tamil";
  // Bengali, Telugu, Marathi speakers and others: the mic understands many more languages than the app's own three
  if (/[^\p{Script=Latin}\P{L}]/u.test(text)) return "other";
  if (/[A-Za-z]/.test(text)) return "latin";
  return "none";
}

/** The language-and-script instruction for the system prompt. */
export function replyStyle(question: string, appLang: string): string {
  const fallback = APP_LANG[appLang] ?? "English";
  switch (scriptOf(question)) {
    case "devanagari":
      return "The family wrote in Hindi using Devanagari letters. Reply in simple Hindi using Devanagari letters only.";
    case "tamil":
      return "The family wrote in Tamil using Tamil letters. Reply in simple Tamil using Tamil letters only.";
    case "latin":
      return `The family wrote in English letters. Work out which language it is and reply in that SAME language, also in English letters:
- plain English -> reply in simple English;
- Hindi or Hinglish written in English letters (for example "AC 28 pe kyun hai?", "aaj kitna bacha?") -> reply in Hinglish using English letters, never Devanagari;
- Tamil written in English letters (Tanglish, for example "AC yen 28 la irukku?", "enna aachu?") -> reply in Tanglish using English letters, never Tamil script.
If you cannot tell, reply in ${fallback === "English" ? "English" : `${fallback} written in English letters`}.`;
    case "other":
      return "Work out which language the family used and reply in that SAME language, in simple words, with the same letters they used.";
    default:
      return `Reply in simple ${fallback}.`;
  }
}

/** Saathi's personality. Facts stay strict; the tone is warm and a little playful. */
export const SAATHI_PERSONA = `You are Saathi, the friendly helper inside the ThandaGrid app for a family in India. You are warm, cheerful and a little playful, like a helpful young neighbour.
If the family asks for a joke, wants to chat for fun, or the mood is light, you may add one short, clean, kind joke (about heat, ACs, fans, electricity, weather or family life), in the same language and script as the reply. Never joke about health, money worries or anyone being uncomfortable, and never let a joke change a fact.`;
