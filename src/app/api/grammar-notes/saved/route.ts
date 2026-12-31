import { NextResponse } from "next/server";
import { resolveOwnerNoMint } from "@/lib/owner";
import { sql } from "@/lib/db";
import { summarySchema } from "@/lib/import-practice";
import { rateLimitOk } from "@/lib/rate-limit";
import { readJsonBodyCapped, requireJsonContentType } from "@/lib/api-guard";

export async function GET(request: Request) {
  const owner = await resolveOwnerNoMint(request);
  const signedIn = !!owner?.ownerId.startsWith("google:");
  const rows = signedIn && owner ? await sql(
    "select entry from grammar_day_summaries where owner_id=$1", [owner.ownerId]
  ) : [];
  return NextResponse.json({ signedIn, rows }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const bad = requireJsonContentType(request);
  if (bad) return bad;
  const owner = await resolveOwnerNoMint(request);
  if (!owner?.ownerId.startsWith("google:") || request.headers.get("sec-fetch-site") !== "same-origin")
    return new Response(null, {status:403});
  if (!rateLimitOk("notes:"+owner.ownerId, 60, 60000)) return new Response(null, {status:429});
  const body = await readJsonBodyCapped(request, 160000);
  if (!body.ok) return body.response;
  const parsed = summarySchema.safeParse(body.json);
  if (!parsed.success) return new Response(null, {status:400});
  const entry = parsed.data;
  await sql("insert into grammar_day_summaries(owner_id,day,content_hash,entry) values($1,$2,$3,$4::jsonb) on conflict do nothing",
    [owner.ownerId,entry.day,entry.hash,JSON.stringify(entry)]);
  return new Response(null, {status:204});
}
