"use client";

import { useState } from "react";
import { readTransfer } from "@/lib/device-transfer";

type Totals = { conversations: number; lessons: number; cards: number; decks: number; summaries: number; backups: number };
type Report = Omit<Totals,"backups"> & { lang: "fr" | "ja"; conflicts: number; matched: number; mirrors: number; empty: number; backedUp: boolean; messages: number };
const read = () => ({ fr: readTransfer("fr"), ja: readTransfer("ja") });
const label = (lang: string) => lang === "fr" ? "French" : "Japanese";
const describe = (r: Omit<Totals,"backups">) =>
  `${r.conversations} conversations · ${r.lessons} vocabulary lessons · ${r.cards} flash cards · ${r.decks} decks · ${r.summaries} daily summaries`;

export function Transfer({ email }: { email: string }) {
  const [preview, setPreview] = useState("");
  const [reports, setReports] = useState<Report[]>([]);
  const [counts, setCounts] = useState<Record<string, Totals & {fingerprint:string}>>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: "preview" | "import" | "count") {
    setBusy(true);
    setCounts(undefined);
    setStatus("Checking your account…");
    try {
      if (action !== "count") {
        const data = read();
        const snapshot = JSON.stringify(data);
        if (action === "import" && preview !== snapshot) throw new Error("Device data changed. Compare again.");
        const res = await fetch("/api/device-sync", {
          method:"POST", headers:{"Content-Type":"application/json"},
          body: JSON.stringify({action,email,data}),
        });
        const json = await res.json();
        if (!res.ok) throw new Error([json.error,json.field?.join(".")].filter(Boolean).join(" "));
        const rows: Report[] = json.result;
        setReports(rows);
        const conflict = rows.some(r => r.conflicts);
        const saved = rows.every(r => r.backedUp);
        setPreview(action === "preview" && !conflict && !saved ? snapshot : "");
        setStatus(conflict ? "Different versions of the same chat need review. No changes made." :
          action === "import" ? "Import verified. Both language backups match the device records." :
          saved ? "Already backed up. No repeat import needed." : "Comparison complete. No database changes yet.");
      } else {
        setStatus("Read directly from the database.");
      }
      const res = await fetch("/api/device-sync",{cache:"no-store"});
      if (!res.ok) throw new Error("Cannot read account totals. Sign in and retry.");
      setCounts(await res.json());
    } catch (e) {
      setPreview("");
      setStatus(e instanceof Error ? e.message : "Unable to check your data. Please try again.");
    } finally { setBusy(false); }
  }
  const primary="rounded-full bg-citrus px-5 py-3 font-semibold text-ink disabled:opacity-60";
  return <section className="mt-6 space-y-5">
    <p className="break-words text-paper">Signed in as {email}</p>
    <p className="text-mist">Compare the French and Japanese practice in this browser with your account. Only use this on a personal device. Comparison sends the records to Lune for review without saving them.</p>
    <div className="flex flex-wrap gap-3">
      <button disabled={busy} onClick={()=>run("preview")} className={primary}>Compare this device</button>
      <button disabled={busy} onClick={()=>run("count")} className="rounded-full border border-mist/40 px-5 py-3 text-paper">Check database</button>
    </div>
    <p role="status" className="text-citrus">{status}</p>
    {reports.map(r=><article key={r.lang} className="rounded-xl bg-ink-2 p-4">
      <h2 className="font-semibold text-paper">{label(r.lang)} · {r.backedUp ? "Backed up" : "Proposed additions"}</h2>
      <p>{describe(r)}</p>
      <p className="text-sm text-mist">{r.messages} new messages · {r.matched} existing matches · {r.mirrors} overlapping copies · {r.empty} starter records · {r.conflicts} conflicts</p>
    </article>)}
    {preview && <div className="space-y-3">
      <p className="text-mist">Import adds missing records and saves a recovery copy of this browser’s practice, including progress and starter chats. It keeps the originals and leaves existing database rows intact.</p>
      <button disabled={busy} onClick={()=>run("import")} className={primary}>Back up and import</button>
    </div>}
    {counts && <div className="space-y-3 border-t border-mist/30 pt-5">
      <h2 className="text-xl font-semibold">Account totals</h2>
      <p className="text-sm text-mist">Matching codes on two devices mean both read the same saved records, including messages and backups.</p>
      {Object.entries(counts).map(([lang,row])=><p className="text-mist" key={lang}>{label(lang)} · {describe(row)} · {row.backups} recovery {row.backups === 1 ? "snapshot" : "snapshots"}
        <span className="block text-sm text-paper">Comparison code <code>{row.fingerprint}</code></span></p>)}
    </div>}
  </section>;
}
