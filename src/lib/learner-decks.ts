import { sql } from "@/lib/db";

export type LearnerCard = {
  id: string;
  front: string;
  back: string;
  tags: string[];
};

export type LearnerDeckSummary = {
  id: string;
  title: string;
  cardCount: number;
  sourceConversationId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type LearnerDeckDetail = LearnerDeckSummary & {
  cards: LearnerCard[];
};

type DeckRow = {
  id: string;
  title: string;
  source_conversation_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  card_count?: string | number;
};

type CardRow = {
  id: string;
  front: string;
  back: string;
  tags: unknown;
};

const MAX_DECKS_PER_OWNER = 40;
const MAX_CARDS_PER_DECK = 40;

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function parseTags(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.filter((t): t is string => typeof t === "string").slice(0, 12);
  }
  if (typeof raw === "string") {
    try {
      return parseTags(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  return [];
}

export async function listLearnerDecks(
  ownerId: string,
  limit = 40
): Promise<LearnerDeckSummary[]> {
  const rows = await sql<DeckRow>(
    `select d.id, d.title, d.source_conversation_id, d.created_at, d.updated_at,
       (select count(*)::int from learner_deck_cards c where c.deck_id = d.id) as card_count
     from learner_decks d
     where d.owner_id = $1
     order by d.updated_at desc
     limit $2`,
    [ownerId, limit]
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    cardCount: Number(r.card_count ?? 0),
    sourceConversationId: r.source_conversation_id,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  }));
}

export async function getLearnerDeck(
  ownerId: string,
  id: string
): Promise<LearnerDeckDetail | null> {
  const rows = await sql<DeckRow>(
    `select id, title, source_conversation_id, created_at, updated_at
     from learner_decks where id = $1 and owner_id = $2 limit 1`,
    [id, ownerId]
  );
  if (!rows[0]) return null;
  const cards = await sql<CardRow>(
    `select id, front, back, tags
     from learner_deck_cards
     where deck_id = $1
     order by position asc, created_at asc`,
    [id]
  );
  const d = rows[0];
  return {
    id: d.id,
    title: d.title,
    cardCount: cards.length,
    sourceConversationId: d.source_conversation_id,
    createdAt: iso(d.created_at),
    updatedAt: iso(d.updated_at),
    cards: cards.map((c) => ({
      id: c.id,
      front: c.front,
      back: c.back,
      tags: parseTags(c.tags),
    })),
  };
}

export async function createLearnerDeck(
  ownerId: string,
  input: {
    title: string;
    sourceConversationId?: string | null;
    cards: { front: string; back: string; tags?: string[] }[];
  }
): Promise<LearnerDeckDetail> {
  const countRows = await sql<{ n: string | number }>(
    `select count(*)::int as n from learner_decks where owner_id = $1`,
    [ownerId]
  );
  if (Number(countRows[0]?.n ?? 0) >= MAX_DECKS_PER_OWNER) {
    throw new Error(
      `Deck limit reached (${MAX_DECKS_PER_OWNER}). Delete an old deck first.`
    );
  }

  const cards = input.cards
    .map((c) => ({
      front: c.front.trim().slice(0, 500),
      back: c.back.trim().slice(0, 1000),
      tags: (c.tags || []).filter(Boolean).slice(0, 12),
    }))
    .filter((c) => c.front && c.back)
    .slice(0, MAX_CARDS_PER_DECK);

  if (!cards.length) {
    throw new Error("A deck needs at least one card.");
  }

  const id = crypto.randomUUID();
  const title = input.title.trim().slice(0, 120) || (ownerId.endsWith("#lang=ja") ? "Notebook deck" : "Cahier deck");
  await sql(
    `insert into learner_decks (id, owner_id, title, source_conversation_id)
     values ($1, $2, $3, $4)`,
    [id, ownerId, title, input.sourceConversationId || null]
  );

  for (let i = 0; i < cards.length; i += 1) {
    const card = cards[i];
    await sql(
      `insert into learner_deck_cards (id, deck_id, front, back, tags, position)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        crypto.randomUUID(),
        id,
        card.front,
        card.back,
        JSON.stringify(card.tags),
        i,
      ]
    );
  }

  const detail = await getLearnerDeck(ownerId, id);
  if (!detail) throw new Error("Deck was saved but could not be reloaded.");
  return detail;
}

export async function deleteLearnerDeck(
  ownerId: string,
  id: string
): Promise<boolean> {
  const rows = await sql<{ id: string }>(
    `delete from learner_decks where id = $1 and owner_id = $2 returning id`,
    [id, ownerId]
  );
  return rows.length > 0;
}
