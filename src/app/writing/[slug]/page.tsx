import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { postBySlug, publishedPosts, type PostBlock } from "@/data/posts";
import { projectSlug } from "@/data/projects";
import { site } from "@/data/site";
import { Footer } from "@/components/contact/Footer";
import { TextLink } from "@/components/ui/TextLink";
import { PostFigure } from "@/components/writing/PostFigure";
import { PostHeader } from "@/components/writing/PostHeader";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return publishedPosts.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = postBySlug((await params).slug);
  if (!post) return {};
  return {
    title: `${post.title} · ${site.name}`,
    description: post.excerpt,
    alternates: { canonical: post.href },
    openGraph: { title: post.title, description: post.excerpt, url: post.href, type: "article", publishedTime: post.date },
    twitter: { card: "summary_large_image", title: post.title, description: post.excerpt },
  };
}

function Block({ block }: { block: PostBlock }) {
  if (block.kind === "h2") {
    return <h2 className="mt-14 text-2xl font-semibold tracking-[-0.02em] sm:text-3xl">{block.text}</h2>;
  }
  if (block.kind === "p") {
    return <p className="mt-5 text-pretty text-lg leading-relaxed text-ink-2">{block.text}</p>;
  }
  return (
    <div className="my-12 lg:-mx-24">
      <PostFigure figure={block.figure} />
    </div>
  );
}

export default async function PostPage({ params }: Props) {
  const post = postBySlug((await params).slug);
  if (!post?.body) notFound();
  const date = new Date(post.date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PostHeader />
      <main id="main" className="mx-auto w-full max-w-[1440px] px-5 py-[clamp(4rem,3rem+4vw,8rem)] sm:px-8 lg:px-12">
        <article className="mx-auto max-w-[68ch]">
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[12px] text-ink-2">
            <Link href="/writing" className="link-draw text-ink">
              All writing
            </Link>
            <span aria-hidden>·</span>
            <span>{post.tag}</span>
            <time dateTime={post.date}>{date}</time>
            {post.project && (
              <>
                <span aria-hidden>·</span>
                <Link href={`/#${projectSlug(post.project)}`} className="link-draw">
                  {post.project}
                </Link>
              </>
            )}
          </p>
          <h1 className="font-wide mt-5 text-balance text-[clamp(2rem,1.4rem+2.6vw,3.5rem)] font-extrabold leading-[1] tracking-[-0.035em]">
            {post.title}
          </h1>
          <p className="mt-6 text-pretty text-xl leading-snug text-ink">{post.excerpt}</p>
          {post.body.map((block, i) => (
            <Block key={i} block={block} />
          ))}
          {post.sources && (
            <footer className="mt-16 border-t border-rule pt-6">
              <h2 className="font-mono text-[12px] text-ink-2">Sources</h2>
              <ul className="mt-2 flex flex-col">
                {post.sources.map((s) => (
                  <li key={s.href}>
                    <TextLink href={s.href} external>
                      {s.label}
                    </TextLink>
                  </li>
                ))}
              </ul>
            </footer>
          )}
        </article>
      </main>
      <Footer />
    </>
  );
}
