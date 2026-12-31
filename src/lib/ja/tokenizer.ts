import { CORE_LEXICON } from "./core-lexicon";
import { adjForms, isVerbClass, verbForms, type Form, type VerbClass } from "./conjugate";
import { hasJapanese, hasKanji, isHiragana, isKana, isKatakana, romajiKey, toHiragana, toRomaji } from "./kana";

export type Entry = {
  word: string;
  reading: string;
  /** "", f (function), e (expression), d (adverb), c (conjunction), j (na-adj), v (suru noun) or a conjugating class. */
  cls: string;
  en: string;
  aliases: string[];
  core: boolean;
  /** Kanji spelling when this entry is its hiragana alias. */
  canon?: string;
};

type Candidate = {
  entry: Entry;
  surface: string;
  reading: string;
  form: Form;
  /** Required ending after a conjugated stem. */
  need?: Form;
  prefix: string;
  extra: number;
};

export type JaToken = {
  text: string;
  kind: "word" | "other";
  kana?: string;
  romaji?: string;
  en?: string;
  lemma?: string;
  cls?: string;
};

export type Lexicon = {
  entries: Map<string, Entry>;
  index: Map<string, Candidate[]>;
  max: number;
};

function push(lex: Lexicon, c: Candidate) {
  if (!c.surface) return;
  const list = lex.index.get(c.surface);
  if (list) list.push(c);
  else lex.index.set(c.surface, [c]);
  if (c.surface.length > lex.max) lex.max = c.surface.length;
}

function addCandidates(lex: Lexicon, entry: Entry, extra = 0) {
  const { word, reading, cls } = entry;
  if (isVerbClass(cls)) {
    addVerb(lex, entry, word, reading, cls, "", extra, true);
    return;
  }
  if (cls === "i" || cls === "x") {
    const rf = adjForms(reading, cls);
    adjForms(word, cls).forEach(([surface, form], i) =>
      push(lex, { entry, surface, reading: rf[i][0], form, prefix: "", extra, need: form === "neg" ? "neg" : undefined })
    );
    return;
  }
  push(lex, { entry, surface: word, reading, form: "dict", prefix: "", extra });
  if (cls === "v") addVerb(lex, entry, word + "する", reading + "する", "S", "", extra + 10, true);
}

function addVerb(lex: Lexicon, entry: Entry, word: string, reading: string, cls: VerbClass, prefix: string, extra: number, derived: boolean) {
  const wf = verbForms(word, cls, derived);
  const rf = verbForms(reading, cls, derived);
  wf.forEach(([surface, form, p], i) => {
    const r = rf[i]?.[0] || "";
    if (form === "derived") {
      // Potential and passive of ichidan coincide.
      if ((cls === "1" || cls === "K") && !p && surface.endsWith("られる")) return;
      if (!entry.core && !p) return;
      addVerb(lex, entry, surface, r, "1", p || "", extra + 40, false);
      return;
    }
    const need = form === "stem" || form === "neg" ? form : undefined;
    push(lex, { entry, surface, reading: r, form, prefix, extra, need });
  });
}

export function createLexicon(extended?: string): Lexicon {
  const lex: Lexicon = { entries: new Map(), index: new Map(), max: 1 };
  const index = lex.entries;
  for (const line of CORE_LEXICON.split("\n")) {
    if (!line) continue;
    const [word, reading, cls, en, aliases] = line.split("|");
    const e: Entry = { word, reading: reading || toHiragana(word), cls: cls || "", en, aliases: aliases ? aliases.split(",") : [], core: true };
    index.set(word, e);
    addCandidates(lex, e);
  }
  // Hiragana spellings of kanji words learners often type.
  for (const e of [...index.values()]) {
    if (!hasKanji(e.word) || e.reading.length < 3 || index.has(e.reading)) continue;
    if (e.cls === "K") continue;
    const alias: Entry = { ...e, word: e.reading, canon: e.word };
    index.set(e.reading, alias);
    addCandidates(lex, alias, 8);
  }
  if (extended) {
    for (const line of extended.split("\n")) {
      const [word, reading, cls, en] = line.split("|");
      if (!en || index.has(word)) continue;
      const e: Entry = { word, reading: reading ? toHiragana(reading) : toHiragana(word), cls, en, aliases: [], core: false };
      index.set(word, e);
      addCandidates(lex, e, isHiragana(word) && word.length <= 2 ? 60 : 25);
    }
  }
  return lex;
}

