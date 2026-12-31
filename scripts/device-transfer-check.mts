import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readdir, readFile } from "node:fs/promises";
import { importPractice } from "../src/lib/import-practice.ts";

const db = new PGlite();
try {
  for (const file of (await readdir("migrations")).filter(f=>f.endsWith(".sql")).sort()) {
    await db.exec(await readFile("migrations/"+file,"utf8"));
  }
  const dates = {createdAt:"2026-02-05T14:03:00.000Z",updatedAt:"2026-02-05T14:05:00.000Z"};
  const chat = {...dates,id:"local-123",title:"Test",messages:[
    {role:"user",content:"Bonjour"},{role:"assistant",content:"Salut !"}
  ]};
  const data = {
    conversations:[{...chat,kind:"chat"},{...chat,kind:"writing",id:"local-456"}],
    logs:[{...chat,source:"parler"},{...chat,id:"grammar-a",source:"grammar"}],
    notebooks:[{...chat,id:"local-789"}],
    lessons:[{...dates,original:"shop",suggestion:"magasin",type:"vocabulary",words:[],explanation:"A shop"}],
    cards:[{...dates,front:"Magasin",meaning:"shop"},{...dates,front:"magasin",meaning:"shop"}],
    decks:[{...dates,id:"local-deck",title:"Words",cards:[{front:"livre",back:"book",tags:[]}]}],
    summaries:{"2026-02-05":{day:"2026-02-05",hash:"v2:hello",engine:"on-device",notice:null,summary:"Test"}},
    progress:{xp:12},
  };
  const run=(apply:boolean,payload:unknown=data,owner="google:test")=>db.transaction(tx=>
    importPractice(async <R>(text:string,args?:unknown[])=>(await tx.query<R>(text,args)).rows,owner,payload,apply));
  const preview=await run(false);
  assert.equal(preview.mirrors,1);
  assert.equal(preview.conversations,4);
  assert.equal(preview.cards,1);
  assert.equal(preview.backedUp,false);
  assert.equal((await run(true)).backedUp,true);
  const retry=await run(true);
  assert.equal(retry.conversations+retry.cards+retry.decks+retry.lessons+retry.summaries,0);
  assert.equal(retry.backedUp,true);
  const conflict=structuredClone(data);
  conflict.conversations[0].messages=[{role:"user",content:"different"}];
  assert((await run(true,conflict)).conflicts>0);
  await assert.rejects(run(true,data,"google:another"));
  for(const [table,count] of Object.entries({conversations:4,conversation_messages:8,device_imports:1,
    flash_cards:1,vocabulary_lessons:1,learner_decks:1,learner_deck_cards:1,grammar_day_summaries:1})){
    assert.equal((await db.query<{n:number}>(`select count(*)::int n from ${table}`)).rows[0].n,count);
  }
  console.log("PASS preview, import, repeat, conflict, rollback, row counts, account isolation");
} finally { await db.close(); }
