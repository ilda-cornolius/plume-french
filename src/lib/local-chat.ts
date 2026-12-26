/**
 * On-device French conversation replies for Parler.
 * Used when the caller cannot use Gemini, or when the model is unavailable.
 * Replies follow the learner's last message. Optional corrections stay separate.
 */

import { localAiRewrite } from "@/lib/ai-rewrite";

export type ChatTurn = {
  role: "user" | "assistant";
  content: string;
};

export type ChatCorrection = {
  original: string;
  suggested: string;
  explanation: string;
};

export type LocalChatResult = {
  reply: string;
  model: string;
  correction: ChatCorrection | null;
};

const MODEL = "plume-local-chat";

function lastUserText(messages: ChatTurn[]): string {
  return (
    [...messages].reverse().find((m) => m.role === "user")?.content.trim() || ""
  );
}

function previousUserText(messages: ChatTurn[]): string {
  const users = messages.filter((m) => m.role === "user");
  return users.length >= 2 ? users[users.length - 2].content.trim() : "";
}

function blobOf(...parts: string[]): string {
  return parts.filter(Boolean).join(" \n ").toLowerCase();
}

function words(list: string): RegExp {
  return new RegExp(
    `(?:^|[^\\p{L}\\p{N}])(?:${list})(?:[^\\p{L}\\p{N}]|$)`,
    "iu"
  );
}

function has(text: string, re: RegExp): boolean {
  return re.test(text);
}

function quote(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  return trimmed.length > 90 ? `${trimmed.slice(0, 87)}…` : trimmed;
}

const LEFTOVER_ENGLISH =
  /\b(the|and|with|want|visit|next|summer|sister|favorite|favourite|color|colour|like|hello|store|friend|today|tomorrow|please)\b/i;

function rewriteLooksUsable(original: string, corrected: string): boolean {
  const a = original.trim().replace(/[.!?…]+$/, "").toLowerCase();
  const b = corrected.trim().replace(/[.!?…]+$/, "").toLowerCase();
  if (!a || !b || a === b) return false;
  if (LEFTOVER_ENGLISH.test(corrected)) return false;
  return /\b(i|you|want|went|the|store|friend|today|tomorrow|with|to|like|eat|hello)\b/i.test(
    original
  );
}

function correctionFor(
  original: string,
  corrected: string,
  issues: { explanation: string }[]
): ChatCorrection | null {
  if (!rewriteLooksUsable(original, corrected)) return null;
  const explanation =
    issues.find((i) => i.explanation.trim())?.explanation.trim() ||
    "A more natural French version of what you wrote.";
  return {
    original,
    suggested: corrected,
    explanation,
  };
}

function echoText(original: string, said: string): string {
  return rewriteLooksUsable(original, said) || !LEFTOVER_ENGLISH.test(said)
    ? said
    : original;
}

function topicReply(blob: string): string | null {
  const tomorrow = has(blob, words("demain|tomorrow"));
  const today = has(blob, words("aujourd'hui|aujourdhui|today"));
  const yesterday = has(blob, words("hier|yesterday"));
  const withFriend = has(blob, words("ami|amie|amis|friend|friends"));
  const when = tomorrow
    ? " demain"
    : today
      ? " aujourd'hui"
      : yesterday
        ? " hier"
        : "";
  const company = withFriend ? " avec ton ami" : "";

  const pizza = has(
    blob,
    words(
      "pizza|pâtes|pates|restaurant|manger|eat|faim|hungry|nourriture|food|pain|bread"
    )
  );
  const travel = has(
    blob,
    words("paris|voyage|travel|train|avion|vacances|holiday|trip")
  );
  if (pizza && travel) {
    return `Pizza et voyage${when}, ça me plaît ! Tu veux d'abord parler de nourriture, ou du voyage ?`;
  }
  if (has(blob, words("magasin|store|shop|boutique|marché|market"))) {
    return `Ah, le magasin${company}${when} ! Tu cherches quelque chose en particulier ?`;
  }
  if (has(blob, words("café|cafe|coffee"))) {
    return `Un café${when ? `,${when}` : ""}, bonne idée. Tu le prends comment : avec du lait, ou nature ?`;
  }
  if (pizza) {
    return `Mmm${when} ! Tu manges souvent ça, ou c'est pour une occasion ?`;
  }
  if (travel) {
    return `Un voyage${when}, j'adore. Tu pars où, et avec qui ?`;
  }
  if (
    has(blob, words("école|ecole|school|étudier|etudier|study|apprendre|learn"))
  ) {
    return `Les études${when}… tu travailles sur quoi en ce moment ?`;
  }
  if (has(blob, words("travail|work|job|bureau|office"))) {
    return `Le travail${when}. Ta journée s'est bien passée, ou c'était long ?`;
  }
  if (has(blob, words("week-end|weekend"))) {
    return `Le week-end arrive. Tu as déjà une idée${company} ?`;
  }
  if (has(blob, words("fatigué|fatiguee|fatiguée|tired"))) {
    return `Tu as l'air fatigué(e). Qu'est-ce qui t'a pris le plus d'énergie aujourd'hui ?`;
  }
  if (has(blob, words("heureux|heureuse|happy|content|contente"))) {
    return `Ça fait plaisir à entendre. Qu'est-ce qui t'a rendu content(e) ?`;
  }
  if (has(blob, words("triste|sad"))) {
    return `Je suis désolé. Tu veux me raconter un peu ce qui ne va pas ?`;
  }
  if (
    has(blob, words("film|cinéma|cinema|musique|music|livre|book|sport|foot|football"))
  ) {
    return `Ah oui ? Tu fais ça souvent ? Raconte-moi un peu plus.`;
  }
  return null;
}

