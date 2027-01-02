import Link from "next/link";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

/** The page a visitor sees when an address does not exist or a page broke. */
export function Lost({ title, text, again }: { title: string; text: string; again?: () => void }) {
  return (
    <>
      <SiteHeader />
      <main className="wrap flex min-h-[62vh] flex-col items-start justify-center gap-5 py-16">
        <h1 className="m-0 max-w-2xl text-4xl font-semibold md:text-6xl">{title}</h1>
        <p className="m-0 max-w-xl text-lg text-ink-soft">{text}</p>
        <div className="mt-2 flex flex-wrap gap-3">
          {again && (
            <button type="button" onClick={again} className="btn btn-main">
              Try again
            </button>
          )}
          <Link href="/" className={again ? "btn" : "btn btn-main"}>
            Go to the home page
          </Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
