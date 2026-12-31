import { auth } from "@/auth";
import { Transfer } from "./Transfer";

export const metadata = { title: "Lune · Device sync", robots: { index: false } };

export default async function SyncPage() {
  const session = await auth();
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="brand-display text-3xl font-bold text-paper">Device sync</h1>
      {session?.user?.email ? <Transfer email={session.user.email} /> :
        <p className="mt-4 text-mist">Sign in with Google to review your saved practice.</p>}
    </main>
  );
}
