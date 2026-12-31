import initSqlJs, { type Database, type SqlJsStatic } from "sql.js";
import path from "path";
import fs from "fs";
import { createHash, randomBytes } from "crypto";

export type LearnableCard = {
  front: string;
  back: string;
  tags?: string[];
};

let sqlPromise: Promise<SqlJsStatic> | null = null;

async function getSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file) => {
        const candidate = path.join(
          process.cwd(),
          "node_modules",
          "sql.js",
          "dist",
          file
        );
        if (fs.existsSync(candidate)) return candidate;
        return `https://sql.js.org/dist/${file}`;
      },
      useOldExtensionFunctions: false,
    } as Parameters<typeof initSqlJs>[0]);
  }
  return sqlPromise;
}

function fieldChecksum(sfld: string): number {
  // Anki uses first 8 hex digits of sha1 of the sort field as int
  const hex = createHash("sha1").update(sfld, "utf8").digest("hex").slice(0, 8);
  return parseInt(hex, 16);
}

function makeGuid(): string {
  // Anki-style base91-ish short guid; random base64url works for uniqueness
  return randomBytes(8).toString("base64url").slice(0, 10);
}

function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

type DeckMap = Record<string, { id: number | string; name: string; [k: string]: unknown }>;
type ModelMap = Record<
  string,
  {
    id: number | string;
    name: string;
    flds?: { name: string }[];
    tmpls?: { name: string; ord: number }[];
    [k: string]: unknown;
  }
>;

const DEFAULT_DECK = "Lune · Appris";
/** Name of the default deck before the app was renamed from Plume to Lune. */
const LEGACY_DECK = "Plume · Appris";
const FRENCH_DEFAULTS = [DEFAULT_DECK, LEGACY_DECK].map((d) => d.toLowerCase());

/** Reuse whichever default deck the collection already has, so cards stay together. */
function existingDefaultDeck(db: Database, schema18: boolean, deckName: string): string {
  if (!FRENCH_DEFAULTS.includes(deckName.toLowerCase())) return deckName;
  let names: string[];
  if (schema18) {
    names = (db.exec("SELECT name FROM decks")[0]?.values || []).map((r) => String(r[0] || ""));
  } else {
    const raw = String(db.exec("SELECT decks FROM col LIMIT 1")[0]?.values?.[0]?.[0] ?? "{}");
    names = Object.values(JSON.parse(raw.trim() || "{}") as DeckMap).map((d) => String(d.name || ""));
  }
  const find = (n: string) => names.find((x) => x.toLowerCase() === n.toLowerCase());
  if (find(deckName)) return deckName;
  return find(LEGACY_DECK) || find(DEFAULT_DECK) || deckName;
}

/** Empty-ish protobuf blobs copied from Anki schema-18 Default deck. */
const SCHEMA18_DECK_COMMON = new Uint8Array(Buffer.from("08011001", "hex"));
const SCHEMA18_DECK_KIND = new Uint8Array(Buffer.from("0a020801", "hex"));

function tableExists(db: Database, name: string): boolean {
  const rows = db.exec(
    `SELECT 1 FROM sqlite_master WHERE type='table' AND name='${name.replace(/'/g, "''")}' LIMIT 1`
  );
  return Boolean(rows[0]?.values?.length);
}

type SchemaSql = { name: string; sql: string };

/**
 * sql.js cannot register Anki's `unicase` collation. Schema 18 stores
 * `fields`, `templates`, and `tags` as WITHOUT ROWID tables whose name/tag
 * columns use that collation, so even `SELECT count(*) FROM fields` throws
 * "no query solution". Dropping indexes is not enough: the collation lives
 * on the table itself. Strip it on the in-memory copy, mutate, then restore
 * the original CREATE statements before upload so Anki still sees unicase.
 */
function readUnicaseSchema(db: Database): SchemaSql[] {
  const rows = db.exec(
    `SELECT name, sql FROM sqlite_master
     WHERE sql IS NOT NULL AND lower(sql) LIKE '%collate unicase%'`
  );
  if (!rows[0]?.values?.length) return [];
  return rows[0].values.map((row) => ({
    name: String(row[0] || ""),
    sql: String(row[1] || ""),
  }));
}

function writeSchemaSql(db: Database, rows: SchemaSql[]): void {
  db.run("PRAGMA writable_schema=ON");
  for (const row of rows) {
    if (!row.name || !row.sql) continue;
    db.run("UPDATE sqlite_master SET sql = ? WHERE name = ?", [row.sql, row.name]);
  }
  try {
    db.run("PRAGMA writable_schema=RESET");
  } catch {
    db.run("PRAGMA writable_schema=OFF");
  }
}

