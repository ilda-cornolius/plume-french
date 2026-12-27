/**
 * Turn a day's grammar notes and summary into Anki cards.
 * Front is the useful French (or the grammar point). Back is the correction,
 * rule, or English cue taken from the saved chat text.
 */

import type { DayChatSlice } from "@/lib/chat-log";

export type GrammarAnkiCard = {
  front: string;
  back: string;
  tags: string[];
};

const PLACEHOLDER =
  /^(no corrections stood out|no named grammar rule|keep chatting)/i;

function clip(text: string, max: number): string {
  const one = text.trim().replace(/\s+/g, " ");
  if (one.length <= max) return one;
  return `${one.slice(0, max - 1)}…`;
}

function pushCard(
  cards: GrammarAnkiCard[],
  seen: Set<string>,
  front: string,
  back: string,
  tag: string
): void {
  const f = clip(front, 200);
  const b = clip(back, 500);
  if (!f || !b) return;
  const key = f.toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  cards.push({
    front: f,
    back: b,
    tags: ["plume", "grammar-notes", tag],
  });
}

function summaryBullets(summary: string, heading: string): string[] {
  const lines = summary.split(/\n/);
  const start = lines.findIndex(
    (line) => line.trim().toLowerCase() === heading.toLowerCase()
  );
  if (start < 0) return [];
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) {
      if (out.length) break;
      continue;
    }
    if (/^(corrections|rules|useful phrases)$/i.test(line)) break;
    const bullet = line.replace(/^[-*]\s*/, "").trim();
    if (!bullet || PLACEHOLDER.test(bullet)) continue;
    out.push(bullet);
  }
  return out;
}

function splitArrow(text: string): { original: string; suggested: string; rest: string } | null {
  const hit = text.match(/^(.{1,160}?)\s*(?:→|->)\s*(.{1,160}?)(?:\s+[—-]\s+(.+))?$/);
  if (!hit) return null;
  return {
    original: hit[1].trim(),
    suggested: hit[2].trim(),
    rest: (hit[3] || "").trim(),
  };
}

export function cardsFromDayNotes(
  chats: DayChatSlice[],
  summary: string
): GrammarAnkiCard[] {
  const cards: GrammarAnkiCard[] = [];
  const seen = new Set<string>();

  for (const chat of chats) {
    for (const msg of chat.messages) {
      if (msg.correction?.suggested) {
        pushCard(
          cards,
          seen,
          msg.correction.suggested,
          [
            msg.correction.original
              ? `Correction: ${msg.correction.original} → ${msg.correction.suggested}`
              : "",
            msg.correction.explanation,
          ]
            .filter(Boolean)
            .join("\n") || "Correction from Grammar notes",
          "correction"
        );
      }
      if (
        msg.role === "user" &&
        msg.original &&
        msg.original.trim() &&
        msg.original.trim() !== msg.content.trim()
      ) {
        pushCard(
          cards,
          seen,
          msg.content,
          `You wrote: ${msg.original}`,
          "correction"
        );
      }
    }
  }

  for (const bullet of summaryBullets(summary, "Corrections")) {
    const arrow = splitArrow(bullet);
    if (arrow?.suggested) {
      pushCard(
        cards,
        seen,
        arrow.suggested,
        [`Correction: ${arrow.original} → ${arrow.suggested}`, arrow.rest]
          .filter(Boolean)
          .join("\n"),
        "correction"
      );
    } else {
      pushCard(cards, seen, bullet, "Correction from this day's grammar notes", "correction");
    }
  }

  for (const bullet of summaryBullets(summary, "Rules")) {
    const arrow = splitArrow(bullet);
    if (arrow?.suggested) {
      pushCard(
        cards,
        seen,
        arrow.suggested,
        [`${arrow.original} → ${arrow.suggested}`, arrow.rest || bullet]
          .filter(Boolean)
          .join("\n"),
        "rule"
      );
    } else {
      const quoted = bullet.match(/«\s*([^»]{3,80})\s*»/);
      const example = bullet.split(/:\s+/).slice(1).join(": ").trim();
      pushCard(
        cards,
        seen,
        quoted?.[1] || example || clip(bullet, 80),
        bullet,
        "rule"
      );
    }
  }

  for (const bullet of summaryBullets(summary, "Useful phrases")) {
    pushCard(
      cards,
      seen,
      bullet,
      "Useful phrase from this day's chats",
      "phrase"
    );
  }

  return cards.slice(0, 40);
}
