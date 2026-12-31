"use client";
import { useState } from "react";
import { readTransfer } from "@/lib/device-transfer";

export function Transfer({ email }: { email: string }) {
  const [report, setReport] = useState("");
  function scan() {
    try {
      const rows = ["fr", "ja"].map(code => {
        const data = readTransfer(code === "fr" ? "fr" : "ja");
        const chats = [...(data.conversations || []), ...(data.logs || []), ...(data.notebooks || [])];
        const counts = Object.entries(data).map(([key, value]) =>
          key + " " + (key === "progress" ? Number(Boolean(value)) : Object.keys(value || {}).length));
        return [code === "fr" ? "French" : "Japanese", ...counts,
          "distinct chat IDs " + new Set(chats.map(c => c.id)).size,
          "local chat IDs " + new Set(chats.filter(c => c.id.startsWith("local-")).map(c => c.id)).size,
          "chats with learner messages " + new Set(chats.filter(c => c.messages.some((m: {role: string}) => m.role === "user")).map(c => c.id)).size,
          "bytes " + new Blob([JSON.stringify(data)]).size].join("\n");
      });
      setReport(rows.join("\n\n"));
    } catch {
      setReport("Unable to read all saved data. No changes made.");
    }
  }
  return (
    <section className="mt-6 space-y-5">
      <p className="text-paper">Signed in as {email}</p>
      <p className="text-mist">Review practice stored in this browser. Scanning leaves your data on this device.</p>
      <button type="button" onClick={scan} className="rounded-full bg-citrus px-5 py-3 font-semibold text-ink">Scan this browser</button>
      <pre role="status" className="whitespace-pre-wrap text-sm text-paper">{report}</pre>
    </section>
  );
}
