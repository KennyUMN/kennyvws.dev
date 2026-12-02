import Link from "next/link";
import { site } from "@/data/site";
import { ThemeToggle } from "@/components/nav/ThemeToggle";

export function PostHeader() {
  return (
    <header id="top" className="border-b border-rule">
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 w-full max-w-[1440px] items-center justify-between px-5 sm:px-8 lg:px-12"
      >
        <Link href="/" className="font-wide inline-flex min-h-11 items-center text-[17px] font-extrabold tracking-[-0.02em]">
          {site.name}
        </Link>
        <div className="flex items-center gap-6 text-[14px] font-medium">
          <Link href="/#work" className="inline-flex min-h-11 items-center text-ink-2 hover:text-ink">
            <span className="link-draw">Work</span>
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
