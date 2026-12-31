import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Query } from "./db";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const date = z.string().datetime({ offset: true });
const text = z.string().max(40000);
const message = z.object({
  role: z.enum(["user", "assistant", "system"]), content: text,
  createdAt: date.optional(), meta: z.record(z.string(), z.unknown()).nullish(),
  intent: text.nullish(), original: text.nullish(),
  correction: z.object({ original: text, suggested: text, explanation: text }).nullish(),
});
const chat = z.object({
  id, createdAt: date, updatedAt: date, title: text, messages: z.array(message).max(200),
});
const lesson = z.object({
  type: z.string().max(40), original: z.string().max(240), suggestion: z.string().max(240),
  explanation: text, words: z.array(z.object({ word: text, meaning: text, pronunciation: text })),
  sourceKind: text.nullish(), sourceId: text.nullish(), createdAt: date, updatedAt: date,
});
const card = z.object({
  front: z.string().min(1).max(400), meaning: text, pronunciation: text.nullish(),
  source: text.nullish(), updatedAt: date,
});
const deck = z.object({
  id, title: text, sourceConversationId: text.nullish(), createdAt: date, updatedAt: date,
  cards: z.array(z.object({ front: text, back: text, tags: z.array(text) })).max(40),
});
export const summarySchema = z.object({
  day: z.iso.date(), hash: z.string().max(100), summary: text,
  engine: z.enum(["gemini", "groq", "openai", "on-device"]), notice: text.nullable(),
});
const schema = z.object({
  conversations: z.array(chat.extend({ kind: z.enum(["writing", "chat", "grammar", "cahier"]) })).max(60).nullable(),
  logs: z.array(chat.extend({ source: z.enum(["parler", "grammar", "cahier"]) })).max(80).nullable(),
  notebooks: z.array(chat).max(40).nullable(),
  lessons: z.array(lesson).max(80).nullable(), cards: z.array(card).max(400).nullable(),
  decks: z.array(deck).max(40).nullable(),
  summaries: z.record(z.string(), summarySchema).nullable(),
  progress: z.object({ xp: z.number().nonnegative() }).nullable(),
}).strict();

type Chat = z.infer<typeof chat> & { kind: string };
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const body = (c: Chat) => JSON.stringify([c.kind, c.messages.map(m => [m.role, m.content])]);
const prefix = (a: Chat, b: Chat) => a.kind === b.kind && a.messages.every((m,i) =>
  b.messages[i]?.role === m.role && b.messages[i].content === m.content);

