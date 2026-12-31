/**
 * Reproduce / verify Anki schema-18 "unicase" collation vs sql.js.
 * Run: npx tsx scripts/anki-unicase-repro.mts
 *
 * Real AnkiWeb collections use schema 18: fields/templates/tags are WITHOUT ROWID
 * and name/tag columns are COLLATE unicase. sql.js then throws "no query solution"
 * on `SELECT count(*) FROM fields`, which is what Écrire save hits.
 */
import fs from "fs";
import { spawnSync } from "child_process";
import initSqlJs from "sql.js";
import { addCardsToCollection } from "../src/lib/anki-mutate.ts";

const FIXTURE = "/tmp/anki-unicase.db";

function buildFixture() {
  const py = `
import sqlite3
from pathlib import Path
path = Path(${JSON.stringify(FIXTURE)})
if path.exists(): path.unlink()
con = sqlite3.connect(path)
con.create_collation("unicase", lambda a,b: (a.lower()>b.lower())-(a.lower()<b.lower()))
t=1700000000
mid=1700000000001
con.executescript(f"""
CREATE TABLE col (
  id integer primary key, crt integer not null, mod integer not null, scm integer not null, ver integer not null,
  dty integer not null, usn integer not null, ls integer not null, conf text not null, models text not null,
  decks text not null, dconf text not null, tags text not null
);
CREATE TABLE notes (
  id integer primary key, guid text not null, mid integer not null, mod integer not null, usn integer not null,
  tags text not null, flds text not null, sfld integer not null, csum integer not null, flags integer not null, data text not null
);
CREATE TABLE cards (
  id integer primary key, nid integer not null, did integer not null, ord integer not null, mod integer not null, usn integer not null,
  type integer not null, queue integer not null, due integer not null, ivl integer not null, factor integer not null, reps integer not null,
  lapses integer not null, left integer not null, odue integer not null, odid integer not null, flags integer not null, data text not null
);
CREATE TABLE fields (
  ntid integer not null, ord integer not null, name text not null COLLATE unicase, config blob not null,
  PRIMARY KEY (ntid, ord)
) without rowid;
CREATE UNIQUE INDEX idx_fields_name_ntid ON fields (name, ntid);
CREATE TABLE templates (
  ntid integer not null, ord integer not null, name text not null COLLATE unicase, mtime_secs integer not null, usn integer not null, config blob not null,
  PRIMARY KEY (ntid, ord)
) without rowid;
CREATE UNIQUE INDEX idx_templates_name_ntid ON templates (name, ntid);
CREATE TABLE notetypes (
  id integer not null primary key, name text not null COLLATE unicase, mtime_secs integer not null, usn integer not null, config blob not null
);
CREATE UNIQUE INDEX idx_notetypes_name ON notetypes (name);
CREATE TABLE decks (
  id integer primary key not null, name text not null COLLATE unicase, mtime_secs integer not null, usn integer not null, common blob not null, kind blob not null
);
CREATE UNIQUE INDEX idx_decks_name ON decks (name);
CREATE TABLE deck_config (
  id integer primary key not null, name text not null COLLATE unicase, mtime_secs integer not null, usn integer not null, config blob not null
);
CREATE TABLE tags (
  tag text not null primary key COLLATE unicase, usn integer not null, collapsed boolean not null, config blob null
) without rowid;
INSERT INTO col VALUES (1,{t},{t},{t},18,0,0,{t},'','','','','');
INSERT INTO notetypes VALUES ({mid}, 'Basic', {t}, -1, X'00');
INSERT INTO fields VALUES ({mid}, 0, 'Front', X'00');
INSERT INTO fields VALUES ({mid}, 1, 'Back', X'00');
INSERT INTO templates VALUES ({mid}, 0, 'Card 1', {t}, -1, X'00');
INSERT INTO decks VALUES (1, 'Default', {t}, -1, X'08011001', X'0a020801');
INSERT INTO deck_config VALUES (1, 'Default', {t}, -1, X'00');
""")
con.commit(); con.close()
print("ok", path)
`;
  const r = spawnSync("python3", ["-c", py], { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || "fixture failed");
  }
}

