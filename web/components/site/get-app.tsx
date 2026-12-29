import { Download } from "lucide-react";
import Link from "next/link";
import { APP_FILE, APP_NEEDS } from "@/lib/app-download";

/** QR code of https://thanda-grid.vercel.app/ThandaGrid.apk: a phone that scans it starts the download. */
const QR = { size: 33, path: "M0 0h7v1h-7zM9 0h1v1h-1zM12 0h1v1h-1zM14 0h1v1h-1zM16 0h1v1h-1zM18 0h3v1h-3zM23 0h1v1h-1zM26 0h7v1h-7zM0 1h1v1h-1zM6 1h1v1h-1zM11 1h1v1h-1zM15 1h1v1h-1zM18 1h1v1h-1zM24 1h1v1h-1zM26 1h1v1h-1zM32 1h1v1h-1zM0 2h1v1h-1zM2 2h3v1h-3zM6 2h1v1h-1zM8 2h1v1h-1zM14 2h2v1h-2zM19 2h4v1h-4zM26 2h1v1h-1zM28 2h3v1h-3zM32 2h1v1h-1zM0 3h1v1h-1zM2 3h3v1h-3zM6 3h1v1h-1zM8 3h1v1h-1zM15 3h1v1h-1zM18 3h1v1h-1zM21 3h1v1h-1zM24 3h1v1h-1zM26 3h1v1h-1zM28 3h3v1h-3zM32 3h1v1h-1zM0 4h1v1h-1zM2 4h3v1h-3zM6 4h1v1h-1zM8 4h3v1h-3zM14 4h3v1h-3zM20 4h2v1h-2zM23 4h1v1h-1zM26 4h1v1h-1zM28 4h3v1h-3zM32 4h1v1h-1zM0 5h1v1h-1zM6 5h1v1h-1zM8 5h1v1h-1zM10 5h2v1h-2zM19 5h1v1h-1zM21 5h1v1h-1zM24 5h1v1h-1zM26 5h1v1h-1zM32 5h1v1h-1zM0 6h7v1h-7zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM14 6h1v1h-1zM16 6h1v1h-1zM18 6h1v1h-1zM20 6h1v1h-1zM22 6h1v1h-1zM24 6h1v1h-1zM26 6h7v1h-7zM8 7h1v1h-1zM10 7h2v1h-2zM16 7h1v1h-1zM19 7h4v1h-4zM24 7h1v1h-1zM0 8h1v1h-1zM2 8h5v1h-5zM9 8h3v1h-3zM13 8h1v1h-1zM16 8h2v1h-2zM19 8h2v1h-2zM24 8h1v1h-1zM26 8h5v1h-5zM0 9h1v1h-1zM2 9h2v1h-2zM5 9h1v1h-1zM8 9h1v1h-1zM11 9h3v1h-3zM16 9h2v1h-2zM19 9h2v1h-2zM23 9h1v1h-1zM26 9h2v1h-2zM29 9h2v1h-2zM32 9h1v1h-1zM4 10h5v1h-5zM13 10h5v1h-5zM22 10h1v1h-1zM24 10h1v1h-1zM28 10h1v1h-1zM30 10h2v1h-2zM0 11h3v1h-3zM4 11h1v1h-1zM7 11h1v1h-1zM12 11h2v1h-2zM15 11h1v1h-1zM17 11h4v1h-4zM23 11h1v1h-1zM26 11h1v1h-1zM28 11h3v1h-3zM0 12h1v1h-1zM4 12h3v1h-3zM8 12h1v1h-1zM14 12h3v1h-3zM19 12h5v1h-5zM25 12h1v1h-1zM28 12h2v1h-2zM32 12h1v1h-1zM0 13h2v1h-2zM3 13h3v1h-3zM7 13h1v1h-1zM9 13h3v1h-3zM15 13h1v1h-1zM18 13h1v1h-1zM23 13h1v1h-1zM26 13h1v1h-1zM30 13h3v1h-3zM0 14h1v1h-1zM2 14h1v1h-1zM5 14h4v1h-4zM14 14h5v1h-5zM20 14h3v1h-3zM25 14h2v1h-2zM28 14h4v1h-4zM0 15h5v1h-5zM7 15h4v1h-4zM12 15h1v1h-1zM14 15h2v1h-2zM18 15h1v1h-1zM21 15h2v1h-2zM24 15h3v1h-3zM29 15h2v1h-2zM6 16h2v1h-2zM11 16h1v1h-1zM14 16h2v1h-2zM17 16h1v1h-1zM22 16h1v1h-1zM24 16h2v1h-2zM27 16h2v1h-2zM32 16h1v1h-1zM1 17h3v1h-3zM5 17h1v1h-1zM9 17h3v1h-3zM16 17h1v1h-1zM18 17h2v1h-2zM21 17h1v1h-1zM23 17h1v1h-1zM25 17h3v1h-3zM29 17h2v1h-2zM32 17h1v1h-1zM2 18h1v1h-1zM4 18h1v1h-1zM6 18h1v1h-1zM11 18h5v1h-5zM18 18h1v1h-1zM21 18h1v1h-1zM26 18h3v1h-3zM30 18h2v1h-2zM2 19h1v1h-1zM5 19h1v1h-1zM7 19h1v1h-1zM9 19h4v1h-4zM16 19h1v1h-1zM20 19h3v1h-3zM24 19h2v1h-2zM27 19h4v1h-4zM1 20h1v1h-1zM3 20h4v1h-4zM8 20h4v1h-4zM18 20h1v1h-1zM21 20h1v1h-1zM24 20h2v1h-2zM27 20h1v1h-1zM29 20h1v1h-1zM31 20h1v1h-1zM0 21h5v1h-5zM8 21h1v1h-1zM11 21h3v1h-3zM15 21h2v1h-2zM20 21h4v1h-4zM26 21h1v1h-1zM29 21h1v1h-1zM32 21h1v1h-1zM0 22h1v1h-1zM3 22h1v1h-1zM6 22h2v1h-2zM10 22h5v1h-5zM17 22h3v1h-3zM22 22h1v1h-1zM24 22h2v1h-2zM31 22h1v1h-1zM0 23h1v1h-1zM2 23h1v1h-1zM5 23h1v1h-1zM7 23h2v1h-2zM11 23h1v1h-1zM13 23h2v1h-2zM16 23h1v1h-1zM19 23h5v1h-5zM27 23h1v1h-1zM29 23h3v1h-3zM0 24h1v1h-1zM2 24h10v1h-10zM14 24h1v1h-1zM17 24h1v1h-1zM19 24h1v1h-1zM22 24h7v1h-7zM31 24h2v1h-2zM8 25h1v1h-1zM12 25h3v1h-3zM17 25h4v1h-4zM22 25h1v1h-1zM24 25h1v1h-1zM28 25h1v1h-1zM30 25h2v1h-2zM0 26h7v1h-7zM10 26h1v1h-1zM12 26h4v1h-4zM17 26h1v1h-1zM20 26h1v1h-1zM22 26h3v1h-3zM26 26h1v1h-1zM28 26h1v1h-1zM30 26h2v1h-2zM0 27h1v1h-1zM6 27h1v1h-1zM8 27h2v1h-2zM12 27h1v1h-1zM15 27h4v1h-4zM23 27h2v1h-2zM28 27h5v1h-5zM0 28h1v1h-1zM2 28h3v1h-3zM6 28h1v1h-1zM8 28h3v1h-3zM16 28h1v1h-1zM19 28h4v1h-4zM24 28h6v1h-6zM31 28h2v1h-2zM0 29h1v1h-1zM2 29h3v1h-3zM6 29h1v1h-1zM8 29h1v1h-1zM10 29h3v1h-3zM15 29h1v1h-1zM18 29h1v1h-1zM21 29h1v1h-1zM24 29h2v1h-2zM28 29h3v1h-3zM32 29h1v1h-1zM0 30h1v1h-1zM2 30h3v1h-3zM6 30h1v1h-1zM8 30h1v1h-1zM10 30h1v1h-1zM12 30h1v1h-1zM14 30h3v1h-3zM20 30h1v1h-1zM26 30h2v1h-2zM30 30h1v1h-1zM0 31h1v1h-1zM6 31h1v1h-1zM11 31h1v1h-1zM13 31h1v1h-1zM15 31h1v1h-1zM21 31h1v1h-1zM25 31h1v1h-1zM28 31h3v1h-3zM0 32h7v1h-7zM8 32h2v1h-2zM11 32h1v1h-1zM13 32h3v1h-3zM17 32h1v1h-1zM22 32h1v1h-1zM24 32h1v1h-1zM27 32h1v1h-1zM31 32h1v1h-1z" };

