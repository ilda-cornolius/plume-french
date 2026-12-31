import { sql } from "@/lib/db";

export type LessonWord = {
  word: string;
  meaning: string;
  pronunciation: string;
};

export type VocabularyLesson = {
  id: string;
  type: string;
  original: string;
  suggestion: string;
  explanation: string;
  words: LessonWord[];
  sourceKind: string | null;
  sourceId: string | null;
  createdAt: string;
  updatedAt: string;
};

type LessonRow = {
  id: string;
  lesson_type: string;
  original: string;
  suggestion: string;
  explanation: string;
  words: unknown;
  source_kind: string | null;
  source_id: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

const MAX_LESSONS_PER_OWNER = 80;

function iso(v: Date | string): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function normalizeWords(words: unknown): LessonWord[] {
  if (typeof words === "string") {
    try {
      return normalizeWords(JSON.parse(words));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(words)) return [];
  return words
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const row = item as Record<string, unknown>;
      const word = String(row.word || "").trim();
      if (!word) return null;
      return {
        word,
        meaning: String(row.meaning || "").trim(),
        pronunciation: String(row.pronunciation || "").trim(),
      };
    })
    .filter((item): item is LessonWord => Boolean(item))
    .slice(0, 24);
}

function fromRow(row: LessonRow): VocabularyLesson {
  return {
    id: row.id,
    type: row.lesson_type,
    original: row.original,
    suggestion: row.suggestion,
    explanation: row.explanation,
    words: normalizeWords(row.words),
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

export async function listLessons(
  ownerId: string,
  limit = MAX_LESSONS_PER_OWNER
): Promise<VocabularyLesson[]> {
  const rows = await sql<LessonRow>(
    `select id, lesson_type, original, suggestion, explanation, words,
            source_kind, source_id, created_at, updated_at
       from vocabulary_lessons
      where owner_id = $1
      order by updated_at desc
      limit $2`,
    [ownerId, limit]
  );
  return rows.map(fromRow);
}

export async function upsertLessons(
  ownerId: string,
  lessons: {
    type: string;
    original: string;
    suggestion: string;
    explanation?: string;
    words?: LessonWord[];
    sourceKind?: string | null;
    sourceId?: string | null;
  }[]
): Promise<VocabularyLesson[]> {
  for (const lesson of lessons.slice(0, 24)) {
    const type = lesson.type.trim().slice(0, 40) || "vocabulary";
    const original = lesson.original.trim().slice(0, 240);
    const suggestion = lesson.suggestion.trim().slice(0, 240);
    if (!original && !suggestion) continue;
    const words = normalizeWords(lesson.words ?? []);
    const existing = await sql<{ id: string }>(
      `select id from vocabulary_lessons
        where owner_id = $1 and lesson_type = $2 and original = $3 and suggestion = $4
        limit 1`,
      [ownerId, type, original, suggestion]
    );
    await sql(
      `insert into vocabulary_lessons
         (id, owner_id, lesson_type, original, suggestion, explanation, words, source_kind, source_id)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       on conflict (owner_id, lesson_type, original, suggestion)
       do update set
         explanation = excluded.explanation,
         words = excluded.words,
         source_kind = excluded.source_kind,
         source_id = excluded.source_id,
         updated_at = now()`,
      [
        existing[0]?.id || crypto.randomUUID(),
        ownerId,
        type,
        original,
        suggestion,
        (lesson.explanation || "").slice(0, 800),
        JSON.stringify(words),
        lesson.sourceKind || null,
        lesson.sourceId || null,
      ]
    );
  }

  const extra = await sql<{ id: string }>(
    `select id from vocabulary_lessons
      where owner_id = $1
      order by updated_at desc
      offset $2`,
    [ownerId, MAX_LESSONS_PER_OWNER]
  );
  for (const row of extra) {
    await sql(`delete from vocabulary_lessons where id = $1 and owner_id = $2`, [
      row.id,
      ownerId,
    ]);
  }

  return listLessons(ownerId);
}
