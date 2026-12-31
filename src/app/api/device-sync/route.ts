import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { resolveOwnerNoMint } from "@/lib/owner";
import { rateLimitOk } from "@/lib/rate-limit";
import { readJsonBodyCapped, requireJsonContentType } from "@/lib/api-guard";
import { transaction, sql, type Query } from "@/lib/db";
import { ownerForLang } from "@/lib/language";
import { importPractice } from "@/lib/import-practice";

const requestSchema = z.object({
  email: z.string(),
  action: z.enum(["preview", "import"]),
  data: z.object({fr: z.unknown(), ja: z.unknown()}),
});

const reply = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

async function account(req: Request) {
  const session = await auth();
  const owner = await resolveOwnerNoMint(req);
  if (!session?.user?.email || !owner || owner.ownerId !== `google:${session.user.id || session.user.email}`) return null;
  return { id: owner.ownerId, email: session.user.email };
}

async function totals(query: Query, id: string) {
  const [counts] = await query(`select
    (select count(*)::int from conversations c where owner_id=$1 and exists
      (select 1 from conversation_messages m where m.conversation_id=c.id and m.role='user')) conversations,
    (select count(*)::int from vocabulary_lessons where owner_id=$1) lessons,
    (select count(*)::int from flash_cards where owner_id=$1) cards,
    (select count(*)::int from learner_decks where owner_id=$1) decks,
    (select count(*)::int from grammar_day_summaries where owner_id=$1) summaries,
    (select count(*)::int from device_imports where owner_id=$1) backups`, [id]);
  return counts;
}

export async function GET(request: Request) {
  const user = await account(request);
  if (!user) return reply({error:"Sign in with Google."},401);
  return reply({fr:await totals(sql,user.id),ja:await totals(sql,ownerForLang(user.id,"ja"))});
}

export async function POST(request: Request) {
  const bad = requireJsonContentType(request);
  if (bad) return bad;
  if (request.headers.get("sec-fetch-site") !== "same-origin") return reply({error:"Open Lune directly."},403);
  const user = await account(request);
  if (!user) return reply({error:"Sign in with Google."},401);
  if (!rateLimitOk("transfer:"+user.id, 15, 60000)) return reply({error:"Wait a minute and retry."},429);
  const body = await readJsonBodyCapped(request, 4000000);
  if (!body.ok) return body.response;
  const input = requestSchema.safeParse(body.json);
  if (!input.success || input.data.email !== user.email) return reply({error:"Account changed. Reload to check."},409);
  const {action, data} = input.data;
  try {
    const result = await transaction(async q => {
      const reports = [];
      for (const lang of ["fr", "ja"] as const) {
        const owner = ownerForLang(user.id,lang);
        const report = await importPractice(q,owner,data[lang],action === "import");
        if (action === "import") {
          const verify = await importPractice(q,owner,data[lang],false);
          if (!verify.backedUp || verify.conflicts || verify.conversations || verify.cards ||
              verify.decks || verify.lessons || verify.summaries) throw new Error("Verification failed");
        }
        reports.push({lang,...report});
      }
      return reports;
    });
    return reply({result});
  } catch (e) {
    if (e instanceof z.ZodError) return reply({error:"Unrecognized practice data. Nothing imported.",field:e.issues[0]?.path},422);
    return reply({error:"Could not verify the transfer. No partial changes were saved. Scan again."},409);
  }
}
