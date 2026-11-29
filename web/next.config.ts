import type { NextConfig } from "next";

// BUILD_TARGET=capacitor makes a static export for the Android app (web/out). API routes (route.ts) are left out
// of that build (scripts/build-app.mjs sets app/api aside); the app calls the deployed site's API through NEXT_PUBLIC_API_BASE instead.
const capacitor = process.env.BUILD_TARGET === "capacitor";

const nextConfig: NextConfig = {
  ...(capacitor
    ? {
        output: "export",
        trailingSlash: true,
        images: { unoptimized: true },
      }
    : {}),
  poweredByHeader: false,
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

export default capacitor ? { ...nextConfig, headers: undefined } : nextConfig;
