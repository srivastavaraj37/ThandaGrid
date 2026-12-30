"use client";

import { Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Problem } from "@/components/discom/fields";
import { cn } from "@/lib/format";
import { newId } from "@/lib/new-id";
import { checkReview, REVIEW_LIMITS, type ReviewProblems, SEEN, type Seen, type ShownReview, summary } from "@/lib/review";
import { Text } from "./text-field";

const FEEL = ["", "Not for me", "Could be better", "It is okay", "I like it", "I love it"];
/** Loaded once for the whole page: the stars under the name and the list further down show the same reviews. */
let loaded: Promise<ShownReview[]> | null = null;
const loadReviews = () =>
  (loaded ??= fetch("/api/review", { signal: AbortSignal.timeout(15_000) })
    .then((r) => (r.ok ? r.json() : Promise.reject()))
    .then((d) => d.reviews as ShownReview[])
    .catch((err) => {
      loaded = null;
      throw err;
    }));

/** The average under the product name. Nothing is shown while there is no review. */
export function StarsLine() {
  const [reviews, setReviews] = useState<ShownReview[]>([]);
  useEffect(() => {
    loadReviews().then(setReviews, () => {});
  }, []);
  const sum = summary(reviews);
  if (!sum) return null;
  return (
    <a href="#reviews" className="mt-4 inline-flex min-h-11 items-center gap-2.5 text-ink no-underline hover:underline">
      <Stars value={sum.average} />
      <span>
        <b className="font-semibold">{sum.average.toFixed(1)}</b> · {sum.count} {sum.count === 1 ? "review" : "reviews"}
      </span>
    </a>
  );
}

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

type Sort = "new" | "high" | "low";
const SORTS: Record<Sort, string> = { new: "Newest first", high: "Most stars first", low: "Fewest stars first" };
const FIRST = 6;

