/** Classes: 5 godan, 1 ichidan, S suru, K kuru, k iku, a aru, r honorific godan, i / x i-adjective. */
export type VerbClass = "5" | "1" | "S" | "K" | "k" | "a" | "r";
export type Form = "dict" | "stem" | "te" | "past" | "neg" | "cond" | "vol" | "adv" | "noun" | "derived";

export const isVerbClass = (c: string): c is VerbClass => "51SKkar".includes(c) && c.length === 1;

const GODAN: Record<string, [string, string, string, string, string]> = {
  う: ["わ", "い", "え", "お", "って"],
  く: ["か", "き", "け", "こ", "いて"],
  ぐ: ["が", "ぎ", "げ", "ご", "いで"],
  す: ["さ", "し", "せ", "そ", "して"],
  つ: ["た", "ち", "て", "と", "って"],
  ぬ: ["な", "に", "ね", "の", "んで"],
  ぶ: ["ば", "び", "べ", "ぼ", "んで"],
  む: ["ま", "み", "め", "も", "んで"],
  る: ["ら", "り", "れ", "ろ", "って"],
};

export const godanRow = (c: string) => GODAN[c];

const taOf = (te: string) => te.slice(0, -1) + (te.endsWith("で") ? "だ" : "た");

export function stems(word: string, cls: VerbClass) {
  const head = word.slice(0, -1);
  switch (cls) {
    case "1":
      return { neg: head, masu: head, te: head + "て", cond: head + "れ", vol: head + "よ", pot: head + "られ", pass: head + "られ" };
    case "S": {
      const h = word.slice(0, -2);
      return { neg: h + "し", masu: h + "し", te: h + "して", cond: h + "すれ", vol: h + "しよ", pot: h + "でき", pass: h + "され" };
    }
    case "K":
      return word.endsWith("来る")
        ? { neg: head, masu: head, te: head + "て", cond: head + "れ", vol: head + "よ", pot: head + "られ", pass: head + "られ" }
        : (() => {
            const h = word.slice(0, -2);
            return { neg: h + "こ", masu: h + "き", te: h + "きて", cond: h + "くれ", vol: h + "こよ", pot: h + "こられ", pass: h + "こられ" };
          })();
    default: {
      const [a, i, e, o, te] = GODAN[word.slice(-1)] || GODAN["る"];
      return {
        neg: head + a,
        masu: head + (cls === "r" ? "い" : i),
        te: head + (cls === "k" ? "って" : te),
        cond: head + e,
        vol: head + o,
        pot: head + e,
        pass: head + a + "れ",
      };
    }
  }
}

/**
 * Conjugated surfaces. "derived" forms (potential, passive, causative) are
 * themselves ichidan dictionary forms.
 */
export function verbForms(word: string, cls: VerbClass, derived = true): [string, Form, string?][] {
  const s = stems(word, cls);
  const f: [string, Form, string?][] = [
    [word, "dict"],
    [s.te, "te"],
    [taOf(s.te), "past"],
    [s.cond + "ば", "cond"],
    [s.vol + "う", "vol"],
    [s.masu, "stem"],
  ];
  if (cls !== "a") f.push([s.neg + "ない", "neg"]);
  if (derived && cls !== "a" && cls !== "r") {
    if (cls !== "S") f.push([s.pot + "る", "derived", "can "], [s.pass + "る", "derived"]);
    f.push([s.neg + (cls === "1" || cls === "K" || cls === "S" ? "させる" : "せる"), "derived"]);
    if (cls === "S") f.push([s.pass + "る", "derived"]);
    if (cls === "1" || cls === "K") f.push([s.neg + "れる", "derived", "can "]);
  }
  return f;
}

export function adjForms(word: string, cls: string): [string, Form][] {
  // いい conjugates from よ
  const head = cls === "x" && word.endsWith("いい") ? word.slice(0, -2) + "よ" : word.slice(0, -1);
  return [
    [word, "dict"],
    [head + "かった", "past"],
    [head + "くて", "te"],
    [head + "く", "adv"],
    [head + "ければ", "cond"],
    [head + "くない", "neg"],
  ];
}

/** Polite conjugation used by the local translator. */
export function polite(
  word: string,
  cls: VerbClass,
  o: { past?: boolean; neg?: boolean; want?: boolean; can?: boolean; prog?: boolean; lets?: boolean; please?: boolean } = {}
): string {
  const s = stems(word, cls);
  if (o.lets) return s.masu + "ましょう";
  if (o.please) return s.te + "ください";
  if (o.want) {
    const base = s.masu + "た";
    if (o.neg) return `${base}${o.past ? "くなかった" : "くない"}です`;
    return `${base}${o.past ? "かった" : "い"}です`;
  }
  let masu = s.masu;
  if (o.can) masu = cls === "a" ? masu : s.pot;
  if (o.prog) masu = s.te + "い";
  if (o.neg) return masu + (o.past ? "ませんでした" : "ません");
  return masu + (o.past ? "ました" : "ます");
}