/** The app itself: one button, and on a big screen a code that brings it straight to the phone. */
export function GetApp() {
  return (
    <section aria-labelledby="get-app" className="rise-in wrap grid items-center gap-10 pt-20 md:grid-cols-[1fr_auto] md:gap-20 md:pt-28">
      <div className="flex flex-col items-start">
        <h2 id="get-app" className="m-0 text-3xl leading-[1.1] font-semibold text-balance md:text-[2.75rem]">
          Get the app on your phone
        </h2>
        <p className="m-0 mt-4 max-w-2xl text-lg">Free for the whole family. No ThandaPuck yet? Look around with the demo puck.</p>
        <a href={APP_FILE} download className="btn btn-main mt-7 min-h-13 px-6 text-lg">
          <Download size={20} strokeWidth={2.25} aria-hidden />
          Download for Android
        </a>
        <p className="m-0 mt-3 text-ink-soft">
          {APP_NEEDS}. On an iPhone,{" "}
          <Link href="/home" className="link">
            use it in the browser
          </Link>
          .
        </p>
      </div>
      <figure className="m-0 flex flex-col items-center gap-3 max-md:hidden">
        <svg viewBox={`-3 -3 ${QR.size + 6} ${QR.size + 6}`} role="img" aria-label="Code to scan with a phone, to download the app" shapeRendering="crispEdges" className="w-52 rounded-lg border border-line bg-white">
          <path d={QR.path} fill="#17211d" />
        </svg>
        <figcaption className="text-ink-soft">Or scan with your phone</figcaption>
      </figure>
    </section>
  );
}