export const canonOf = (e: Entry) => e.canon || e.word;

let coreLex: Lexicon | null = null;
export function coreLexicon(): Lexicon {
  return (coreLex ??= createLexicon());
}

/* ---------- endings folded into the verb ---------- */

type Ending = [string, string]; // kana, english tag
const POLITE: Ending[] = [
  ["ます", ""], ["ました", "past"], ["ません", "not"], ["ませんでした", "didn't"], ["ましょう", "let's"],
];
const NEG: Ending[] = [
  ["ない", "not"], ["なかった", "didn't"], ["なくて", "not"], ["なければ", "if not"], ["ないで", "without"], ["なくては", "must"],
];
const mapEnd = (list: Ending[], pre: string, tag: string): Ending[] => list.map(([e, t]) => [pre + e, [tag, t].filter(Boolean).join(" ")]);

const STEM_END: Ending[] = [
  ...POLITE,
  ["たい", "want to"], ["たかった", "wanted to"], ["たくない", "don't want to"], ["たくなかった", "didn't want to"],
  ["たくて", "want to"], ["ながら", "while"], ["やすい", "easy to"], ["にくい", "hard to"], ["やすかった", "easy to"],
  ["すぎる", "too much"], ["すぎた", "too much"], ["すぎて", "too much"], ...mapEnd(POLITE.slice(0, 4), "すぎ", "too much"),
  ["始めました", "started to"], ["始めます", "start to"],
  ["始めた", "started to"], ["始める", "start to"], ["やすかった", "easy to"],
];
const TE_AUX_BASE: Ending[] = [
  ["いる", "ongoing"], ["いた", "ongoing past"], ["いて", "ongoing"],
  ...mapEnd(POLITE.slice(0, 4), "い", "ongoing"), ...mapEnd(NEG.slice(0, 2), "い", "ongoing"),
  ["る", "ongoing"], ["ます", "ongoing"], ["た", "ongoing past"], ["ました", "ongoing past"],
  ["ください", "please"], ["くれ", "please"], ["みて", "try"], ["みたい", "want to try"], ["みた", "tried"], ["みる", "try"],
  ...mapEnd(POLITE.slice(0, 5), "み", "try"),
  ["しまう", "end up"], ["しまった", "ended up"], ["しまって", "ended up"], ...mapEnd(POLITE.slice(0, 2), "しまい", "ended up"),
  ["くれる", "for me"], ["くれた", "for me"], ["くれて", "for me"], ...mapEnd(POLITE.slice(0, 4), "くれ", "for me"),
  ["もらう", "for me"], ["もらった", "for me"], ["もらって", "for me"], ...mapEnd(POLITE.slice(0, 4), "もらい", "for me"), ["おく", "in advance"], ["おいた", "in advance"], ...mapEnd(POLITE.slice(0, 2), "おき", "in advance"),
  ["ある", "ongoing"], ["あります", "ongoing"],
  ["もいい", "may"], ["もいいです", "may"], ["はいけない", "must not"], ["はいけません", "must not"], ["ほしい", "want you to"],
];
const byLen = (l: Ending[]) => [...l].sort((a, b) => b[0].length - a[0].length);
const ENDINGS: Partial<Record<Form, Ending[]>> = {
  stem: byLen(STEM_END),
  te: byLen(TE_AUX_BASE),
  past: [["ら", "if"], ["り", ""]],
  dict: [["べき", "should"]],
  neg: byLen(NEG),
};
const readingOfEnding = (e: string) => e.replace("始め", "はじめ");

