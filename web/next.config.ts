import type { NextConfig } from "next";

// BUILD_TARGET=capacitor makes a static export for the Android app (web/out). API routes (route.ts) are left out
// of that build (scripts/build-app.mjs sets app/api aside); the app calls the deployed site's API through NEXT_PUBLIC_API_BASE instead.
const capacitor = process.env.BUILD_TARGET === "capacitor";

/** Only the host part of the MQTT broker address, so the browser may connect to our broker and no other. */
const mqttHost = (() => {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_MQTT_URL || "");
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
})();
const dev = process.env.NODE_ENV !== "production";

/** What a page may load and connect to. Anything else is refused by the browser. */
const csp = (connect: string, script = "") =>
  [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${script}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com",
    "media-src 'self' data: blob:",
    "worker-src 'self' blob:",
    `connect-src 'self' ${connect}${dev ? " ws:" : ""}`,
    "frame-src 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");

const SECURITY = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
];

/** Sign-in for families is on the site only when the family app is built live and has its Firebase key. */
const familyLogin = process.env.EXPO_PUBLIC_USE_MOCK === "false" && !!process.env.EXPO_PUBLIC_FIREBASE_API_KEY;

const nextConfig: NextConfig = {
  ...(capacitor
    ? {
        output: "export",
        trailingSlash: true,
        // the Android app opens straight into the DISCOM dashboard (no website overview, no family app inside)
        env: { NEXT_PUBLIC_DISCOM_APP: "1" },
        images: { unoptimized: true },
      }
    : { env: { NEXT_PUBLIC_FAMILY_LOGIN: familyLogin ? "1" : "" } }),
  poweredByHeader: false,
  serverExternalPackages: ["mqtt"],
  // The family app (built from family-app into public/family) is a single-page app:
  // any /family/... path that is not a file loads its index.html.
  async rewrites() {
    return {
      beforeFiles: [{ source: "/family", destination: "/family/index.html" }],
      afterFiles: [],
      // only page paths (no file extension), so a missing script is a 404 and not HTML
      fallback: [{ source: "/family/:path((?!.*\\.).*)", destination: "/family/index.html" }],
    };
  },
  async redirects() {
    return [{ source: "/device", destination: "/discom/prototype", permanent: false }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY },
      {
        source: "/((?!family).*)",
        headers: [{ key: "Content-Security-Policy", value: csp(`${mqttHost} https://api.open-meteo.com`) }],
      },
      {
        // the family app is its own program (its QR scanner is WebAssembly)
        source: "/family/:path*",
        headers: [{ key: "Content-Security-Policy", value: csp("https: wss: data: blob:", " 'wasm-unsafe-eval'") }],
      },
      {
        source: "/ThandaGrid.apk",
        headers: [
          { key: "Content-Type", value: "application/vnd.android.package-archive" },
          { key: "Content-Disposition", value: 'attachment; filename="ThandaGrid.apk"' },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default capacitor ? { ...nextConfig, headers: undefined, rewrites: undefined, redirects: undefined } : nextConfig;
