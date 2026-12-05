import Link from "next/link";
import { site } from "@/data/site";
import { writingNav } from "@/data/nav";
import { ThemeToggle } from "@/components/nav/ThemeToggle";
import { cn } from "@/lib/utils";

export function PostHeader({ current }: { current?: "writing" }) {
  const onIndex = current === "writing";
  return (
    <header id="top" className="border-b border-rule">
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12"
      >
        <Link href="/" className="font-wide inline-flex min-h-11 items-center text-[17px] font-extrabold tracking-[-0.02em]">
          {site.name}
        </Link>
        <div className="flex items-center gap-3.5 text-[13px] font-medium sm:gap-6 sm:text-[14px]">
          <Link href="/#work" className="inline-flex min-h-11 items-center text-ink-2 hover:text-ink">
            <span className="link-draw">Work</span>
          </Link>
          <Link
            href={writingNav.href}
            aria-current={onIndex ? "page" : undefined}
            className={cn("inline-flex min-h-11 items-center transition-colors", onIndex ? "text-ink" : "text-ink-2 hover:text-ink")}
          >
            <span className={cn("link-draw", onIndex && "link-rest")}>{writingNav.label}</span>
          </Link>
          <a href={site.resume} className="inline-flex min-h-11 items-center text-ink">
            <span className="link-draw">Résumé</span>
          </a>
          <ThemeToggle />
        </div>
      </nav>
    </header>
  );
}
