import type { MetadataRoute } from "next";
import { publishedPosts } from "@/data/posts";
import { site } from "@/data/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: site.url, changeFrequency: "monthly", priority: 1 },
    { url: new URL("/writing", site.url).toString(), changeFrequency: "monthly", priority: 0.8 },
    ...publishedPosts.map((p) => ({
      url: new URL(p.href, site.url).toString(),
      lastModified: p.date,
      changeFrequency: "yearly" as const,
      priority: 0.7,
    })),
  ];
}
