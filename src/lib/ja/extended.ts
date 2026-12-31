import { JMDICT_DATA } from "./jmdict-data";
import { createLexicon, type Lexicon } from "./tokenizer";

let lex: Lexicon | null = null;
/** Core vocabulary plus common JMdict words. Server only: too large for the browser bundle. */
export function extendedLexicon(): Lexicon {
  return (lex ??= createLexicon(JMDICT_DATA));
}
