import { createHash } from "node:crypto";
import type { Query } from "./db";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
type Account = {owner_id:string; subject_key:string|null; gmail_key:string|null};
type Run = <T>(fn:(q:Query)=>Promise<T>)=>Promise<T>;

// Keep the database owner independent of both the login session and the address.
// Only use the Gmail bridge for Google-hosted addresses in signed Google sessions.
export async function googleOwner(id:string, email:string|null|undefined, read:Query, transaction:Run) {
  const subject = id.startsWith("oidc:") ? hash(id) : null;
  const address = email?.trim().toLowerCase();
  const gmail = address && /^[^@\s]+@gmail\.com$/.test(address) ? hash(address) : null;
  const legacy = subject ? null : "google:" + id;
  if (!subject && !gmail) return "google:" + id;

  const lookup = async (q:Query) => {
    const rows = await q<Account & {linked:string|null}>(`
      select a.*, s.legacy_owner as linked from google_accounts a
      left join google_session_links s on s.owner_id=a.owner_id and s.legacy_owner=$3
      where a.subject_key=$1 or a.gmail_key=$2`, [subject,gmail,legacy]);
    const row = rows[0];
    if (rows.length>1 || (row?.subject_key && subject && row.subject_key!==subject))
      throw new Error("Google account association requires review");
    return row;
  };
  const existing = await lookup(read);
  if (existing && (subject ? existing.subject_key===subject : existing.linked)) return existing.owner_id;

  const link = async (q:Query) => {
    const account = await lookup(q);
    const owner = account?.owner_id ?? legacy ?? "google:sub:" + subject;
    if (!account) {
      await q("insert into google_accounts(owner_id,gmail_key,subject_key) values($1,$2,$3)",
        [owner,gmail,subject]);
    } else if (subject && !account.subject_key) {
      await q("update google_accounts set subject_key=$1 where owner_id=$2 and subject_key is null",
        [subject,owner]);
    }
    if (legacy && !account?.linked) {
      await q("insert into google_session_links(legacy_owner,owner_id) values($1,$2)",[legacy,owner]);
      if (owner!==legacy) {
        for (const suffix of ["","#lang=ja"]) {
          // Retain IDs and child rows. A conflicting unique key aborts the entire
          // transaction, including the link, instead of overwriting either copy.
          for (const table of ["conversations","learner_decks","vocabulary_lessons",
            "flash_cards","grammar_day_summaries","device_imports"]) {
            await q(`update ${table} set owner_id=$1 where owner_id=$2`,[owner+suffix,legacy+suffix]);
          }
        }
      }
    }
    return owner;
  };
  for (let attempt=0;;attempt++) {
    try { return await transaction(link); }
    catch (error) {
      const code = (error as {code?:string}).code;
      if (attempt>=2 || (code!=="40001" && code!=="23505")) throw error;
    }
  }
}