export async function importPractice(q: Query, owner: string, raw: unknown, apply: boolean) {
  const data = schema.parse(raw);
  const hash = digest(raw);
  const report = { conversations: 0, messages: 0, lessons: 0, cards: 0, decks: 0, summaries: 0,
    matched: 0, mirrors: 0, empty: 0, conflicts: 0, backedUp: false };
  const sources: Chat[] = [
    ...(data.conversations || []),
    ...(data.notebooks || []).map(c => ({...c, kind:"cahier"})),
    ...(data.logs || []).map(c => ({...c, kind:c.source === "parler" ? "chat" : c.source})),
  ];
  const unique = new Map<string,Chat>();
  for (const c of sources) {
    if (!c.messages.some(m => m.role === "user")) { report.empty++; continue; }
    const old = unique.get(c.id);
    if (!old) { unique.set(c.id,c); continue; }
    if (!prefix(old,c) && !prefix(c,old)) { report.conflicts++; continue; }
    report.mirrors++;
    const full = old.messages.length >= c.messages.length ? old : c;
    unique.set(c.id, {...full, messages:full.messages.map((m,i) => ({
      ...old.messages[i], ...c.messages[i], ...m,
      createdAt: c.messages[i]?.createdAt || old.messages[i]?.createdAt,
    }))});
  }

  const saved = await q<Chat>(`select c.id, c.kind,
    coalesce(json_agg(json_build_object('role',m.role,'content',m.content) order by m.created_at)
    filter(where m.id is not null),'[]') as messages
    from conversations c left join conversation_messages m on m.conversation_id=c.id
    where c.owner_id=$1 group by c.id`, [owner]);
  const byId = new Map(saved.map(c=>[c.id,c]));
  const grammar = new Set(saved.filter(c=>c.kind==='grammar').map(body));
  const add: Chat[] = [];
  for (const c of unique.values()) {
    const existing = byId.get(c.id);
    if (existing) {
      if (prefix(c,existing)) report.matched++;
      else report.conflicts++;
      continue;
    }
    if (c.kind === "grammar" && grammar.has(body(c))) { report.mirrors++; continue; }
    if (c.kind === "grammar") grammar.add(body(c));
    add.push(c);
    report.conversations++;
    report.messages+=c.messages.length;
  }

  const savedLessons = await q<{type:string;original:string;suggestion:string}>(`
    select lesson_type as type,original,suggestion from vocabulary_lessons where owner_id=$1`,[owner]);
  const lessonKey = (v: typeof savedLessons[number]) => JSON.stringify([v.type,v.original,v.suggestion]);
  const knownLessons = new Set(savedLessons.map(lessonKey));
  const lessons = (data.lessons || []).filter(v=>{
    if (knownLessons.has(lessonKey(v))) { report.matched++; return false; }
    knownLessons.add(lessonKey(v)); return true;
  });
  report.lessons=lessons.length;
  const knownCards = new Set((await q<{front_key:string}>(
    "select front_key from flash_cards where owner_id=$1",[owner])).map(c=>c.front_key));
  const cards = (data.cards || []).filter(c=>{
    const key=c.front.trim().toLowerCase();
    if (knownCards.has(key)) { report.matched++; return false; }
    knownCards.add(key); return true;
  });
  report.cards=cards.length;
  const deckIds = new Set((await q<{id:string}>(
    "select id from learner_decks where owner_id=$1",[owner])).map(d=>d.id));
  const decks = (data.decks || []).filter(d=>{
    if (deckIds.has(d.id)) { report.matched++; return false; }
    deckIds.add(d.id); return true;
  });
  report.decks=decks.length;
  const summaryKeys = new Set((await q<{key:string}>(
    "select day::text || ':' || content_hash as key from grammar_day_summaries where owner_id=$1",[owner])).map(s=>s.key));
  const summaries = Object.values(data.summaries || {}).filter(s=>{
    const key=s.day+":"+s.hash;
    if (summaryKeys.has(key)) { report.matched++; return false; }
    summaryKeys.add(key); return true;
  });
  report.summaries=summaries.length;
  const snapshot = JSON.stringify(raw);
  const check = async () => (await q("select 1 from device_imports where owner_id=$1 and digest=$2 and snapshot=$3::jsonb",
    [owner,hash,snapshot])).length===1;
  report.backedUp=await check();
  if (!apply || report.conflicts || report.backedUp) return report;

  await q("insert into device_imports(owner_id,digest,snapshot) values($1,$2,$3::jsonb)",[owner,hash,snapshot]);
  for (const c of add) {
    await q("insert into conversations(id,owner_id,kind,title,created_at,updated_at) values($1,$2,$3,$4,$5,$6)",
      [c.id,owner,c.kind,c.title,c.createdAt,c.updatedAt]);
    let last = 0;
    const messages=c.messages.map((m,i)=>{
      const dateMs=Date.parse(m.createdAt || c.updatedAt);
      last=Math.max(last+1,dateMs-(m.createdAt ? 0 : c.messages.length-i-1));
      return {id:randomUUID(),role:m.role,content:m.content,created:new Date(last).toISOString(),
        meta:{...m.meta,original:m.original??m.meta?.original,intent:m.intent??m.meta?.intent,
          correction:m.correction??m.meta?.correction}};
    });
    await q(`insert into conversation_messages(id,conversation_id,role,content,meta,created_at)
      select id,$1,role,content,meta,created from jsonb_to_recordset($2::jsonb)
      as x(id text,role text,content text,meta jsonb,created timestamptz)`,[c.id,JSON.stringify(messages)]);
  }
  if (lessons.length) await q(`insert into vocabulary_lessons
    (id,owner_id,lesson_type,original,suggestion,explanation,words,source_kind,source_id,created_at,updated_at)
    select id,$1,type,original,suggestion,explanation,words,"sourceKind","sourceId","createdAt","updatedAt"
    from jsonb_to_recordset($2::jsonb) as x(id text,type text,original text,suggestion text,explanation text,
    words jsonb,"sourceKind" text,"sourceId" text,"createdAt" timestamptz,"updatedAt" timestamptz)`,
    [owner,JSON.stringify(lessons.map(v=>({...v,id:randomUUID()})))]);
  if (cards.length) await q(`insert into flash_cards(id,owner_id,front,front_key,meaning,pronunciation,source,created_at,updated_at)
    select id,$1,front,key,meaning,pronunciation,source,"updatedAt","updatedAt" from jsonb_to_recordset($2::jsonb)
    as x(id text,front text,key text,meaning text,pronunciation text,source text,"updatedAt" timestamptz)`,
    [owner,JSON.stringify(cards.map(c=>({...c,id:randomUUID(),key:c.front.trim().toLowerCase()})))]);
  for (const d of decks) {
    await q("insert into learner_decks(id,owner_id,title,source_conversation_id,created_at,updated_at) values($1,$2,$3,$4,$5,$6)",
      [d.id,owner,d.title,d.sourceConversationId,d.createdAt,d.updatedAt]);
    await q(`insert into learner_deck_cards(id,deck_id,front,back,tags,position)
      select id,$1,front,back,tags,position from jsonb_to_recordset($2::jsonb)
      as x(id text,front text,back text,tags jsonb,position int)`,
      [d.id,JSON.stringify(d.cards.map((c,position)=>({...c,id:randomUUID(),position})))]);
  }
  for (const s of summaries) await q(
    "insert into grammar_day_summaries(owner_id,day,content_hash,entry) values($1,$2,$3,$4::jsonb)",
    [owner,s.day,s.hash,JSON.stringify(s)]);
  report.backedUp=await check();
  if (!report.backedUp) throw new Error("Snapshot verification failed");
  return report;
}