async function expectNoQuerySolution(bytes: Uint8Array) {
  const SQL = await initSqlJs({
    locateFile: (file) => `./node_modules/sql.js/dist/${file}`,
  });
  const db = new SQL.Database(bytes);
  try {
    db.exec("SELECT count(*) FROM fields WHERE ntid = 1700000000001");
    throw new Error("expected fields count to fail before the save fix");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!/no query solution/i.test(msg)) throw e;
    console.log("REPRO fields count ->", msg);
  } finally {
    db.close();
  }
}

function assertUploadedCollection(bytes: Uint8Array) {
  const out = "/tmp/anki-unicase-saved.db";
  fs.writeFileSync(out, Buffer.from(bytes));
  const py = `
import sqlite3
con = sqlite3.connect(${JSON.stringify("/tmp/anki-unicase-saved.db")})
con.create_collation("unicase", lambda a,b: (a.lower()>b.lower())-(a.lower()<b.lower()))
integrity = con.execute("PRAGMA integrity_check").fetchone()[0]
fields_sql = con.execute("SELECT sql FROM sqlite_master WHERE name='fields'").fetchone()[0]
deck = con.execute("SELECT id FROM decks WHERE name = ?", ("Plume · Appris",)).fetchone()
notes = con.execute("SELECT count(*) FROM notes").fetchone()[0]
if integrity != "ok":
    raise SystemExit("integrity " + integrity)
if "COLLATE unicase" not in fields_sql:
    raise SystemExit("unicase schema was not restored")
if not deck:
    raise SystemExit("Plume deck missing")
if notes < 1:
    raise SystemExit("note missing")
print("VERIFY integrity", integrity, "deck", deck[0], "notes", notes)
`;
  const r = spawnSync("python3", ["-c", py], { encoding: "utf8" });
  if (r.status !== 0) {
    throw new Error(r.stderr || r.stdout || "verify failed");
  }
  process.stdout.write(r.stdout);
}

async function main() {
  buildFixture();
  const bytes = new Uint8Array(fs.readFileSync(FIXTURE));
  await expectNoQuerySolution(bytes);
  const phrase = "Je suis allé(e) au magasin.";
  const result = await addCardsToCollection(
    bytes,
    [{ front: phrase, back: "I went to the store. / Phrase apprise dans Plume" }],
    "Plume · Appris"
  );
  if (result.added !== 1) {
    throw new Error(`expected 1 card, got ${result.added}`);
  }
  assertUploadedCollection(result.bytes);
  console.log("PASS added=", result.added, "deckId=", result.deckId, "deck=", result.deckName);

  // The renamed default keeps using a collection's existing pre-rename deck.
  const legacy = await addCardsToCollection(result.bytes, [{ front: "bonjour", back: "hello" }], "Lune · Appris");
  if (legacy.deckName !== "Plume · Appris" || legacy.deckId !== result.deckId) throw new Error("legacy deck stranded");
  assertUploadedCollection(legacy.bytes);

  const fresh = await addCardsToCollection(bytes, [{ front: "bonjour", back: "hello" }]);
  if (fresh.deckName !== "Lune · Appris") throw new Error("fresh default deck wrong");
  const stale = await addCardsToCollection(fresh.bytes, [{ front: "merci", back: "thanks" }], "Plume · Appris");
  if (stale.deckId !== fresh.deckId) throw new Error("duplicate default deck");

  const ja = await addCardsToCollection(stale.bytes, [{ front: "日本語", back: "Japanese" }], "Lune · 日本語", ["lune", "japanese"]);
  const again = await addCardsToCollection(ja.bytes, [{ front: "猫", back: "cat" }], "Lune · 日本語", ["lune", "japanese"]);
  if (ja.deckId === fresh.deckId || again.deckId !== ja.deckId) throw new Error("japanese deck wrong");
  console.log("PASS default deck mapping and Japanese deck");
}

main().catch((e) => {
  console.error("FAIL", e instanceof Error ? e.message : e);
  process.exit(1);
});
