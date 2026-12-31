import { sql } from "@/lib/db";

export type FlashCardRecord = {
  id: string;
  front: string;
  meaning: string;
  pronunciation: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
};

export type FlashCardInput = {
  front: string;
  meaning: string;
  pronunciation?: string | null;
  source?: string | null;
};

type CardRow = {
  id: string;
  front: string;
  meaning: string;
  pronunciation: string | null;
  source: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

const MAX_CARDS_PER_OWNER = 400;
const FRONT_MAX = 400;
const MEANING_MAX = 800;
const PRON_MAX = 64;
const SOURCE_MAX = 32;

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

export function normalizeFlashCardInput(
  input: FlashCardInput
): FlashCardInput | null {
  const front = clip(String(input.front || ""), FRONT_MAX);
  const meaning = clip(String(input.meaning || ""), MEANING_MAX);
  if (!front || !meaning) return null;
  const pronunciation = clip(String(input.pronunciation || ""), PRON_MAX);
  const source = clip(String(input.source || ""), SOURCE_MAX);
  return {
    front,
    meaning,
    pronunciation: pronunciation || null,
    source: source || null,
  };
}

function frontKey(front: string): string {
  return front.trim().toLowerCase();
}

function toRecord(row: CardRow): FlashCardRecord {
  return {
    id: row.id,
    front: row.front,
    meaning: row.meaning,
    pronunciation: row.pronunciation,
    source: row.source,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function listFlashCards(
  ownerId: string
): Promise<FlashCardRecord[]> {
  const rows = await sql<CardRow>(
    `select id, front, meaning, pronunciation, source, created_at, updated_at
     from flash_cards
     where owner_id = $1
     order by updated_at desc
     limit $2`,
    [ownerId, MAX_CARDS_PER_OWNER]
  );
  return rows.map(toRecord);
}

export async function upsertFlashCards(
  ownerId: string,
  inputs: FlashCardInput[]
): Promise<{ cards: FlashCardRecord[]; saved: number }> {
  const normalized: FlashCardInput[] = [];
  const seen = new Set<string>();
  for (const raw of inputs) {
    const card = normalizeFlashCardInput(raw);
    if (!card) continue;
    const key = frontKey(card.front);
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(card);
  }

  const countRows = await sql<{ n: string | number }>(
    `select count(*)::int as n from flash_cards where owner_id = $1`,
    [ownerId]
  );
  let count = Number(countRows[0]?.n ?? 0);

  for (const card of normalized) {
    const key = frontKey(card.front);
    const existing = await sql<{ id: string }>(
      `select id from flash_cards where owner_id = $1 and front_key = $2 limit 1`,
      [ownerId, key]
    );
    if (existing[0]) {
      await sql(
        `update flash_cards
         set front = $1, meaning = $2, pronunciation = $3, source = coalesce($4, source),
             updated_at = now()
         where id = $5 and owner_id = $6`,
        [
          card.front,
          card.meaning,
          card.pronunciation,
          card.source,
          existing[0].id,
          ownerId,
        ]
      );
      continue;
    }
    if (count >= MAX_CARDS_PER_OWNER) {
      throw new Error(
        `Flash card limit reached (${MAX_CARDS_PER_OWNER}). Remove unused cards first.`
      );
    }
    await sql(
      `insert into flash_cards
         (id, owner_id, front, front_key, meaning, pronunciation, source)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        ownerId,
        card.front,
        key,
        card.meaning,
        card.pronunciation,
        card.source,
      ]
    );
    count += 1;
  }

  return {
    cards: await listFlashCards(ownerId),
    saved: normalized.length,
  };
}
