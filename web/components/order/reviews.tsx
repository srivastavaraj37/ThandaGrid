"use client";

import { Star } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Problem } from "@/components/discom/fields";
import { cn } from "@/lib/format";
import { newId } from "@/lib/new-id";
import { checkReview, REVIEW_LIMITS, type ReviewProblems, SEEN, type Seen, type ShownReview, summary } from "@/lib/review";
import { Text } from "./text-field";

const FEEL = ["", "Not for me", "Could be better", "It is okay", "I like it", "I love it"];
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });

export function Stars({ value, size = 20 }: { value: number; size?: number }) {
  return (
    <span role="img" aria-label={`${Number(value.toFixed(1))} of 5 stars`} className="relative inline-flex text-line-strong">
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className="relative">
          <Star size={size} aria-hidden strokeWidth={1.5} />
          <span className="absolute inset-0 overflow-hidden text-[var(--star)]" style={{ width: `${Math.min(1, Math.max(0, value - n + 1)) * 100}%` }}>
            <Star size={size} aria-hidden strokeWidth={1.5} fill="currentColor" />
          </span>
        </span>
      ))}
    </span>
  );
}

export function Reviews() {
  const [reviews, setReviews] = useState<ShownReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  useEffect(() => {
    fetch("/api/review", { signal: AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setReviews(d.reviews))
      .catch(() => setFailed(true));
  }, []);
  const sum = summary(reviews ?? []);
  const shown = all ? reviews : reviews?.slice(0, 6);

  return (
    <section id="reviews" aria-labelledby="reviews-title" className="wrap scroll-mt-20 pt-20 md:pt-28">
      <div className="grid gap-10 md:grid-cols-[5fr_7fr] md:gap-20">
        <div>
          <h2 id="reviews-title" className="m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]">
            What people say
          </h2>
          {sum ? (
            <>
              <p className="m-0 mt-6 flex items-center gap-4">
                <b className="text-6xl leading-none font-semibold">{sum.average.toFixed(1)}</b>
                <span>
                  <Stars value={sum.average} size={22} />
                  <span className="block text-ink-soft">
                    {sum.count} {sum.count === 1 ? "review" : "reviews"}
                  </span>
                </span>
              </p>
              <dl className="m-0 mt-6 flex max-w-sm flex-col gap-2">
                {sum.bars.map((b) => (
                  <div key={b.stars} className="grid grid-cols-[4rem_1fr_2rem] items-center gap-3">
                    <dt>{b.stars === 1 ? "1 star" : `${b.stars} stars`}</dt>
                    <dd aria-hidden className="m-0 h-2 overflow-hidden rounded-full bg-line">
                      <span className="block h-full bg-[var(--star)]" style={{ width: `${(b.count / sum.count) * 100}%` }} />
                    </dd>
                    <dd className="m-0 text-right text-ink-soft">{b.count}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : (
            <p className="m-0 mt-4 max-w-sm text-lg text-ink-soft">
              {failed ? "The reviews cannot be loaded right now. Try again in a minute." : reviews ? "No reviews yet. Yours can be the first." : "Loading the reviews…"}
            </p>
          )}
          <p className="m-0 mt-6 max-w-sm text-ink-soft">
            We read each review before it appears here. We only hold back spam and abuse, never low stars.
          </p>
        </div>
        <ReviewForm />
      </div>

      {shown && shown.length > 0 && (
        <ul className="m-0 mt-14 grid list-none gap-x-20 p-0 md:grid-cols-2">
          {shown.map((r) => (
            <li key={r.id} className="border-t border-line py-6">
              <Stars value={r.stars} size={18} />
              <p className="m-0 mt-2 text-lg break-words">{r.text}</p>
              <p className="m-0 mt-3 break-words">
                <b className="font-semibold">{r.name}</b> <span className="text-ink-soft">· {SEEN[r.seen].tag} · {day(r.created_at)}</span>
              </p>
            </li>
          ))}
        </ul>
      )}
      {!all && reviews && reviews.length > 6 && (
        <button type="button" onClick={() => setAll(true)} className="btn mt-2">
          Show all {reviews.length} reviews
        </button>
      )}
    </section>
  );
}

const NOT_SAVED = "Your review was not saved. Wait a minute, then try again. Your words are still here.";

function ReviewForm() {
  const [stars, setStars] = useState(0);
  const [over, setOver] = useState(0);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [seen, setSeen] = useState<Seen | "">("");
  const [problems, setProblems] = useState<ReviewProblems>({});
  const [state, setState] = useState<"write" | "busy" | "done">("write");
  const [failed, setFailed] = useState<string | null>(null);
  const id = useRef("");
  const form = useRef<HTMLFormElement>(null);
  const clear = (key: keyof ReviewProblems) => setProblems((p) => ({ ...p, [key]: undefined }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const review = { stars, name, text, seen };
    const found = checkReview(review);
    setProblems(found);
    const first = (["stars", "text", "seen", "name"] as const).find((k) => found[k]);
    if (first) return form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    // the same id on a second try, so a lost answer never makes two reviews
    id.current ||= newId();
    setState("busy");
    setFailed(null);
    try {
      const res = await fetch("/api/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...review, id: id.current }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return setState("done");
      setFailed(res.status === 429 ? "Too many reviews at the moment. Wait a few minutes, then try again." : NOT_SAVED);
    } catch {
      setFailed(NOT_SAVED);
    }
    setState("write");
  };

  if (state === "done")
    return (
      <div role="status" className="self-start rounded-lg bg-surface-2 p-6 sm:p-8">
        <Stars value={stars} size={28} />
        <p className="m-0 mt-3 text-2xl font-semibold">Thank you, {name.trim()}</p>
        <p className="m-0 mt-1 text-ink-soft">We read your review first. It then appears on this page.</p>
      </div>
    );

  const lit = over || stars;
  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Write a review" className="flex flex-col gap-5 self-start rounded-lg bg-surface-2 p-6 sm:p-8">
      <fieldset className="m-0 border-0 p-0">
        <legend className="p-0 text-xl font-semibold">How do you like the ThandaPuck?</legend>
        <div className="mt-2 -ml-1.5 flex flex-wrap items-center gap-x-4" onMouseLeave={() => setOver(0)}>
          <span className="flex">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} onMouseEnter={() => setOver(n)} className="relative cursor-pointer rounded-md p-1.5 has-focus-visible:outline-3 has-focus-visible:outline-brand">
                <input
                  type="radio"
                  name="stars"
                  value={n}
                  checked={stars === n}
                  onChange={() => {
                    setStars(n);
                    clear("stars");
                  }}
                  aria-label={`${n} ${n === 1 ? "star" : "stars"}: ${FEEL[n]}`}
                  className="absolute inset-0 cursor-pointer opacity-0"
                />
                <Star size={36} aria-hidden strokeWidth={1.4} className={cn("transition-[color,transform] duration-150", n <= lit ? "text-[var(--star)]" : "text-line-strong", over === n && "scale-110")} fill={n <= lit ? "currentColor" : "none"} />
              </label>
            ))}
          </span>
          <span aria-hidden className="text-lg">
            {FEEL[lit]}
          </span>
        </div>
        {problems.stars && <span className="text-warm-ink">{problems.stars}</span>}
      </fieldset>
      {stars > 0 && (
        <div className="order-open flex flex-col gap-5">
          <Text
            group="review"
            label="Your comment"
            name="text"
            long
            placeholder="What do you like? What would you change?"
            maxLength={REVIEW_LIMITS.text}
            value={text}
            onValue={(v) => {
              setText(v);
              clear("text");
            }}
            problem={problems.text}
          />
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 font-semibold">What have you seen of ThandaGrid?</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SEEN) as Seen[]).map((k) => (
                <label key={k} className={cn("btn relative cursor-pointer bg-surface font-normal has-focus-visible:outline-3 has-focus-visible:outline-brand", seen === k && "border-brand bg-brand text-on-brand hover:border-brand")}>
                  <input
                    type="radio"
                    name="seen"
                    value={k}
                    checked={seen === k}
                    onChange={() => {
                      setSeen(k);
                      clear("seen");
                    }}
                    className="absolute inset-0 cursor-pointer opacity-0"
                  />
                  {SEEN[k].ask}
                </label>
              ))}
            </div>
            {problems.seen && <span className="mt-1.5 block text-warm-ink">{problems.seen}</span>}
          </fieldset>
          <Text
            group="review"
            label="Name shown with the review"
            name="name"
            autoComplete="name"
            maxLength={REVIEW_LIMITS.name}
            value={name}
            onValue={(v) => {
              setName(v);
              clear("name");
            }}
            problem={problems.name}
          />
          {failed && <Problem>{failed}</Problem>}
          <button type="submit" disabled={state === "busy"} className="btn btn-main self-start disabled:opacity-60">
            {state === "busy" ? "Sending…" : "Send review"}
          </button>
        </div>
      )}
    </form>
  );
}