function result(
  reply: string,
  correction: ChatCorrection | null
): LocalChatResult {
  return { reply, model: MODEL, correction };
}

/**
 * Reply to the latest learner turn in simple French, with a follow-up question.
 */
export function localChatReply(messages: ChatTurn[]): LocalChatResult {
  const original = lastUserText(messages);
  if (!original) {
    return result(
      "Je t'écoute. Écris-moi une phrase, même mélangée, et on continue.",
      null
    );
  }

  const rewrite = localAiRewrite(original);
  const said = rewrite.corrected.trim() || original;
  const blob = blobOf(original, said);
  const prior = previousUserText(messages);
  const correction = correctionFor(original, said, rewrite.issues);

  if (has(blob, words("au revoir|bye|goodbye|à bientôt|a bientot|bonne nuit"))) {
    return result(
      "Au revoir ! Reviens quand tu veux, on continuera en français.",
      correction
    );
  }

  if (
    has(
      blob,
      words(
        "je ne comprends pas|i don't understand|i dont understand|how do you say|comment dit-on|aide-moi|help me|help"
      )
    ) ||
    /je ne comprends pas/i.test(original)
  ) {
    return result(
      "Pas de souci. Écris une phrase simple, en français ou mélangée, et je continue avec toi. Qu'est-ce que tu veux dire ?",
      correction
    );
  }

  if (
    /^(bonjour|salut|hello|hi|hey|coucou|bonsoir)\b/i.test(original) ||
    has(blob, words("comment ça va|comment ca va|ça va|ca va|how are you"))
  ) {
    return result(
      "Salut ! Moi ça va bien, merci. Et toi, ta journée se passe comment ?",
      correction
    );
  }

  if (/^(oui|ouais|yes|ok|okay|d'accord|dac)\.?$/i.test(original) && prior) {
    const priorSaid = localAiRewrite(prior).corrected || prior;
    const follow =
      topicReply(blobOf(prior, priorSaid)) ||
      `D'accord. On continue sur « ${quote(echoText(prior, priorSaid))} ». Qu'est-ce que tu en penses ?`;
    return result(follow, null);
  }

  if (/^(non|no|nope)\.?$/i.test(original)) {
    return result(
      "D'accord, pas de problème. De quoi tu as envie de parler alors ?",
      null
    );
  }

  const topical = topicReply(blob);
  if (topical) {
    return result(topical, correction);
  }

  if (
    /\?$/.test(original) ||
    /^(où|ou est|comment|pourquoi|quand|what|where|why|how|when|qui)\b/i.test(
      original
    )
  ) {
    return result(
      `Bonne question. Tu parles de « ${quote(echoText(original, said))} ». Qu'est-ce que tu en penses, toi ?`,
      correction
    );
  }

  if (correction) {
    return result(
      `Je crois que tu veux dire quelque chose comme ça. C'est bien ça ? Raconte-moi un peu plus.`,
      correction
    );
  }

  return result(
    `Je vois : « ${quote(echoText(original, said))} ». Continue, je t'écoute. Qu'est-ce qui s'est passé ensuite ?`,
    null
  );
}

export const LOCAL_CHAT_MODEL = MODEL;