const IRREGULAR: Record<string, string> = {
  go: "went", come: "came", eat: "ate", drink: "drank", see: "saw", write: "wrote", buy: "bought", make: "made",
  meet: "met", speak: "spoke", say: "said", read: "read", hear: "heard", know: "knew", think: "thought",
  teach: "taught", understand: "understood", remember: "remembered", forget: "forgot", sleep: "slept", wake: "woke",
  get: "got", run: "ran", swim: "swam", ride: "rode", leave: "left", put: "put", begin: "began", hold: "held",
  take: "took", give: "gave", sing: "sang", find: "found", choose: "chose", send: "sent", sell: "sold", pay: "paid",
  lend: "lent", fall: "fell", do: "did", become: "became", exist: "existed", have: "had", can: "could", be: "was",
  show: "showed", feel: "felt", build: "built", sit: "sat", stand: "stood", lose: "lost", win: "won", wear: "wore",
  bring: "brought", cut: "cut", fly: "flew", throw: "threw", catch: "caught", draw: "drew", hide: "hid", keep: "kept",
};
const split = (g: string): [string, string] => {
  const first = g.split(" / ")[0];
  const i = first.indexOf(" ");
  return i < 0 ? [first, ""] : [first.slice(0, i), first.slice(i)];
};
function pastEn(g: string) {
  const [v, rest] = split(g);
  if (!/^[a-z]+$/.test(v)) return g;
  const p = IRREGULAR[v] || (v.endsWith("e") ? v + "d" : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + "ied" : v + "ed");
  return p + rest;
}
function ingEn(g: string) {
  const [v, rest] = split(g);
  if (v === "die") return "dying" + rest;
  if (!/^[a-z]+$/.test(v)) return g;
  if (/^(run|swim|get|put|begin|sit|stop|drop|shop|cut|win)$/.test(v)) return v + v.slice(-1) + "ing" + rest;
  return (v.endsWith("e") && !v.endsWith("ee") ? v.slice(0, -1) : v) + "ing" + rest;
}
const SURU_VERB: Record<string, string> = {
  勉強: "study", 練習: "practice", 旅行: "travel", 買い物: "go shopping", 料理: "cook", 散歩: "take a walk",
  運動: "exercise", 仕事: "work", 掃除: "clean", 準備: "prepare", 説明: "explain", 予約: "reserve", 結婚: "get married",
  電話: "call", 会話: "converse", 質問: "ask a question", 生活: "live", 復習: "review", 発音: "pronounce",
  運転: "drive", 洗濯: "do laundry", 引っ越し: "move house", 相談: "consult", 連絡: "contact", 紹介: "introduce",
  経験: "experience", 参加: "participate", 了解: "understand", 感謝: "thank", お願い: "request", 予定: "plan",
};

function glossFor(c: Candidate, tag: string): string {
  const e = c.entry;
  let base = e.en;
  const canon = canonOf(e);
  if (e.cls === "v" && c.surface !== e.word) {
    base = SURU_VERB[canon] || e.en;
    // Extended entries carry a noun gloss, which cannot be inflected as a verb.
    if (!e.core && !SURU_VERB[canon] && tag) return `${e.en.split(" / ")[0]} (${tag})`;
  }
  if (e.cls === "i" || e.cls === "x") {
    const a = base.split(" / ")[0];
    if (canon === "ない") return c.form === "past" ? "wasn't" : c.form === "dict" ? "not / none" : "not";
    if (c.form === "past") return `was ${a}`;
    if (c.form === "neg") return tag === "didn't" ? `wasn't ${a}` : `not ${a}`;
    if (c.form === "cond") return `if ${a}`;
    return base;
  }
  const short = base.split(" / ")[0];
  // Fixed senses that read oddly when inflected word by word.
  if (canon === "疲れる") return /not|n't/.test(tag) ? "not tired" : tag || c.form === "te" ? "tired" : base;
  if (canon === "知る" && tag.startsWith("ongoing")) return tag.includes("past") ? "knew" : "know";
  if (canon === "住む" && (tag.startsWith("ongoing"))) return tag.includes("past") ? "lived" : tag.includes("not") ? "don't live" : "live";
  if (canon === "持つ" && tag.startsWith("ongoing")) return tag.includes("not") ? "don't have" : "have";
  if (canon === "結婚" && tag.startsWith("ongoing")) return "married";
  if ((canon === "わかる" || canon === "分かる") && (tag === "past" || c.form === "past")) return "understood";
  if (c.prefix) {
    if (tag === "not") return `can't ${short}`;
    if (tag === "didn't") return `couldn't ${short}`;
    if (tag === "past") return `could ${short}`;
    return `can ${short}`;
  }
  const isBe = split(base)[0] === "be";
  switch (tag) {
    case "": return c.form === "vol" ? `let's ${short}` : c.form === "cond" ? `if ${short}` : base;
    case "past": return pastEn(base);
    case "not": return isBe ? "not" + split(base)[1] : `don't ${short}`;
    case "didn't": return isBe ? "wasn't" + split(base)[1] : `didn't ${short}`;
    case "let's": return `let's ${short}`;
    case "please": return `please ${short}`;
    case "if not": return `if not ${short}`;
    case "if": return `if ${short}`;
    case "ongoing": return isBe ? base : ingEn(base);
    case "ongoing past": return `was ${ingEn(base)}`;
    case "ongoing not": return `not ${ingEn(base)}`;
    case "ongoing didn't": return `wasn't ${ingEn(base)}`;
    case "while": return `while ${ingEn(base)}`;
    case "tried": return `tried to ${short}`;
    case "try": return `try to ${short}`;
    case "started to": case "start to": return `${tag} ${short}`;
    case "ended up": case "end up": return `${tag} ${ingEn(base)}`;
    case "for me": return `${short} (as a favor)`;
    default: return /^(want|didn't|can|should|may|must|easy|hard|don't)/.test(tag) ? `${tag} ${short}` : `${short} (${tag})`;
  }
}

