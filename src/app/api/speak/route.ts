import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachRateCookie,
  consumePaidLlmQuota,
  readJsonBodyCapped,
  requireJsonContentType,
  resolvePracticeCaller,
} from "@/lib/api-guard";
import { synthesizeFrenchSpeech } from "@/lib/speak-server";
import { sanitizeSpeakText } from "@/lib/speak-text";

const bodySchema = z.object({
  text: z.string().min(1).max(400),
});

export async function POST(req: Request) {
  const badType = requireJsonContentType(req);
  if (badType) return badType;

  try {
    const gate = await resolvePracticeCaller(req);
    if ("response" in gate) return gate.response;

    const raw = await readJsonBodyCapped(req, 2000);
    if (!raw.ok) return attachRateCookie(raw.response, gate.newRateCookie);

    const parsed = bodySchema.safeParse(raw.json);
    if (!parsed.success) {
      return attachRateCookie(
        NextResponse.json({ error: "Invalid speech request" }, { status: 400 }),
        gate.newRateCookie
      );
    }

    const text = sanitizeSpeakText(parsed.data.text);
    if (!text) {
      return attachRateCookie(
        NextResponse.json({ error: "Nothing to play" }, { status: 400 }),
        gate.newRateCookie
      );
    }

    const allowGemini =
      gate.paid && consumePaidLlmQuota(gate.owner.ownerId);
    const audio = await synthesizeFrenchSpeech(text, { allowGemini });

    if (!audio) {
      return attachRateCookie(
        NextResponse.json(
          {
            error:
              "Could not play the French pronunciation on this site. Try again.",
          },
          { status: 503 }
        ),
        gate.newRateCookie
      );
    }

    const res = new NextResponse(new Uint8Array(audio.wav), {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "private, no-store",
        "X-Plume-Speech": audio.engine,
      },
    });
    return attachRateCookie(res, gate.newRateCookie);
  } catch {
    return NextResponse.json(
      {
        error:
          "Could not play the French pronunciation on this site. Try again.",
      },
      { status: 500 }
    );
  }
}
