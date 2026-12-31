import type { Query } from "./db";

export async function totals(query: Query, id: string) {
  const [counts] = await query(`with records as (
    select 'conversation' k,to_jsonb(c) v from conversations c where owner_id=$1
    union all select 'message',to_jsonb(m) from conversation_messages m
      join conversations c on c.id=m.conversation_id where c.owner_id=$1
    union all select 'lesson',to_jsonb(l) from vocabulary_lessons l where owner_id=$1
    union all select 'card',to_jsonb(f) from flash_cards f where owner_id=$1
    union all select 'deck',to_jsonb(d) from learner_decks d where owner_id=$1
    union all select 'deck card',to_jsonb(dc) from learner_deck_cards dc
      join learner_decks d on d.id=dc.deck_id where d.owner_id=$1
    union all select 'summary',to_jsonb(s) from grammar_day_summaries s where owner_id=$1
    union all select 'backup',to_jsonb(b) from device_imports b where owner_id=$1
  ), hashes as (
    select encode(sha256(convert_to(k || v::text,'UTF8')),'hex') h from records
  ) select
    (select left(encode(sha256(convert_to($1::text || coalesce(string_agg(h,'' order by h),''),'UTF8')),'hex'),16)
      from hashes) as fingerprint,
    (select count(*)::int from conversations c where owner_id=$1 and exists
      (select 1 from conversation_messages m where m.conversation_id=c.id and m.role='user')) conversations,
    (select count(*)::int from vocabulary_lessons where owner_id=$1) lessons,
    (select count(*)::int from flash_cards where owner_id=$1) cards,
    (select count(*)::int from learner_decks where owner_id=$1) decks,
    (select count(*)::int from grammar_day_summaries where owner_id=$1) summaries,
    (select count(*)::int from device_imports where owner_id=$1) backups`, [id]);
  return counts;
}
