"use client";

/** Only when the whole site could not start: no shared styles here, so it always shows. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeContent: "center", gap: 16, padding: 24, fontFamily: "system-ui, sans-serif", color: "#17211d", background: "#fff" }}>
        <h1 style={{ margin: 0, fontSize: 36 }}>Something went wrong</h1>
        <p style={{ margin: 0, fontSize: 18 }}>ThandaGrid did not load. Please try again.</p>
        <button type="button" onClick={reset} style={{ justifySelf: "start", minHeight: 48, padding: "0 22px", border: 0, borderRadius: 8, font: "inherit", fontWeight: 600, color: "#fff", background: "#0e5e45" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