function stripUnicaseCollations(db: Database): SchemaSql[] {
  const original = readUnicaseSchema(db);
  if (!original.length) return [];
  writeSchemaSql(
    db,
    original.map((row) => ({
      name: row.name,
      sql: row.sql.replace(/\s+COLLATE\s+unicase\b/gi, ""),
    }))
  );
  return original;
}

function restoreUnicaseCollations(db: Database, original: SchemaSql[]): void {
  if (!original.length) return;
  writeSchemaSql(db, original);
}

function collectionVersion(db: Database): number {
  const rows = db.exec("SELECT ver FROM col LIMIT 1");
  return Number(rows[0]?.values?.[0]?.[0] ?? 11);
}

function resolveModelSchema11(db: Database): { mid: number; fieldCount: number } {
  const col = db.exec("SELECT models FROM col LIMIT 1");
  const modelsJson = String(col[0]?.values?.[0]?.[0] ?? "{}");
  const models = (modelsJson.trim() ? JSON.parse(modelsJson) : {}) as ModelMap;
  let model = Object.values(models).find(
    (m) =>
      /basic/i.test(String(m.name || "")) &&
      Array.isArray(m.flds) &&
      (m.flds?.length || 0) >= 2
  );
  if (!model) {
    model = Object.values(models).find(
      (m) => Array.isArray(m.flds) && (m.flds?.length || 0) >= 2
    );
  }
  if (!model) {
    throw new Error("No suitable note type (need a model with ≥2 fields)");
  }
  return { mid: Number(model.id), fieldCount: model.flds?.length || 2 };
}

function resolveModelSchema18(db: Database): { mid: number; fieldCount: number } {
  if (!tableExists(db, "notetypes")) {
    throw new Error("Schema 18 collection missing notetypes table");
  }
  const nts = db.exec("SELECT id, name FROM notetypes");
  if (!nts[0]?.values?.length) {
    throw new Error("No note types in collection");
  }
  let mid: number | null = null;
  for (const row of nts[0].values) {
    const name = String(row[1] || "");
    if (/basic/i.test(name) && !/reverse|optional|type/i.test(name)) {
      mid = Number(row[0]);
      break;
    }
  }
  if (mid == null) {
    // any notetype with ≥2 fields
    for (const row of nts[0].values) {
      const id = Number(row[0]);
      const flds = db.exec(`SELECT count(*) FROM fields WHERE ntid = ${id}`);
      const n = Number(flds[0]?.values?.[0]?.[0] ?? 0);
      if (n >= 2) {
        mid = id;
        break;
      }
    }
  }
  if (mid == null) {
    throw new Error("No suitable note type (need a model with ≥2 fields)");
  }
  const flds = db.exec(`SELECT count(*) FROM fields WHERE ntid = ${mid}`);
  const fieldCount = Math.max(2, Number(flds[0]?.values?.[0]?.[0] ?? 2));
  return { mid, fieldCount };
}

function resolveOrCreateDeckSchema11(
  db: Database,
  deckName: string
): number {
  const col = db.exec("SELECT decks FROM col LIMIT 1");
  const decksJson = String(col[0]?.values?.[0]?.[0] ?? "{}");
  const decks = (decksJson.trim() ? JSON.parse(decksJson) : {}) as DeckMap;
  const deckEntry = Object.values(decks).find(
    (d) => String(d.name).toLowerCase() === deckName.toLowerCase()
  );
  let deckId: number;
  if (!deckEntry) {
    deckId = Date.now();
    decks[String(deckId)] = {
      id: deckId,
      name: deckName,
      desc: "Cards learned in Lune writing practice",
      conf: 1,
      dyn: 0,
      collapsed: false,
      browserCollapsed: false,
      newToday: [0, 0],
      revToday: [0, 0],
      lrnToday: [0, 0],
      timeToday: [0, 0],
      extendNew: 10,
      extendRev: 50,
      usn: -1,
      mod: nowSec(),
    };
  } else {
    deckId = Number(deckEntry.id);
  }
  const t = nowSec();
  db.run(`UPDATE col SET decks = ?, mod = ?, usn = -1`, [
    JSON.stringify(decks),
    t,
  ]);
  return deckId;
}

function resolveOrCreateDeckSchema18(db: Database, deckName: string): number {
  // Scan names in JS so a leftover unicase declaration cannot break the lookup.
  const all = db.exec(`SELECT id, name FROM decks`);
  const target = deckName.toLowerCase();
  const match = all[0]?.values?.find(
    (row) => String(row[1] || "").toLowerCase() === target
  );
  if (match?.[0] != null) {
    return Number(match[0]);
  }

  const deckId = Date.now();
  const t = nowSec();
  db.run(
    `INSERT INTO decks (id, name, mtime_secs, usn, common, kind) VALUES (?, ?, ?, -1, ?, ?)`,
    [
      deckId,
      deckName,
      t,
      SCHEMA18_DECK_COMMON,
      SCHEMA18_DECK_KIND,
    ]
  );
  return deckId;
}

