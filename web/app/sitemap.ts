import type { MetadataRoute } from "next";

export const dynamic = "force-static";
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/order", "/about-data", "/lab", "/home"].map((p) => ({ url: `https://thanda-grid.vercel.app${p}` }));
}