/* ---------- counters and numbers ---------- */
const COUNTERS: [string, string, string][] = [
  ["時間", "じかん", "hours"], ["日間", "にちかん", "days"], ["週間", "しゅうかん", "weeks"], ["か月", "かげつ", "months"],
  ["ヶ月", "かげつ", "months"], ["ヵ月", "かげつ", "months"], ["年間", "ねんかん", "years"], ["時", "じ", "o'clock"],
  ["分", "ふん", "minutes"], ["秒", "びょう", "seconds"], ["円", "えん", "yen"], ["人", "にん", "people"], ["歳", "さい", "years old"],
  ["才", "さい", "years old"], ["年", "ねん", "year"], ["月", "がつ", "month"], ["日", "にち", "day"], ["回", "かい", "times"],
  ["個", "こ", "items"], ["つ", "つ", "items"], ["枚", "まい", "flat items"], ["本", "ほん", "long items"], ["冊", "さつ", "books"],
  ["杯", "はい", "cups"], ["匹", "ひき", "animals"], ["階", "かい", "floor"], ["番", "ばん", "number"], ["度", "ど", "times"],
];
const DIG = ["", "いち", "に", "さん", "よん", "ご", "ろく", "なな", "はち", "きゅう"];
function numReading(n: number): string {
  if (n === 0) return "ぜろ";
  if (n >= 100000000) return "";
  let out = "";
  if (n >= 10000) { out += numReading(Math.floor(n / 10000)) + "まん"; n %= 10000; }
  const th = Math.floor(n / 1000), h = Math.floor((n % 1000) / 100), t = Math.floor((n % 100) / 10), o = n % 10;
  if (th) out += th === 1 ? "せん" : th === 3 ? "さんぜん" : th === 8 ? "はっせん" : DIG[th] + "せん";
  if (h) out += h === 1 ? "ひゃく" : h === 3 ? "さんびゃく" : h === 6 ? "ろっぴゃく" : h === 8 ? "はっぴゃく" : DIG[h] + "ひゃく";
  if (t) out += (t === 1 ? "" : DIG[t]) + "じゅう";
  return out + DIG[o];
}
const KANJI_DIGIT: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function parseNum(s: string): number {
  const d = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/,/g, "");
  if (/^\d+$/.test(d)) return Number(d);
  let total = 0, cur = 0;
  for (const c of s) {
    if (KANJI_DIGIT[c]) cur = KANJI_DIGIT[c];
    else if (c === "十") { total += (cur || 1) * 10; cur = 0; }
    else if (c === "百") { total += (cur || 1) * 100; cur = 0; }
    else if (c === "千") { total += (cur || 1) * 1000; cur = 0; }
  }
  return total + cur;
}
function counterReading(n: number, ctr: string, cr: string): string {
  let r = numReading(n);
  const o = n % 10;
  if (!r) return "";
  const swap = (to: string) => r.slice(0, -DIG[o].length) + to;
  if (ctr === "人" && n === 1) return "ひとり";
  if (ctr === "人" && n === 2) return "ふたり";
  if (ctr === "つ") return ["", "ひとつ", "ふたつ", "みっつ", "よっつ", "いつつ", "むっつ", "ななつ", "やっつ", "ここのつ", "とお"][n] || r;
  if (ctr === "日") {
    const sp: Record<number, string> = { 1: "ついたち", 2: "ふつか", 3: "みっか", 4: "よっか", 5: "いつか", 6: "むいか", 7: "なのか", 8: "ようか", 9: "ここのか", 10: "とおか", 14: "じゅうよっか", 20: "はつか", 24: "にじゅうよっか" };
    if (sp[n]) return sp[n];
  }
  if (ctr === "月") return ({ 4: "し", 7: "しち", 9: "く" } as Record<number, string>)[n] ? ({ 4: "し", 7: "しち", 9: "く" } as Record<number, string>)[n] + cr : r + cr;
  if (ctr === "時" || ctr === "時間") {
    if (o === 4) r = swap("よ"); if (o === 7) r = swap("しち"); if (o === 9) r = swap("く");
  }
  if ((ctr === "人" || ctr === "年" || ctr === "円") && o === 4) r = swap("よ");
  if (/^(分|本|杯|匹|回|個|階|冊|歳|才|か月|ヶ月|ヵ月)$/.test(ctr)) {
    if (o === 1) r = swap("いっ");
    if (o === 8 && ctr === "分") r = swap("はっ");
    if (o === 6 && /^[かきくけこはひふへほ]/.test(cr)) r = swap("ろっ");
    if (o === 0 && r.endsWith("じゅう")) r = r.slice(0, -3) + "じゅっ";
    const gem = r.endsWith("っ");
    const voiced = r.endsWith("ん");
    if (ctr === "分") return r + (gem || voiced ? "ぷん" : "ふん");
    if ("本杯匹".includes(ctr)) {
      const row = "はひふへほ", v = "ばびぶべぼ", p = "ぱぴぷぺぽ";
      const i = row.indexOf(cr[0]);
      return r + (gem ? p[i] : voiced ? v[i] : cr[0]) + cr.slice(1);
    }
    if (ctr === "階" && o === 3) return r + "がい";
  }
  return r + cr;
}

