import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { googleOwner } from "../src/lib/google-owner.ts";
import { totals } from "../src/lib/account-totals.ts";
import type { Query } from "../src/lib/db.ts";

const db = new PGlite();
const read:Query = async <T>(q:string, p?:unknown[]) => (await db.query<T>(q,p)).rows;
const tx = <T>(run:(q:Query)=>Promise<T>) => db.transaction(t=>
  run(async <R>(q:string,p?:unknown[])=>(await t.query<R>(q,p)).rows));
const resolve=(id:string,email="test@gmail.com")=>googleOwner(id,email,read,tx);
try {
  for(const file of (await readdir("migrations")).filter(f=>f.endsWith(".sql")).sort())
    await db.exec(await readFile("migrations/"+file,"utf8"));
  await db.exec(`
    insert into conversations(id,owner_id,kind) values ('c','google:desk','writing'),('j','google:phone#lang=ja','chat');
    insert into conversation_messages(id,conversation_id,role,content) values ('m','c','user','Hello'),('n','j','user','Hi');
    insert into vocabulary_lessons(id,owner_id,original,suggestion) values ('l','google:desk','A','B');
    insert into device_imports(owner_id,digest,snapshot) values ('google:desk','s','{}'),('google:desk#lang=ja','t','{}');
    insert into flash_cards(id,owner_id,front,front_key,meaning) values ('f','google:phone','X','x','Y');
  `);
  const desktop=await resolve("desk");
  const before=await totals(read,desktop);
  assert.equal(desktop,await resolve("phone","TEST@gmail.com"));
  const after=await totals(read,desktop);
  assert.notDeepEqual(before,after);
  assert.equal(after.cards,1);
  assert.equal(after.lessons,1);
  assert.equal(after.backups,1);
  assert.equal(after.conversations,1);
  assert.equal((await totals(read,desktop+"#lang=ja")).conversations,1);
  assert.equal((await totals(read,desktop+"#lang=ja")).backups,1);
  assert.equal(desktop,await resolve("oidc:123"));
  assert.equal(desktop,await resolve("oidc:123","new@example.org"));
  assert.equal(desktop,await resolve("phone"));
  assert.deepEqual(await totals(read,desktop),after);
  assert.notEqual(desktop,await resolve("other","other@gmail.com"));
  assert.notEqual(await resolve("a","a@example.org"),await resolve("b","a@example.org"));
  await assert.rejects(resolve("oidc:456"));
  await db.exec(`insert into flash_cards(id,owner_id,front,front_key,meaning) values ('g','google:third','X','x','different');
    insert into conversations(id,owner_id,kind) values ('third','google:third','writing')`);
  await assert.rejects(resolve("third"));
  assert.deepEqual(after,await totals(read,desktop));
  assert.equal((await totals(read,"google:third")).cards,1);
  assert.equal((await read("select 1 from conversations where owner_id='google:third'")).length,1);
  await db.exec("update conversation_messages set content='Changed' where id='m'");
  assert.notDeepEqual(after,await totals(read,desktop));
  console.log("PASS legacy links, stable subject, bilingual records, retry, isolation, rollback, content codes");
} finally {await db.close()}