export function Reviews() {
  const [reviews, setReviews] = useState<ShownReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [only, setOnly] = useState(0);
  const [sort, setSort] = useState<Sort>("new");
  const [writing, setWriting] = useState(false);
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    loadReviews().then(setReviews, () => setFailed(true));
  }, []);
  const sum = summary(reviews ?? []);
  const list = (reviews ?? [])
    .filter((r) => !only || r.stars === only)
    .sort((a, b) => (sort === "new" ? 0 : sort === "high" ? b.stars - a.stars : a.stars - b.stars) || b.created_at.localeCompare(a.created_at));
  const shown = all ? list : list.slice(0, FIRST);
  const write = () => {
    setWriting(true);
    requestAnimationFrame(() => form.current?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }));
  };

  return (
    <section id="reviews" aria-labelledby="reviews-title" className="wrap scroll-mt-20 pt-20 md:pt-28">
      <h2 id="reviews-title" className="m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]">
        Reviews
      </h2>
      <div className="mt-8 grid items-start gap-10 md:mt-10 md:grid-cols-[19rem_minmax(0,1fr)] md:gap-16 lg:gap-24">
        <div className="md:sticky md:top-24">
          {sum ? (
            <>
              <p className="m-0 flex items-center gap-4">
                <b className="text-7xl leading-none font-semibold">{sum.average.toFixed(1)}</b>
                <span className="leading-snug">
                  <Stars value={sum.average} size={22} />
                  <span className="block text-ink-soft">
                    {sum.count} {sum.count === 1 ? "review" : "reviews"}
                  </span>
                </span>
              </p>
              <ul className="m-0 mt-5 list-none p-0">
                {sum.bars.map((b) => (
                  <li key={b.stars}>
                    <button
                      type="button"
                      disabled={!b.count}
                      aria-pressed={only === b.stars}
                      aria-label={`${b.stars} ${b.stars === 1 ? "star" : "stars"}: ${b.count}. Show only these`}
                      onClick={() => setOnly(only === b.stars ? 0 : b.stars)}
                      className={cn("-mx-2 grid min-h-9 w-[calc(100%+1rem)] grid-cols-[2rem_1fr_1.5rem] items-center gap-3 rounded-md px-2 transition-colors enabled:hover:bg-surface-2 disabled:text-ink-soft", only === b.stars && "bg-surface-2")}
                    >
                      <span aria-hidden className="flex items-center gap-1">
                        {b.stars}
                        <Star size={14} strokeWidth={0} fill="var(--star)" />
                      </span>
                      <span aria-hidden className="h-2 overflow-hidden rounded-full bg-line">
                        <span className="block h-full rounded-full bg-[var(--star)]" style={{ width: `${(b.count / sum.count) * 100}%` }} />
                      </span>
                      <span aria-hidden className="text-right tabular-nums">
                        {b.count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={write} className="btn btn-main mt-5 w-full">
                Write a review
              </button>
            </>
          ) : (
            <p className="m-0 text-lg text-ink-soft">
              {failed ? "The reviews cannot be loaded right now. Try again in a minute." : reviews ? "No reviews yet. Yours can be the first." : "Loading the reviews…"}
            </p>
          )}
          <p className="m-0 mt-4 text-ink-soft">Reviews appear at once. We only hold back spam and abuse, never low stars.</p>
        </div>

        <div className="min-w-0">
          {(writing || (!sum && (reviews || failed))) && (
            <div ref={form} className={cn(sum && "order-open mb-10")}>
              <ReviewForm
                onShown={(r) => {
                  setReviews((old) => [r, ...(old ?? [])]);
                  setWriting(true);
                  setOnly(0);
                }}
              />
            </div>
          )}
          {sum && (
            <>
              {(sum.count > 1 || only > 0) && (
                <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 pb-4">
                  {only ? (
                    <button type="button" onClick={() => setOnly(0)} className="btn rounded-full font-normal">
                      {only === 1 ? "1 star" : `${only} stars`}
                      <X size={16} aria-hidden />
                      <span className="sr-only">Show all reviews</span>
                    </button>
                  ) : (
                    <span className="text-ink-soft">
                      {list.length} {list.length === 1 ? "review" : "reviews"}
                    </span>
                  )}
                  <label className="flex items-center gap-2">
                    <span className="sr-only">Order of the reviews</span>
                    <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="h-11 rounded-md border border-line-strong bg-surface px-3 text-ink hover:border-ink">
                      {(Object.keys(SORTS) as Sort[]).map((k) => (
                        <option key={k} value={k}>
                          {SORTS[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <ul className="m-0 list-none border-t border-line p-0">
                {shown.map((r) => (
                  <li key={r.id} className="grid gap-x-10 gap-y-3 border-b border-line py-7 lg:grid-cols-[12rem_minmax(0,1fr)]">
                    <div className="flex items-center gap-3 self-start">
                      <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-2 text-lg font-semibold uppercase">
                        {[...r.name][0]}
                      </span>
                      <p className="m-0 min-w-0 leading-snug">
                        <b className="block font-semibold break-words">{r.name}</b>
                        <span className="block text-ink-soft">{SEEN[r.seen].tag}</span>
                      </p>
                    </div>
                    <div className="min-w-0">
                      <p className="m-0 flex flex-wrap items-center gap-x-3 leading-none">
                        <Stars value={r.stars} size={20} />
                        <span className="text-ink-soft">{day(r.created_at)}</span>
                      </p>
                      <p className="m-0 mt-2.5 max-w-[62ch] text-lg leading-relaxed break-words">{r.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
              {!all && list.length > FIRST && (
                <button type="button" onClick={() => setAll(true)} className="btn mt-6">
                  Show all {list.length} reviews
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

const NOT_SAVED = "Your review was not saved. Wait a minute, then try again. Your words are still here.";

function ReviewForm({ onShown }: { onShown: (r: ShownReview) => void }) {
  const [stars, setStars] = useState(0);
  const [over, setOver] = useState(0);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [seen, setSeen] = useState<Seen | "">("");
  const [problems, setProblems] = useState<ReviewProblems>({});
  const [state, setState] = useState<"write" | "busy" | "done" | "waits">("write");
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
      if (res.ok) {
        const { shown } = await res.json();
        if (shown) onShown({ stars, name: name.trim(), text: text.trim(), seen: seen as Seen, id: id.current, created_at: new Date().toISOString() });
        return setState(shown ? "done" : "waits");
      }
      setFailed(res.status === 429 ? "Too many reviews at the moment. Wait a few minutes, then try again." : NOT_SAVED);
    } catch {
      setFailed(NOT_SAVED);
    }
    setState("write");
  };

  if (state === "done" || state === "waits")
    return (
      <div role="status" className="rounded-lg bg-surface-2 p-6 sm:p-8">
        <Stars value={stars} size={28} />
        <p className="m-0 mt-3 text-2xl font-semibold">Thank you, {name.trim()}</p>
        <p className="m-0 mt-1 text-ink-soft">{state === "done" ? "Your review is on this page now." : "The team looks at your review first. It then appears on this page."}</p>
      </div>
    );

  const lit = over || stars;
  return (
    <form ref={form} onSubmit={submit} noValidate aria-label="Write a review" className="flex flex-col gap-5 rounded-lg bg-surface-2 p-6 sm:p-8">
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
