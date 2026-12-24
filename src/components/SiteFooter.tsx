import Link from "next/link";

export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-5xl px-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] py-4 text-sm text-mist">
        <p>Plume — French writing and chat practice</p>
        <Link
          href="/privacy"
          className="min-h-9 rounded-full px-3 py-1.5 text-mist underline-offset-4 hover:text-paper hover:underline"
        >
          Privacy
        </Link>
      </div>
    </footer>
  );
}
