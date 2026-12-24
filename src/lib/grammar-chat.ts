export type GrammarNote = {
  original: string;
  suggestion: string;
  explanation: string;
};

export type GrammarChatInput = {
  notes: GrammarNote[];
  original: string;
  corrected: string;
  lastUser: string;
  followUp: boolean;
};

function noteBlob(input: GrammarChatInput): string {
  return [
    input.original,
    input.corrected,
    input.lastUser,
    ...input.notes.flatMap((n) => [n.original, n.suggestion, n.explanation]),
  ]
    .join(" ")
    .toLowerCase();
}

function mentionsMovementEtre(text: string): boolean {
  return /être|etre|allé|allee|allée|aller|suis all| movement|mouvement/.test(
    text
  );
}

function formatNotes(notes: GrammarNote[]): string {
  return notes
    .map((note, i) => {
      const pair =
        note.original && note.suggestion
          ? `${note.original} → ${note.suggestion}`
          : note.suggestion || note.original || "note";
      return `${i + 1}. ${pair}${note.explanation ? ` — ${note.explanation}` : ""}`;
    })
    .join(" ");
}

/**
 * On-device grammar tutor used when Gemini is unavailable.
 * Replies must stay on the forwarded notes, including être / allé.
 */
export function localGrammarReply(input: GrammarChatInput): string {
  const blob = noteBlob(input);
  const aboutEtre = mentionsMovementEtre(blob);
  const notesLine = formatNotes(input.notes);
  const sentence = input.corrected.trim() || "Je suis allé(e) au magasin.";

  if (!input.followUp) {
    const etreLine = aboutEtre
      ? ` « Aller » est un verbe de mouvement : au passé composé on utilise être, pas avoir. On dit « je suis allé » ou « je suis allée », pas « j'ai allé ». (Movement verbs like aller take être.)`
      : "";
    return (
      `Voici tes notes de grammaire. ${notesLine}` +
      (input.original ? ` Tu as écrit : « ${input.original} ».` : "") +
      ` La phrase corrigée est « ${sentence} ».` +
      etreLine +
      ` Peux-tu répéter la phrase corrigée à voix haute ?`
    );
  }

  const ask = input.lastUser.toLowerCase();
  if (
    aboutEtre &&
    /pourquoi|why|être|etre|avoir|allé|aller|why être/.test(ask)
  ) {
    return (
      `On utilise être parce que « aller » décrit un déplacement. ` +
      `« ${sentence} » veut dire que tu es allé(e) quelque part. ` +
      `« Je suis allé au magasin » = I went to the store. ` +
      `Et toi, où es-tu allé(e) aujourd'hui ?`
    );
  }

  return (
    `On reste sur ces notes : ${notesLine}` +
    (aboutEtre
      ? ` Rappel : aller se conjugue avec être, donc « je suis allé(e) ».`
      : "") +
    ` Peux-tu reformuler la règle avec tes mots ?`
  );
}

export const GRAMMAR_CHAT_SYSTEM = `You are Plume, a French grammar tutor.
The learner sent grammar notes from a writing rewrite. Explain THOSE notes.
- Stay on the notes. Do not change the subject to hobbies, coffee, or weekend plans.
- If a note is about aller / allé / être, explain that movement verbs take être in the passé composé: je suis allé(e), not j'ai allé.
- Use simple French and a short English gloss.
- Ask one practice question about the same rule.
- Keep replies to 2–4 sentences.`;
