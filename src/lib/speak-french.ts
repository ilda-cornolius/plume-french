export const SPEAK_FAIL_MESSAGE =
  "Could not play the French pronunciation on this site. Try again.";

type PlayResult = { ok: true } | { ok: false; message: string };

let audioContext: AudioContext | undefined;
let currentSource: AudioBufferSourceNode | undefined;
let playToken = 0;

function stopBrowserSpeech() {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function stopFrenchSpeech() {
  playToken += 1;
  stopBrowserSpeech();
  currentSource?.stop();
  currentSource = undefined;
}

/** Resume during the tap, before waiting for voices or fetching the WAV. */
export function unlockFrenchAudio() {
  if (typeof window === "undefined") return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state !== "running") void audioContext.resume().catch(() => {});
  } catch {
    // Native speech may still be available.
  }
}

function frenchVoice(): SpeechSynthesisVoice | undefined {
  if (typeof window === "undefined" || !window.speechSynthesis) return undefined;
  const voices = window.speechSynthesis.getVoices();
  return voices.find(v => /^fr[-_]FR$/i.test(v.lang)) ??
    voices.find(v => /^fr(?:[-_]|$)/i.test(v.lang));
}

function waitForVoices(timeoutMs: number): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.resolve([]);
  }
  const existing = window.speechSynthesis.getVoices();
  if (existing.length) return Promise.resolve(existing);
  return new Promise((resolve) => {
    const finish = () => {
      window.speechSynthesis.removeEventListener("voiceschanged", onChange);
      resolve(window.speechSynthesis.getVoices());
    };
    const onChange = () => finish();
    window.speechSynthesis.addEventListener("voiceschanged", onChange);
    window.setTimeout(finish, timeoutMs);
  });
}

function speakInBrowser(text: string, token: number, voice: SpeechSynthesisVoice): Promise<boolean> {
  if (typeof window === "undefined" || !window.speechSynthesis) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const done = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "fr-FR";
    utterance.rate = 0.92;
    utterance.voice = voice;

    utterance.onstart = () => {
      if (token !== playToken) {
        stopBrowserSpeech();
        done(false);
      }
    };
    utterance.onend = () => done(token === playToken);
    utterance.onerror = () => done(false);

    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utterance);
    } catch {
      done(false);
      return;
    }

    window.setTimeout(() => {
      if (settled) return;
      if (token !== playToken) {
        done(false);
        return;
      }
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        return;
      }
      done(false);
    }, 700);

    window.setTimeout(() => {
      if (!settled && token === playToken && window.speechSynthesis.speaking) {
        // Long sentences can keep speaking; treat a started utterance as success
        // once it is underway. onend still fires later.
        done(true);
      }
    }, 1200);

    window.setTimeout(() => {
      if (!settled && token === playToken) stopBrowserSpeech();
      done(false);
    }, 4000);
  });
}

async function playSiteAudio(text: string, token: number): Promise<PlayResult> {
  const res = await fetch("/api/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ text }),
  });
  const type = res.headers.get("content-type") || "";
  if (!res.ok || !type.includes("audio")) {
    let message = SPEAK_FAIL_MESSAGE;
    if (type.includes("application/json")) {
      try {
        const data = (await res.json()) as { error?: string };
        if (data.error) message = data.error;
      } catch {
        // keep default
      }
    }
    return { ok: false, message };
  }

  const ctx = audioContext;
  if (!ctx || ctx.state !== "running" || token !== playToken) {
    return { ok: false, message: SPEAK_FAIL_MESSAGE };
  }
  const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
  if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  currentSource = source;
  try {
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start();
    });
  } finally {
    source.disconnect();
    if (currentSource === source) currentSource = undefined;
  }
  return token === playToken ? { ok: true } : { ok: false, message: SPEAK_FAIL_MESSAGE };
}

export async function playFrenchSpeech(raw: string): Promise<PlayResult> {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, message: "Nothing to play." };

  stopFrenchSpeech();
  const token = playToken;

  try {
    await waitForVoices(350).catch(() => []);
    if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
    const voice = frenchVoice();
    if (voice) {
      const spoke = await speakInBrowser(text, token, voice).catch(() => false);
      if (spoke && token === playToken) return { ok: true };
    }
    if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
    return await playSiteAudio(text, token);
  } catch {
    return { ok: false, message: SPEAK_FAIL_MESSAGE };
  }
}