/* ---------- segmentation ---------- */

export function romajiFor(text: string, kana: string): string {
  if (/^(は|こんにちは|こんばんは|では|(それ|あるい|また|もしく)は)$/.test(text)) return toRomaji(kana.slice(0, -1)) + "wa";
  if (text === "へ") return "e";
  if (text === "ではありません") return "dewa arimasen";
  return toRomaji(kana.replace(/([てで])は(?=いけ)/, "$1わ"));
}

type Step = { cost: number; end: number; tok: JaToken };

const isKataChar = (c: string | undefined) => !!c && /[\u30a1-\u30faー]/.test(c);

function token(text: string, kana: string, en: string, lemma: string, cls: string): JaToken {
  return { text, kind: "word", kana, romaji: kana ? romajiFor(text, kana) : "", en, lemma, cls };
}

function candidatesAt(lex: Lexicon, s: string, i: number): Step[] {
  const out: Step[] = [];
  const lim = Math.min(lex.max, s.length - i);
  const num = s.slice(i, i + 16).match(/^([0-9０-９]+|[一二三四五六七八九十百千]+)/);
  if (num && !(i > 0 && /[0-9０-９]/.test(s[i - 1]))) {
    const digits = num[1];
    const n = parseNum(digits);
    for (const [ctr, cr, en] of COUNTERS) {
      if (!s.startsWith(ctr, i + digits.length)) continue;
      const surface = digits + ctr;
      if (lex.entries.has(surface) && lex.entries.get(surface)!.core) break;
      const kana = counterReading(n, ctr, cr);
      if (kana) out.push({ cost: 90, end: i + surface.length, tok: token(surface, kana, ctr === "時" || ctr === "番" ? `${ctr === "時" ? "" : "number "}${n}${ctr === "時" ? " o'clock" : ""}` : `${n} ${en}`, surface, "num") });
      break;
    }
    if (/^[0-9０-９]/.test(digits)) {
      out.push({ cost: 150, end: i + digits.length, tok: { text: digits, kind: "other" } });
      return out;
    }
  }
  for (let len = 1; len <= lim; len++) {
    const list = lex.index.get(s.slice(i, i + len));
    if (!list) continue;
    for (const c of list) {
      const e = c.entry;
      let cost = 100 + c.extra;
      const cls = e.cls;
      const word = c.surface;
      if (cls === "f") cost -= 20;
      if (len === 1 && hasKanji(word)) {
        cost += e.core ? 20 : 40;
        if (KANJI_DIGIT[word]) cost += 60;
      }
      if ((word === "だ" || word === "な" || word === "よ" || word === "ね") && i === 0) cost += 120;
      if (isKataChar(s[i]) && isKataChar(s[i + len - 1]) && isKataChar(s[i + len]) && !e.core) cost += 80;
      if (isKatakana(word) && word.length <= 2 && isKataChar(s[i + len])) cost += 100;
      const r = c.reading;
      const lemma = canonOf(e);
      const asVerb = cls === "v" && word !== e.word;
      const shownCls = asVerb ? "S" : cls;
      const surfaceLemma = asVerb ? lemma + "する" : lemma;
      const ends = ENDINGS[c.form];
      const inflect = isVerbClass(cls) || cls === "i" || cls === "x" || (cls === "v" && word !== e.word);
      if (inflect && ends && c.form === "neg") {
        const from = i + len - 2;
        for (const [end, tag] of ends) {
          if (!s.startsWith(end, from)) continue;
          out.push({ cost: cost - 5, end: from + end.length, tok: token(s.slice(i, from + end.length), r.slice(0, -2) + end, glossFor(c, tag), surfaceLemma, shownCls) });
          break;
        }
        continue;
      }
      let matched = false;
      if (inflect && ends && cls !== "i" && cls !== "x") {
        for (const [end, tag] of ends) {
          if (!s.startsWith(end, i + len)) continue;
          matched = true;
          out.push({ cost: cost - 10, end: i + len + end.length, tok: token(s.slice(i, i + len + end.length), r + readingOfEnding(end), glossFor(c, tag), surfaceLemma, shownCls) });
          break;
        }
      }
      if (c.form === "stem") {
        const next = s.slice(i + len, i + len + 3);
        if (/^に(行|来|帰|いく|いき)/.test(next)) {
          out.push({ cost, end: i + len, tok: token(word, r, `to ${e.cls === "v" ? SURU_VERB[lemma] || e.en : e.en}`, surfaceLemma, shownCls) });
        } else if (!matched && e.core && hasKanji(word) && len > 1 && s[i + len] && "、".includes(s[i + len])) {
          out.push({ cost: cost + 20, end: i + len, tok: token(word, r, e.en, surfaceLemma, shownCls) });
        }
        continue;
      }
      if (c.form === "vol" && len < 3) cost += 40;
      if (c.form === "adv") cost += 10;
      if (word.length === 2 && isHiragana(word) && c.form !== "dict" && !e.core) cost += 30;
      const tag = inflect && c.form === "past" ? "past" : "";
      out.push({ cost, end: i + len, tok: token(word, r, inflect ? glossFor(c, tag) : e.en, surfaceLemma, shownCls) });
    }
  }
  return out;
}

