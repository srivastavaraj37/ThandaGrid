import { Plus } from "lucide-react";

const QUESTIONS = [
  ["Does it work when the Wi-Fi is off?", "Yes. The comfort plan runs inside the puck, so it carries on without internet. Your AC remote works as always."],
  ["Can I still use my old remote?", "Yes. The puck hears your remote, follows your choice at once and learns from it."],
  ["Can the power company switch off my AC?", "No. It can only ask for help on a hard evening, and you say yes or no. The plan never switches your AC on or off. Only you do."],
  ["How warm will my room get?", "Usually 1 to 2 °C above the number you set, one degree at a time, and only as long as nobody turns it back. Never above 27 °C, or 26 °C if a baby or an older person sleeps there, unless you already like it warmer."],
  ["Do I have to update it?", "No. New software reaches the puck over Wi-Fi when nobody is using the app. If a new version does not work, the puck goes back to the old one by itself."],
  ["Do I pay now?", "No. You send an order request, and we contact you to confirm the delivery."],
  ["What stays private?", "Your Wi-Fi password and your remote’s signals stay on the puck. Room readings and AC choices go to our cloud, to show your savings and learn what suits you."],
];

export function Questions() {
  return (
    <section aria-labelledby="questions" className="rise-in wrap grid gap-8 pt-20 md:grid-cols-[5fr_7fr] md:gap-20 md:pt-28">
      <h2 id="questions" className="m-0 text-3xl leading-[1.08] font-semibold text-balance md:text-5xl">
        Good to know before you order
      </h2>
      <div className="border-b border-line">
        {QUESTIONS.map(([q, a]) => (
          <details key={q} className="group border-t border-line">
            <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-3 text-lg font-semibold [&::-webkit-details-marker]:hidden">
              {q}
              <Plus size={22} aria-hidden className="shrink-0 text-brand transition-transform duration-200 group-open:rotate-45" />
            </summary>
            <p className="m-0 max-w-prose pb-5 text-ink-soft">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
