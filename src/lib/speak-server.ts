import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type SynthResult = { wav: Buffer; engine: "gemini" | "espeak" };

function geminiKey(): string | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  return key ? key : null;
}

function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function asWav(bytes: Buffer, mimeType?: string): Buffer | null {
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("ascii") === "RIFF") {
    return bytes;
  }
  const mime = (mimeType || "").toLowerCase();
  if (mime.includes("wav")) return bytes;
  if (mime.includes("l16") || mime.includes("pcm") || !mime) {
    return pcmToWav(bytes);
  }
  return null;
}

function decodeInlineAudio(data: unknown): { bytes: Buffer; mimeType?: string } | null {
  if (!data || typeof data !== "object") return null;
  const rec = data as Record<string, unknown>;
  const inline =
    (rec.inlineData as Record<string, unknown> | undefined) ||
    (rec.inline_data as Record<string, unknown> | undefined);
  const b64 =
    (typeof inline?.data === "string" && inline.data) ||
    (typeof rec.data === "string" && rec.data) ||
    "";
  if (!b64) return null;
  const mimeType =
    (typeof inline?.mimeType === "string" && inline.mimeType) ||
    (typeof inline?.mime_type === "string" && inline.mime_type) ||
    (typeof rec.mimeType === "string" && rec.mimeType) ||
    undefined;
  return { bytes: Buffer.from(b64, "base64"), mimeType };
}

function wavFromGeminiPayload(payload: unknown): Buffer | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;

  const candidates = Array.isArray(root.candidates) ? root.candidates : [];
  for (const candidate of candidates) {
    const parts =
      candidate &&
      typeof candidate === "object" &&
      (candidate as { content?: { parts?: unknown[] } }).content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      const decoded = decodeInlineAudio(part);
      if (!decoded) continue;
      const wav = asWav(decoded.bytes, decoded.mimeType);
      if (wav) return wav;
    }
  }

  const steps = Array.isArray(root.steps) ? root.steps : [];
  for (const step of steps) {
    const content =
      step && typeof step === "object"
        ? (step as { content?: unknown[] }).content
        : null;
    if (!Array.isArray(content)) continue;
    for (const item of content) {
      const decoded = decodeInlineAudio(item);
      if (!decoded) continue;
      const wav = asWav(decoded.bytes, decoded.mimeType);
      if (wav) return wav;
    }
  }

  const outputAudio = root.output_audio || root.outputAudio;
  const decoded = decodeInlineAudio(outputAudio);
  if (decoded) return asWav(decoded.bytes, decoded.mimeType);
  return null;
}

async function synthesizeGemini(text: string): Promise<Buffer | null> {
  const apiKey = geminiKey();
  if (!apiKey) return null;
  const models = [
    process.env.GEMINI_TTS_MODEL,
    "gemini-3.8-flash-lite-tts",
    "gemini-2.5-flash-preview-tts",
    "gemini-2.5-flash-tts",
  ].filter((m): m is string => Boolean(m && m.trim()));

  const bodies = [
    {
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          languageCode: "fr-FR",
          voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } },
        },
      },
    },
    {
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } },
        },
      },
    },
  ];

  for (const model of models) {
    for (const body of bodies) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (!res.ok) continue;
        const payload = (await res.json()) as unknown;
        const wav = wavFromGeminiPayload(payload);
        if (wav && wav.length > 44) return wav;
      } catch {
        // try the next model or request shape — never log secrets
      }
    }
  }
  return null;
}

function runEspeak(bin: string, text: string, outFile: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      ["-v", "fr", "-s", "140", "-w", outFile, "--", text],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Speech engine timed out"));
    }, 8000);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error("Speech engine failed"));
    });
  });
}

async function synthesizeEspeak(text: string): Promise<Buffer | null> {
  const bins = ["espeak-ng", "espeak"];
  const dir = await mkdtemp(join(tmpdir(), "plume-speak-"));
  const outFile = join(dir, "speech.wav");
  try {
    for (const bin of bins) {
      try {
        await runEspeak(bin, text, outFile);
        const wav = await readFile(outFile);
        if (wav.length > 44) return wav;
      } catch {
        // try the next local engine
      }
    }
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function synthesizeFrenchSpeech(
  text: string,
  opts: { allowGemini: boolean }
): Promise<SynthResult | null> {
  if (opts.allowGemini && geminiKey()) {
    const wav = await synthesizeGemini(text);
    if (wav) return { wav, engine: "gemini" };
  }
  const local = await synthesizeEspeak(text);
  if (local) return { wav: local, engine: "espeak" };
  return null;
}