/** The cheap fallback for text no entry covers. */
function unknownAt(s: string, i: number): Step {
  const ch = s[i];
  if (isKataChar(ch)) {
    let j = i + 1;
    while (isKataChar(s[j])) j++;
    const t = s.slice(i, j);
    return { cost: 100 + 60 + (j - i) * 20, end: j, tok: token(t, toHiragana(t), "", t, "unk") };
  }
  return { cost: hasKanji(ch) ? 220 : 200, end: i + 1, tok: token(ch, isKana(ch) ? toHiragana(ch) : "", "", ch, "unk") };
}

function segmentRun(lex: Lexicon, s: string): JaToken[] {
  const n = s.length;
  const best = new Array<number>(n + 1).fill(Infinity);
  const back = new Array<{ from: number; tok: JaToken } | undefined>(n + 1);
  best[0] = 0;
  for (let i = 0; i < n; i++) {
    if (best[i] === Infinity) continue;
    const steps = candidatesAt(lex, s, i);
    if (!/[0-9０-９]/.test(s[i])) steps.push(unknownAt(s, i));
    else if (!steps.length) steps.push({ cost: 50, end: i + 1, tok: { text: s[i], kind: "other" } });
    for (const st of steps) {
      const total = best[i] + st.cost;
      if (total < best[st.end]) {
        best[st.end] = total;
        back[st.end] = { from: i, tok: st.tok };
      }
    }
  }
  const rev: JaToken[] = [];
  for (let j = n; j > 0; ) {
    const b = back[j]!;
    rev.push(b.tok);
    j = b.from;
  }
  const toks = rev.reverse();
  // Merge runs of unknown characters of the same script.
  const merged: JaToken[] = [];
  for (const t of toks) {
    const prev = merged[merged.length - 1];
    const script = (x: string) => (hasKanji(x[0]) ? "k" : isKataChar(x[0]) ? "K" : "h");
    if (prev && prev.cls === "unk" && t.cls === "unk" &&
      (script(prev.text) === script(t.text) || (script(prev.text) === "k" && script(t.text) === "h"))) {
      prev.text += t.text;
      prev.kana = prev.kana && t.kana ? prev.kana + t.kana : "";
      prev.romaji = prev.kana ? toRomaji(prev.kana) : "";
      prev.lemma = prev.text;
      continue;
    }
    merged.push({ ...t });
  }
  return refine(merged);
}

