// Run against a running app with: node scripts/speech-check.mjs https://www.lune.global
import assert from "node:assert/strict";

const endpoint = new URL("/api/speak", process.argv[2] || "http://localhost:3000");
const speak = (text) => fetch(endpoint, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text }),
  signal: AbortSignal.timeout(20000),
});

assert.equal((await speak("   ")).status, 400);
const samples = [];
for (const text of ["magasin", "À quelle heure ouvre le magasin ?"]) {
  const response = await speak(text);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") || "", /^audio\/wav/);
  const wav = Buffer.from(await response.arrayBuffer());
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  const start = wav.indexOf("data", 12);
  assert(start >= 12);
  const size = wav.readUInt32LE(start + 4);
  const pcm = wav.subarray(start + 8, start + 8 + size);
  assert.equal(pcm.length, size);
  assert(pcm.length > 1000 && pcm.some(byte => byte !== 0), "Expected non-silent audio");
  samples.push(pcm);
}
assert(!samples[0].equals(samples[1]), "Expected different speech for each input");
console.log("PASS: server pronunciation returned distinct non-silent WAVs for word and sentence");
