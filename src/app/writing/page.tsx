import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/contact/Footer";
import { TextLink } from "@/components/ui/TextLink";
import { PostHeader } from "@/components/writing/PostHeader";
import { posts, publishedPosts } from "@/data/posts";
import { projectSlug } from "@/data/projects";
import { site } from "@/data/site";

const description =
  "Engineering notes on computer vision, retrieval evaluation, and shipping small models with receipts.";

export const metadata: Metadata = {
  title: `Writing · ${site.name}`,
  description,
  alternates: {
    canonical: "/writing",
    types: { "application/rss+xml": "/feed.xml" },
  },
  openGraph: {
    title: `Writing · ${site.name}`,
    description,
    url: "/writing",
    type: "website",
  },
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default function WritingIndexPage() {
  const published = [...publishedPosts].sort((a, b) => b.date.localeCompare(a.date));
  const upcoming = posts.filter((p) => !p.published);

  return (
    <>
      <PostHeader current="writing" />
      <main id="main" className="mx-auto w-full max-w-[1440px] px-5 py-[clamp(4rem,3rem+4vw,8rem)] sm:px-8 lg:px-12">
        <div className="grid gap-y-6 lg:grid-cols-12 lg:gap-x-12">
          <div className="lg:col-span-7">
            <p className="flex flex-wrap items-center gap-x-4 font-mono text-[12px] text-ink-2">
              <span>Writing</span>
              <span aria-hidden>·</span>
              <TextLink href="/feed.xml">RSS feed</TextLink>
            </p>
            <h1 className="font-wide mt-5 max-w-[16ch] text-balance text-[clamp(2.25rem,1.5rem+3vw,4rem)] font-extrabold leading-[0.98] tracking-[-0.035em]">
              Notes from the training log.
            </h1>
          </div>
          <p className="max-w-[52ch] self-end text-lg leading-relaxed text-ink-2 lg:col-span-5">
            Write-ups on what moved the metric, what failed under evaluation, and the raw runs behind each project.
            Every number is checked against its source log at test time.
          </p>
        </div>

        <section aria-label="Published notes" className="mt-16 sm:mt-24">
          {published.map((post) => (
            <article
              key={post.slug}
              className="grid gap-y-4 border-t border-rule py-8 sm:py-10 lg:grid-cols-12 lg:gap-x-12"
            >
              <div className="flex flex-col gap-1 font-mono text-[12px] text-ink-2 tabular-nums lg:col-span-3">
                <time dateTime={post.date}>{formatDate(post.date)}</time>
                <span>{post.tag}</span>
                {post.project && (
                  <Link href={`/#${projectSlug(post.project)}`} className="mt-1 self-start text-ink-3 hover:text-ink">
                    <span className="link-draw">{post.project}</span>
                  </Link>
                )}
              </div>
              <div className="lg:col-span-9">
                <h2 className="text-balance text-[clamp(1.5rem,1.2rem+1.4vw,2.25rem)] font-semibold leading-[1.08] tracking-[-0.025em]">
                  <Link href={post.href} className="transition-colors hover:text-accent">
                    {post.title}
                  </Link>
                </h2>
                <p className="mt-3 max-w-[62ch] text-pretty leading-relaxed text-ink-2">{post.excerpt}</p>
                <div className="mt-4 font-medium">
                  <TextLink href={post.href} resting>
                    Read the write-up
                  </TextLink>
                </div>
              </div>
            </article>
          ))}
        </section>

        {upcoming.length > 0 && (
          <section aria-labelledby="upcoming-heading" className="mt-16 sm:mt-24">
            <h2 id="upcoming-heading" className="font-mono text-[12px] text-ink-2">
              In the notebook
            </h2>
            <div className="mt-6">
              {upcoming.map((draft) => (
                <article
                  key={draft.slug}
                  className="grid gap-y-3 border-t border-rule py-7 text-ink-2 lg:grid-cols-12 lg:gap-x-12"
                >
                  <p className="font-mono text-[12px] text-ink-3 lg:col-span-3">
                    {draft.tag} · Draft
                  </p>
                  <div className="lg:col-span-9">
                    <h3 className="text-xl font-semibold tracking-[-0.02em] text-ink">{draft.title}</h3>
                    <p className="mt-2 max-w-[60ch] text-pretty leading-relaxed text-ink-2">{draft.excerpt}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
