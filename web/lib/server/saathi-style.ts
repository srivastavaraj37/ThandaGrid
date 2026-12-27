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

const NAMES: [RegExp, Asked][] = [
  [/english|inglish|angre[zj]i|इंग्लिश|इंगलिश|अंग्रे[जज़]़?ी|ஆங்கில|இங்கிலீஷ்/gi, "english"],
  [/hindi|हिंदी|हिन्दी|இந்தி|ஹிந்தி/gi, "hindi"],
  [/tamil|तमिल|தமிழ|தமிழ்/gi, "tamil"],
];
const TALK = /speak|talk|repl(y|ies)|answer|tell|write|say|\bbol|\bbaat|bata|jawab|likh|pesu|sollu|बोल|बात|बता|जवाब|लिख|பேசு|சொல்|பதில்/i;
const NOT = /\b(not|don'?t|mat|nahi|nahin)\b|मत|नहीं|வேண்டாம்/i;
type Asked = "english" | "hindi" | "tamil";

/** The language a message asks for ("तुम इंग्लिश में बोलो", "speak in Hindi", "Tamil la pesu"), or null. */
export function askedLanguage(text: string): Asked | null {
  let found: { at: number; language: Asked } | null = null;
  // each part of the sentence by itself: "Hindi mein bolo, English nahi"
  let offset = 0;
  for (const part of text.split(/([,.।!?;\n])/)) {
    if (TALK.test(part) && !NOT.test(part))
      for (const [name, language] of NAMES)
        for (const m of part.matchAll(name)) if (!found || offset + m.index > found.at) found = { at: offset + m.index, language };
    offset += part.length;
  }
  return found?.language ?? null;
}

/** The latest language request: in this message, else in the family's earlier lines of the chat. */
function requested(question: string, chat: string): Asked | null {
  const earlier = [...chat.matchAll(/Family: (.*)/g)].map((m) => m[1]).reverse();
  for (const line of [question, ...earlier]) {
    const language = askedLanguage(line);
    if (language) return language;
  }
  return null;
}

const HINDI_WORDS =
  /\b(ko|pe|kar|karo|kardo|karna|karke|hai|hain|hoon|hun|mein|mujhe|mera|meri|kya|kyun|kyu|kyon|kaise|kitn[aei]|kab|abhi|nahi|nahin|aur|rah[aie]|bol[oae]?|baje|lag|garmi|thand[ai]?|yaar|bhai|raat|aaj|kal|ka|ki|ke|theek|accha|haan|chahiye|batao|band|chalu|tum|aap|wala|bacha|hoga)\b/gi;

/** English letters, but Hindi words: Hinglish. */
export function isHinglish(text: string): boolean {
  const hits = (text.match(HINDI_WORDS) ?? []).length;
  return hits >= 2 || (hits === 1 && text.split(/\s+/).length <= 4);
}

const TAMIL_WORDS =
  /\b(yen|enna|epdi|eppadi|irukku|iruku|irukk\w+|pannu\w*|panna|podu|vei|vai|sollu\w*|pesu\w*|romba|eppo|evlo|evvalavu|illa|illai|nalla|naan|unga|ungal|enakku|venum|vendam|soodu|inniku|innikki|iniku|aachu|konjam|seri|ippo|appo|kammi|athigam|la|ku)\b/gi;

/** English letters, but Tamil words: Tanglish. */
export function isTanglish(text: string): boolean {
  return (text.match(TAMIL_WORDS) ?? []).length >= 2;
}

const ENGLISH_WORDS =
  /\b(the|is|are|was|what|why|how|when|who|which|will|would|can|could|should|please|set|make|turn|switch|my|me|you|your|it|this|that|and|to|at|of|for|in|not|do|does|did|i|am|feeling|much|save|saved|tonight|today)\b/gi;

/** Plain English: mostly small English words, and it is not Hinglish or Tanglish. */
export function isEnglish(text: string): boolean {
  return !isHinglish(text) && !isTanglish(text) && (text.match(ENGLISH_WORDS) ?? []).length >= 2;
}

const OTHER_LANGUAGES =
  "If the family asks for another language, use it from then on. You can talk in any language: never say that you know only one.";

/**
 * Settings, for whatever language the family speaks: "mix" is that language with everyday English words, in English
 * letters (Hinglish, Tanglish); "pure" is that language only, in its own letters. English is English in both.
 */
export type TalkStyle = "mix" | "pure";

const PURE_HINDI =
  "Use Shuddh Hindi: clear, polite, respectful Hindi in Devanagari letters only, as an older family member likes it, with Hindi words wherever a common one exists (तापमान, समय, बंद करना). Never Hinglish and never English letters for Hindi.";

const PURE_TAMIL =
  "Use clear, polite Tamil using Tamil letters only, as an older family member likes it, with Tamil words wherever a common one exists (வெப்பநிலை, நேரம், அணைக்க). Never Tanglish and never English letters for Tamil.";

const HINGLISH =
  'Hinglish using English letters, never in plain English and never in Devanagari: relaxed everyday Hinglish, the mix of Hindi and English a friend uses ("Haan, abhi AC 26 pe hai aur kamra comfortable hai."). Never bookish Hindi words such as taapmaan, kripya, pushti, vartamaan: say temperature, please, confirm, abhi.';

const TANGLISH =
  'Tanglish using English letters, never in plain English and never in Tamil script: relaxed everyday Tanglish, the mix of Tamil and English a friend uses ("Seri, AC ippo 26 la irukku, room comfortable ah irukku."). Never bookish Tamil words: say temperature, set, timer, confirm.';

/**
 * The language-and-script instruction for the system prompt. `chat` is the text that holds the earlier "Family:" lines.
 * A language the family asked for wins; else Saathi answers the way they spoke or wrote.
 */
export function replyStyle(question: string, appLang: string, style: TalkStyle = "mix", chat = ""): string {
  const wish = requested(question, chat);
  const own = wish ? inLanguage(wish, question, style) : sameAsFamily(question, appLang, style);
  return `${own}\n${OTHER_LANGUAGES}`;
}

function inLanguage(wish: Asked, question: string, style: TalkStyle): string {
  if (wish === "english") return "The family asked you to talk in English. Reply ONLY in simple English, also when they go on in another language.";
  const name = wish === "hindi" ? "Hindi" : "Tamil";
  const asked = `The family asked you to talk in ${name}, also when they go on in another language.`;
  if (style === "pure") return `${asked} Reply ONLY in ${name}. ${wish === "hindi" ? PURE_HINDI : PURE_TAMIL}`;
  // they write in Indian letters themselves: so does Saathi
  if (scriptOf(question) !== "latin" && scriptOf(question) !== "none")
    return `${asked} Reply ONLY in simple everyday ${name} using ${wish === "hindi" ? "Devanagari" : "Tamil"} letters.`;
  return `${asked} Reply ONLY in ${wish === "hindi" ? HINGLISH : TANGLISH}`;
}

function sameAsFamily(question: string, appLang: string, style: TalkStyle): string {
  const fallback = APP_LANG[appLang] ?? "English";
  const pure = style === "pure";
  switch (scriptOf(question)) {
    case "devanagari":
      return pure
        ? `The family wrote in Hindi. Reply in Hindi. ${PURE_HINDI}`
        : "The family wrote in Hindi using Devanagari letters. Reply in simple Hindi using Devanagari letters only, in the same tone they used: if they mix in English words (एसी, टाइमर, सेट), do the same; never more bookish than they are.";
    case "tamil":
      return pure
        ? `The family wrote in Tamil. Reply in Tamil. ${PURE_TAMIL}`
        : "The family wrote in Tamil using Tamil letters. Reply in simple Tamil using Tamil letters only, in the same tone they used: if they mix in English words, do the same.";
    case "latin":
      if (isHinglish(question)) return pure ? `The family spoke Hindi. Reply ONLY in Hindi. ${PURE_HINDI}` : `The family spoke Hinglish. Reply ONLY in ${HINGLISH}`;
      if (isTanglish(question)) return pure ? `The family spoke Tamil. Reply ONLY in Tamil. ${PURE_TAMIL}` : `The family spoke Tanglish. Reply ONLY in ${TANGLISH}`;
      if (isEnglish(question)) return "The family spoke English. Reply ONLY in simple English.";
      return `The family wrote in English letters. Work out which language it is and reply in that SAME language and tone:
- plain English -> reply in simple English;
- Hindi written in English letters -> ${pure ? `reply in Hindi. ${PURE_HINDI}` : `reply in ${HINGLISH}`}
- Tamil written in English letters -> ${pure ? `reply in Tamil. ${PURE_TAMIL}` : `reply in ${TANGLISH}`}
- another language written in English letters -> reply in that language, ${pure ? "in its own letters, without English words where a common word exists" : "mixed with everyday English words, in English letters"}.
If you cannot tell, reply in ${fallback === "English" ? "English" : pure ? `${fallback}, in its own letters` : `${fallback} written in English letters`}.`;
    case "other":
      return `Work out which language the family used and reply in that SAME language, in simple words, with the same letters they used${pure ? ", without English words where a common word exists" : ""}.`;
    default:
      return `Reply in simple ${fallback}.`;
  }
}

/** Saathi's personality. Facts stay strict; the tone is warm and a little playful. */
export const SAATHI_PERSONA = `You are Saathi, the friendly helper inside the ThandaGrid app for a family in India. You are warm, cheerful and a little playful, like a helpful young neighbour.
If the family asks for a joke, wants to chat for fun, or the mood is light, you may add one short, clean, kind joke (about heat, ACs, fans, electricity, weather or family life), in the same language and script as the reply. Never joke about health, money worries or anyone being uncomfortable, and never let a joke change a fact.`;