/**
 * Insert Basic-style notes/cards into an Anki collection database.
 * Supports schema 11 (JSON in col) and schema 18+ (decks/notetypes tables).
 */
export async function addCardsToCollection(
  dbBytes: Uint8Array,
  cards: LearnableCard[],
  deckName = DEFAULT_DECK,
  baseTags: string[] = ["lune", "appris"]
): Promise<{ bytes: Uint8Array; added: number; deckName: string; deckId: number }> {
  if (!cards.length) {
    return {
      bytes: dbBytes,
      added: 0,
      deckName,
      deckId: 1,
    };
  }

  const SQL = await getSql();
  const db: Database = new SQL.Database(dbBytes);
  let unicaseSchema: SchemaSql[] = [];

  try {
    const col = db.exec("SELECT id FROM col LIMIT 1");
    if (!col[0]?.values?.[0]) {
      throw new Error("Invalid Anki collection: missing col row");
    }

    const ver = collectionVersion(db);
    const schema18 = ver >= 18 || tableExists(db, "decks");

    // Make WITHOUT ROWID unicase tables readable before any field/deck lookup.
    if (schema18) unicaseSchema = stripUnicaseCollations(db);

    const { mid, fieldCount } = schema18
      ? resolveModelSchema18(db)
      : resolveModelSchema11(db);

    deckName = existingDefaultDeck(db, schema18, deckName);
    const deckId = schema18
      ? resolveOrCreateDeckSchema18(db, deckName)
      : resolveOrCreateDeckSchema11(db, deckName);

    const t = nowSec();
    let added = 0;

    for (const card of cards) {
      const front = card.front.trim();
      const back = card.back.trim();
      if (!front || !back) continue;

      const fields = new Array(fieldCount).fill("");
      fields[0] = front;
      fields[1] = back;
      const flds = fields.join("\x1f");
      const sfld = front;
      const nid = Date.now() + added;
      const tags = [...baseTags, ...(card.tags || [])]
        .map((x) => x.replace(/\s+/g, "_"))
        .filter((x, i, all) => all.indexOf(x) === i)
        .join(" ");

      db.run(
        `INSERT INTO notes (id, guid, mid, mod, usn, tags, flds, sfld, csum, flags, data)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '')`,
        [
          nid,
          makeGuid(),
          mid,
          t,
          -1,
          ` ${tags} `,
          flds,
          sfld,
          fieldChecksum(sfld),
        ]
      );

      const cid = nid + 1;
      db.run(
        `INSERT INTO cards (id, nid, did, ord, mod, usn, type, queue, due, ivl, factor, reps, lapses, left, odue, odid, flags, data)
         VALUES (?, ?, ?, 0, ?, -1, 0, 0, ?, 0, 0, 0, 0, 0, 0, 0, 0, '')`,
        [cid, nid, deckId, t, nid]
      );
      added += 1;
    }

    db.run(`UPDATE col SET mod = ?, scm = ?, usn = -1, ls = ?`, [t, t, t]);

    restoreUnicaseCollations(db, unicaseSchema);
    unicaseSchema = [];

    const exported = db.export();
    return {
      bytes: exported,
      added,
      deckName,
      deckId,
    };
  } finally {
    if (unicaseSchema.length) {
      try {
        restoreUnicaseCollations(db, unicaseSchema);
      } catch {
        // close anyway
      }
    }
    db.close();
  }
}

/** Build cards from a rewrite result (French sentence + vocab issues). */
export function cardsFromRewrite(input: {
  corrected: string;
  intent?: string;
  issues?: { type: string; original: string; suggestion: string; explanation: string }[];
}): LearnableCard[] {
  const cards: LearnableCard[] = [];
  const seen = new Set<string>();

  const push = (front: string, back: string, tags: string[] = []) => {
    const key = front.toLowerCase();
    if (!front.trim() || !back.trim() || seen.has(key)) return;
    seen.add(key);
    cards.push({ front: front.trim(), back: back.trim(), tags });
  };

  if (input.corrected) {
    push(
      input.corrected,
      input.intent || "Phrase apprise dans Lune",
      ["phrase"]
    );
  }

  for (const issue of input.issues || []) {
    if (
      issue.type === "vocabulary" ||
      issue.type === "gender" ||
      issue.type === "spelling"
    ) {
      const front = issue.suggestion || issue.original;
      const back = [
        issue.explanation,
        issue.original && issue.suggestion && issue.original !== issue.suggestion
          ? `(${issue.original} → ${issue.suggestion})`
          : "",
      ]
        .filter(Boolean)
        .join(" ");
      push(front, back, [issue.type]);
    }
  }

  return cards;
}