/** Context-dependent readings and senses. */
function refine(toks: JaToken[]): JaToken[] {
  const set = (t: JaToken, kana: string | null, en: string) => {
    if (kana) { t.kana = kana; t.romaji = toRomaji(kana); }
    t.en = en;
  };
  const verbal = (x?: JaToken) => !!x && isVerbClass(x.cls || "");
  const predicate = (x?: JaToken) =>
    !!x && (verbal(x) || x.cls === "i" || x.cls === "x" || /^(です|でした|だ|だった|.*ありません|じゃない)$/.test(x.text));
  toks.forEach((t, i) => {
    const prev = toks[i - 1], next = toks[i + 1], after = toks[i + 2];
    const nt = next?.text || "", pt = prev?.text || "";
    switch (t.text) {
      case "何":
        if (/^(で|と|だ|の)/.test(nt)) set(t, "なん", "what");
        break;
      case "でも":
        if (prev && prev.kind === "word" && !predicate(prev) && prev.cls !== "e") set(t, null, "even / either");
        break;
      case "が":
        if (predicate(prev)) set(t, null, "but");
        break;
      case "に":
        if (pt === "一緒") set(t, null, "(adverb)");
        else if (/^(行く|来る|帰る|出かける)$/.test(next?.lemma || "")) set(t, null, verbal(prev) ? "in order to" : "to");
        else if (prev && (prev.cls === "num" || /(曜日|週|月|年)$/.test(pt))) set(t, null, "on / at");
        break;
      case "で":
        if (/(語)$/.test(pt)) set(t, null, "in");
        if (/^(電車|バス|車|自転車|飛行機|タクシー|地下鉄|新幹線)$/.test(pt)) set(t, null, "by");
        break;
      case "と":
        if (next?.lemma === "言う" || next?.lemma === "思う") set(t, null, "that (quote)");
        else if (verbal(next) || nt.startsWith("一緒") || /(友達|家族|母|父|兄|姉|弟|妹|彼|彼女|先生|誰|みんな)/.test(pt)) set(t, null, "with");
        else if (next && /^[をがはへに]$/.test(after?.text || "")) set(t, null, "and");
        break;
      case "から":
        set(t, null, predicate(prev) ? "because" : "from");
        break;
      case "な":
        if (prev?.cls === "j") set(t, null, "(links to noun)");
        else if (prev && !next) set(t, null, "(adds feeling)");
        break;
      case "時":
        if (predicate(prev) || pt === "の") set(t, null, "when");
        break;
      case "方":
        if (predicate(prev) || (pt === "の" && toks.some((x) => /^(より|どちら|どっち)$/.test(x.text)))) set(t, "ほう", "one / side");
        break;
      case "の":
        if (!next) set(t, null, pt && predicate(prev) ? "(casual question)" : "'s");
        else if (/^[がはを]$/.test(nt) && predicate(prev)) set(t, null, "-ing (verbal noun)");
        break;
      case "こと":
        if (nt === "が" && after?.lemma === "ある") set(t, null, "experience of");
        else if (nt === "が" && after?.lemma === "できる") set(t, null, "-ing (verbal noun)");
        break;
      case "家":
        if (after?.lemma === "帰る") set(t, null, "home");
        break;
    }
  });
  return toks;
}

