import { publishedPosts } from "@/data/posts";
import { site } from "@/data/site";

export const dynamic = "force-static";

const ESCAPE: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => ESCAPE[ch]);
}

export function buildRssXml(): string {
  const feedUrl = new URL("/feed.xml", site.url).toString();
  const indexUrl = new URL("/writing", site.url).toString();
  const sorted = [...publishedPosts].sort((a, b) => b.date.localeCompare(a.date));
  const lastBuild = sorted[0] ? new Date(sorted[0].date).toUTCString() : new Date(0).toUTCString();

  const items = sorted
    .map((post) => {
      const link = new URL(post.href, site.url).toString();
      const pubDate = new Date(post.date).toUTCString();
      return [
        "    <item>",
        `      <title>${esc(post.title)}</title>`,
        `      <link>${esc(link)}</link>`,
        `      <guid isPermaLink="true">${esc(link)}</guid>`,
        `      <pubDate>${esc(pubDate)}</pubDate>`,
        `      <category>${esc(post.tag)}</category>`,
        `      <description>${esc(post.excerpt)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${esc(`${site.name} · Writing`)}</title>`,
    `    <link>${esc(indexUrl)}</link>`,
    `    <description>${esc(site.pitch)}</description>`,
    "    <language>en</language>",
    `    <lastBuildDate>${esc(lastBuild)}</lastBuildDate>`,
    `    <atom:link href="${esc(feedUrl)}" rel="self" type="application/rss+xml" />`,
    items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

export function GET() {
  return new Response(buildRssXml(), {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
    },
  });
}
