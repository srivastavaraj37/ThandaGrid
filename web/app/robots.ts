import type { MetadataRoute } from "next";

export const dynamic = "force-static";
/** Search engines may read the public pages. The staff area and the data routes are not for them. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/discom", "/family"] }, sitemap: "https://thanda-grid.vercel.app/sitemap.xml" };
}