const RUN = /[\u3041-\u3096\u30a1-\u30faー\u3400-\u9fff々0-9０-９]+|[A-Za-zÀ-ÿ0-9'’]+|[^\u3041-\u3096\u30a1-\u30faー\u3400-\u9fff々A-Za-zÀ-ÿ0-9０-９'’]+/g;

/** Split text into Japanese words and everything else; concatenating the tokens restores the input. */
export function tokenizeJapanese(text: string, lex: Lexicon = coreLexicon()): JaToken[] {
  const out: JaToken[] = [];
  const add = (t: JaToken) => {
    const prev = out[out.length - 1];
    if (prev && prev.kind === "other" && t.kind === "other") prev.text += t.text;
    else out.push({ ...t });
  };
  for (const m of text.match(RUN) || []) {
    if (hasJapanese(m)) segmentRun(lex, m).forEach(add);
    else add({ text: m, kind: "other" });
  }
  return out;
}

/** Whether the full dictionary on the server is likely to improve this split. */
export function needsFullDictionary(toks: JaToken[]): boolean {
  return toks.some(
    (t, i) =>
      t.kind === "word" &&
      (t.cls === "unk" ||
        // 北|海|道 looks covered locally but is one word.
        (/^[一-龠]$/.test(t.text) && /^[一-龠]$/.test(toks[i + 1]?.text || "")))
  );
}

export function contentReading(toks: JaToken[]): { kana: string; romaji: string } | null {
  const words = toks.filter((t) => t.kind === "word");
  if (!words.length || words.some((t) => !t.kana)) return null;
  let kana = "";
  const parts: string[] = [];
  for (const t of toks) {
    if (t.kind === "word") { kana += t.kana; parts.push(t.romaji || ""); }
    else {
      const p = t.text.replace(/。/g, ".").replace(/、/g, ",").replace(/？/g, "?").replace(/！/g, "!").trim();
      if (/^[.,?!]+$/.test(p) && parts.length) parts[parts.length - 1] += p;
      if (/[。、？！?!,]/.test(t.text)) kana += " ";
    }
  }
  return { kana: kana.trim(), romaji: parts.join(" ") };
}

/** Build a reverse index from romaji to core entries. */
const romajiIndexCache = new WeakMap<Lexicon, Map<string, Entry[]>>();
export function entriesForRomaji(romaji: string, lex: Lexicon = coreLexicon()): Entry[] {
  let idx = romajiIndexCache.get(lex);
  if (!idx) {
    idx = new Map();
    const add = (k: string, e: Entry) => {
      const key = romajiKey(k);
      const l = idx!.get(key) || [];
      if (!l.some((x) => canonOf(x) === canonOf(e))) l.push(e);
      idx!.set(key, l);
    };
    add("wa", lex.entries.get("は")!);
    add("e", lex.entries.get("へ")!);
    for (const e of lex.entries.values()) {
      if (!e.core || canonOf(e) !== e.word || e.word === "は" || e.word === "へ") continue;
      add(romajiFor(e.word, e.reading), e);
    }
    romajiIndexCache.set(lex, idx);
  }
  return idx.get(romajiKey(romaji)) || [];
}
