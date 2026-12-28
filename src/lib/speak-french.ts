export const SPEAK_FAIL_MESSAGE =
  "Could not play the French pronunciation on this site. Try again.";

type PlayResult = { ok: true } | { ok: false; message: string };

let currentAudio: HTMLAudioElement | null = null;
let currentUrl: string | null = null;
let playToken = 0;

function stopBrowserSpeech() {
  if (typeof window === "undefined" || !window.speechSynthesis) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

function stopSiteAudio() {
  if (currentAudio) {
    try {
      currentAudio.pause();
      currentAudio.removeAttribute("src");
      currentAudio.load();
    } catch {
      // ignore
    }
    currentAudio = null;
  }
  if (currentUrl) {
    URL.revokeObjectURL(currentUrl);
    currentUrl = null;
  }
}

export function stopFrenchSpeech() {
  playToken += 1;
  stopBrowserSpeech();
  stopSiteAudio();
}

/** Call from the click handler so later audio.play() stays allowed. */
export function unlockFrenchAudio() {
  if (typeof window === "undefined") return;
  try {
    const audio = new Audio();
    audio.muted = true;
    void audio.play().catch(() => {});
  } catch {
    // ignore
  }
}

function frenchVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  return window.speechSynthesis.getVoices().filter((voice) =>
    /^fr\b/i.test(voice.lang)
  );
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

function speakInBrowser(text: string, token: number): Promise<boolean> {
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
    const voice = frenchVoices()[0];
    if (voice) utterance.voice = voice;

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

  const blob = await res.blob();
  if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  currentAudio = audio;
  currentUrl = url;

  try {
    await audio.play();
  } catch {
    stopSiteAudio();
    return { ok: false, message: SPEAK_FAIL_MESSAGE };
  }

  await new Promise<void>((resolve) => {
    const finish = () => {
      audio.removeEventListener("ended", finish);
      audio.removeEventListener("error", finish);
      resolve();
    };
    audio.addEventListener("ended", finish);
    audio.addEventListener("error", finish);
  });

  if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
  stopSiteAudio();
  return { ok: true };
}

export async function playFrenchSpeech(raw: string): Promise<PlayResult> {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return { ok: false, message: "Nothing to play." };

  stopFrenchSpeech();
  const token = playToken;

  try {
    const voices = await waitForVoices(350);
    if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
    if (voices.length > 0) {
      const spoke = await speakInBrowser(text, token);
      if (spoke && token === playToken) return { ok: true };
    }
    if (token !== playToken) return { ok: false, message: SPEAK_FAIL_MESSAGE };
    return await playSiteAudio(text, token);
  } catch {
    return { ok: false, message: SPEAK_FAIL_MESSAGE };
  }
}
