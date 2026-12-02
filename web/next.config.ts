import type { NextConfig } from "next";

// BUILD_TARGET=capacitor makes a static export for the Android app (web/out). API routes (route.ts) are left out
// of that build (scripts/build-app.mjs sets app/api aside); the app calls the deployed site's API through NEXT_PUBLIC_API_BASE instead.
const capacitor = process.env.BUILD_TARGET === "capacitor";

const nextConfig: NextConfig = {
  ...(capacitor
    ? {
        output: "export",
        trailingSlash: true,
        // the Android app opens straight into the DISCOM dashboard (no website overview, no family app inside)
        env: { NEXT_PUBLIC_DISCOM_APP: "1" },
        images: { unoptimized: true },
      }
    : {}),
  poweredByHeader: false,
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
  async headers() {
    return [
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

export default capacitor ? { ...nextConfig, headers: undefined, rewrites: undefined } : nextConfig;
