"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LevelBadge } from "@/components/LevelBadge";
import { AuthButton } from "@/components/AuthButton";
import { LanguageToggle, useLanguage } from "@/components/LanguageProvider";
import { langMeta } from "@/lib/language";

const links = [
  { href: "/", key: "write", hint: "Write" },
  { href: "/chat", key: "talk", hint: "Talk" },
  { href: "/cahier", key: "notebook", hint: "Notebook" },
  { href: "/notes", key: "notes", hint: "Grammar notes" },
  { href: "/decks", key: "anki", hint: "Anki" },
  { href: "/review", key: "review", hint: "Review" },
] as const;

export function SiteNav() {
  const pathname = usePathname();
  const lang = useLanguage();
  const meta = langMeta(lang);
  const showNotes = lang === "fr";

  return (
    <header className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-2 gap-y-2 px-3 py-2.5 sm:gap-2 sm:px-6 sm:py-3 lg:px-8">
      <div className="flex w-full min-w-0 items-center gap-2 sm:gap-3">
        <Link href="/" className="group flex items-baseline gap-2">
          <span className="brand-display text-[1.35rem] font-extrabold tracking-tight text-paper sm:text-3xl lg:text-4xl">
            Lune
          </span>
          <span
            lang={meta.bcp47}
            className="hidden text-sm font-medium uppercase tracking-[0.2em] text-mist/70 sm:inline"
          >
            {meta.nativeName}
          </span>
        </Link>
        <LevelBadge key={lang} />
        <div className="ml-auto">
          <LanguageToggle />
        </div>
      </div>
      <div className="flex w-full min-w-0 items-center justify-between gap-1.5 sm:gap-3">
        <nav
          className={`min-w-0 items-center gap-0.5 border border-[var(--line)] bg-ink-2/50 p-0.5 backdrop-blur-md sm:flex sm:flex-nowrap sm:gap-1 sm:overflow-x-auto sm:rounded-full sm:p-1 ${
            showNotes
              ? "grid grid-cols-[auto_auto_auto] rounded-2xl md:max-lg:gap-0 md:max-lg:p-0.5"
              : "flex flex-wrap rounded-full"
          }`}
        >
          {links.filter((l) => showNotes || l.key !== "notes").map((l) => {
            const active = pathname === l.href;
            const showHint = l.key !== "anki" && l.key !== "notes";
            return (
              <Link
                key={l.href}
                href={l.href}
                title={lang === "ja" || showHint ? l.hint : undefined}
                className={`flex min-h-9 shrink-0 items-center rounded-full px-2 py-1.5 text-[11px] font-medium transition sm:min-h-10 sm:px-3 sm:py-2 sm:text-sm lg:text-base ${
                  showNotes ? "justify-center md:max-lg:px-1 xl:px-4" : "lg:px-4"
                } ${
                  active
                    ? "bg-citrus text-ink"
                    : "text-mist hover:text-paper"
                }`}
              >
                {l.key === "notes" ? (
                  <span lang="en">{l.hint}</span>
                ) : (
                  <span lang={meta.bcp47}>{meta.nav[l.key]}</span>
                )}
                {showHint && (
                  <span className="ml-1.5 hidden text-xs opacity-70 md:inline">{l.hint}</span>
                )}
              </Link>
            );
          })}
        </nav>
        <AuthButton />
      </div>
    </header>
  );
}
