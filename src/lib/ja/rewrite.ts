/**
 * Local Japanese rewriter used when no AI model is available. It handles
 * everyday English and mixed sentences, romaji, and common learner mistakes.
 */
import type { RewriteIssue, RewriteResult } from "@/lib/ai-rewrite";
import { isVerbClass, polite, verbForms, type VerbClass } from "./conjugate";
import { applyFixes } from "./corrections";
import { JA_SUGGESTION_GLOSS, JA_STARTER_GLOSS } from "./content";
import { rule } from "./grammar";
import { hasJapanese, hasKanji, romajiToKana, toRomaji } from "./kana";
import { canonOf, coreLexicon, entriesForRomaji, romajiFor, tokenizeJapanese, type Entry } from "./tokenizer";

const MODEL = "lune-local-ja";

export type JaRewrite = RewriteResult & {
  /** False when the local engine could not turn all of the input into Japanese. */
  complete: boolean;
  fixed: boolean;
};

type Built = { ja: string; en: string; issues: RewriteIssue[] };

const U = (id: string) => coreLexicon().entries.get(id)!;
const label = (e: Entry) => `${canonOf(e)} (${romajiFor(canonOf(e), e.reading)})`;

function vocab(src: string, e: Entry | string, gloss?: string): RewriteIssue {
  if (typeof e === "string") return { type: "vocabulary", original: src, suggestion: e, explanation: `“${src}” is ${e} in Japanese${gloss ? ` (${gloss})` : ""}.` };
  const w = canonOf(e);
  return { type: "vocabulary", original: src, suggestion: w, explanation: `${label(e)} means “${e.en}”${isVerbClass(e.cls) ? " in its dictionary form" : ""}.` };
}
const gram = (id: string, original: string, suggestion: string, type: RewriteIssue["type"] = "grammar"): RewriteIssue => ({
  type, original, suggestion, explanation: rule(id).note,
});

/* ---------------- fixed phrases ---------------- */
const PHRASES: [RegExp, string, string, RewriteIssue[]][] = [
  [/^(hello|hi|hey)$/, "こんにちは。", "Hello", [vocab("hello", "こんにちは", "konnichiwa")]],
  [/^(hello |hi )?(how are you( doing)?|how's it going|what's up)$/, "お元気ですか。", "How are you?", [vocab("how are you", "お元気", "o-genki desu ka"), gram("q", "how are you?", "元気ですか")]],
  [/^good morning$/, "おはようございます。", "Good morning", [vocab("good morning", "おはようございます", "ohayou gozaimasu")]],
  [/^good (evening)$/, "こんばんは。", "Good evening", [vocab("good evening", "こんばんは", "konbanwa")]],
  [/^good ?night$/, "おやすみなさい。", "Good night", [vocab("good night", "おやすみなさい", "oyasuminasai")]],
  [/^(thanks|thank you)( very much| so much| a lot)?$/, "ありがとうございます。", "Thank you", [vocab("thank you", "ありがとうございます", "arigatou gozaimasu")]],
  [/^(sorry|i'm sorry|i am sorry|excuse me)$/, "すみません。", "Excuse me / I'm sorry", [vocab("excuse me", "すみません", "sumimasen")]],
  [/^(bye|goodbye|good bye|see you( later)?)$/, "またね。", "See you", [vocab("see you", "またね", "mata ne; casual")]],
  [/^(nice|pleased) to meet you$/, "はじめまして。", "Nice to meet you", [vocab("nice to meet you", "はじめまして", "hajimemashite")]],
  [/^(yes|yeah)$/, "はい。", "Yes", [vocab("yes", "はい", "hai")]],
  [/^no$/, "いいえ。", "No", [vocab("no", "いいえ", "iie")]],
  [/^i('m| am) (good|fine|ok|okay|well|great)$/, "元気です。", "I'm fine", [vocab("fine", U("元気"))]],
  [/^how much (is (it|this|that)|does (it|this|that) cost)$/, "これはいくらですか。", "How much is this?", [vocab("how much", U("いくら")), gram("q", "how much is this?", "いくらですか")]],
  [/^what time is it( now)?$/, "今何時ですか。", "What time is it?", [vocab("what time", U("何時")), gram("q", "what time is it?", "何時ですか")]],
  [/^what('s| is) your name$/, "お名前は何ですか。", "What's your name?", [vocab("name", U("お名前"))]],
  [/^(can|could) you help( me)?( please)?$|^help me( please)?$|^please help( me)?$/, "手伝ってください。", "Please help me", [vocab("help", U("手伝う")), gram("req", "help me", "手伝ってください")]],
  [/^do you speak english$/, "英語が話せますか。", "Can you speak English?", [vocab("English", U("英語")), gram("can", "speak", "話せます")]],
  [/^i (don't|do not|dont) understand( (it|that|this))?$/, "わかりません。", "I don't understand", [vocab("understand", U("わかる")), gram("neg", "don't understand", "わかりません")]],
  [/^i (don't|do not|dont) know$/, "わかりません。", "I don't know", [gram("neg", "don't know", "わかりません")]],
  [/^(please )?say (it|that) again( please)?$|^(once more|one more time)( please)?$/, "もう一度お願いします。", "Once more, please", [vocab("once more", U("もう一度"))]],
  [/^(please )?speak (more )?slowly( please)?$/, "ゆっくり話してください。", "Please speak slowly", [vocab("slowly", U("ゆっくり")), gram("req", "please speak", "話してください")]],
  [/^what are you doing$/, "何をしていますか。", "What are you doing?", [gram("prog", "are you doing", "しています")]],
  [/^(it('s| is) )?raining$|^it rains$/, "雨が降っています。", "It's raining", [vocab("rain", U("雨")), gram("prog", "is raining", "降っています")]],
  [/^(it('s| is) )?snowing$|^it snows$/, "雪が降っています。", "It's snowing", [vocab("snow", U("雪")), gram("prog", "is snowing", "降っています")]],
  [/^i love you$/, "愛しています。", "I love you", [vocab("love", "愛しています", "aishite imasu")]],
];

/* ---------------- English index ---------------- */
const SUBJECTS: Record<string, string> = { i: "", me: "私", you: "", we: "私たち", he: "彼", she: "彼女", they: "彼ら" };
const POSS: Record<string, string> = { my: "私の", your: "", his: "彼の", her: "彼女の", our: "私たちの", their: "彼らの" };
const TIMES = new Set("今日 明日 昨日 今 朝 今朝 午後 夜 今晩 毎晩 毎日 毎朝 週末 今週 来週 先週 来月 先月 今年 来年 去年 月曜日 火曜日 水曜日 木曜日 金曜日 土曜日 日曜日 春 夏 秋 冬".split(" "));
const TIME_NI = /(曜日|^(春|夏|秋|冬))$/;
const ADVERBS = new Set("いつも よく 時々 すぐ まだ もう また とても 本当に 少し たくさん もっと ゆっくり 早く 最近 多分 一緒に 一番 初めて 一人".split(" "));
const PEOPLE = new Set("私 私たち あなた 彼 彼女 彼ら みんな 人 友達 家族 母 父 両親 兄 弟 姉 妹 夫 妻 子供 男 女 先生 学生 医者 猫 犬 鳥 動物".split(" "));
const TRANSPORT = new Set(["電車", "新幹線", "地下鉄", "バス", "車", "自転車", "飛行機", "タクシー"]);
const DRINKS = new Set("水 お茶 コーヒー 牛乳 ジュース ビール お酒 ワイン".split(" "));

// Suru verbs: english forms -> dictionary noun
const SURU: Record<string, string[]> = {
  勉強: ["study", "studied", "studying", "studies"], 練習: ["practice", "practise", "practiced", "practicing"],
  旅行: ["travel", "traveled", "travelled", "traveling", "travelling"], 買い物: ["shop", "shopped", "shopping", "go shopping", "went shopping"],
  料理: ["cook", "cooked", "cooking"], 散歩: ["take a walk", "took a walk", "go for a walk", "went for a walk"],
  運動: ["exercise", "exercised", "exercising"], 掃除: ["clean", "cleaned", "cleaning"], 
  電話: ["call", "called", "calling"], 準備: ["prepare", "prepared"], 説明: ["explain", "explained"], 予約: ["reserve", "reserved"],
  復習: ["review", "reviewed", "reviewing"], 運転: ["drive", "drove", "driving"],
};
const PAST = new Set("went came ate drank saw watched heard listened spoke talked said wrote bought used made waited met played worked learned learnt taught understood thought slept rested lived walked ran swam rode arrived opened closed started began gave received got helped sang danced found chose sent continued enjoyed borrowed sold paid showed studied practiced traveled travelled shopped cooked exercised cleaned called prepared explained reviewed drove fell did was were had".split(" "));

type Verb = { word: string; cls: VerbClass; canon: string; entry: Entry };
let EN: { nouns: Map<string, Entry>; verbs: Map<string, Verb>; adjs: Map<string, Entry>; advs: Map<string, Entry>; times: Map<string, Entry> } | null = null;

function ingOf(v: string) {
  if (/^(run|swim|get|shop|stop|begin|sit|put|forget)$/.test(v)) return v + v.slice(-1) + "ing";
  return (v.endsWith("e") ? v.slice(0, -1) : v) + "ing";
}
function edOf(v: string) {
  return v.endsWith("e") ? v + "d" : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + "ied" : v + "ed";
}
function sOf(v: string) {
  return /(s|sh|ch|o|x)$/.test(v) ? v + "es" : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + "ies" : v + "s";
}
function inflections(base: string): string[] {
  const [h, ...rest] = base.split(" ");
  const tail = rest.length ? " " + rest.join(" ") : "";
  const ed = edOf(h);
  PAST.add(ed + tail);
  return [base, ingOf(h) + tail, ed + tail, sOf(h) + tail];
}

function index() {
  if (EN) return EN;
  const ix = { nouns: new Map<string, Entry>(), verbs: new Map<string, Verb>(), adjs: new Map<string, Entry>(), advs: new Map<string, Entry>(), times: new Map<string, Entry>() };
  const setV = (k: string, v: Verb) => { if (!ix.verbs.has(k)) ix.verbs.set(k, v); };
  for (const [k, forms] of Object.entries(SURU)) {
    const v: Verb = { word: k + "する", cls: "S", canon: k + "する", entry: U(k) };
    for (const f of [...forms, ...inflections(forms[0])]) setV(f, v);
  }
  for (const e of coreLexicon().entries.values()) {
    if (e.canon || e.cls === "e" || e.cls === "f" || e.cls === "c") continue;
    for (const a of e.aliases) {
      if (isVerbClass(e.cls)) {
        const v: Verb = { word: e.word, cls: e.cls, canon: e.word, entry: e };
        for (const f of PAST.has(a) || a.endsWith("ing") ? [a] : inflections(a)) setV(f, v);
        continue;
      }
      const target = TIMES.has(e.word) ? ix.times
        : ADVERBS.has(e.word) ? ix.advs
        : e.cls === "i" || e.cls === "x" || e.cls === "j" ? ix.adjs
        : ix.nouns;
      if (e.cls === "d" && target === ix.nouns) continue;
      if (!target.has(a)) target.set(a, e);
    }
  }
  for (const k of ["like", "liked", "likes", "love", "dislike", "hate"]) ix.adjs.delete(k);
  for (const k of ["i", "me", "you", "we", "us", "he", "him", "she", "her", "they", "them", "on", "under", "what kind of", "watch", "close", "this", "that"]) ix.nouns.delete(k);
  ix.adjs.delete("many"); ix.adjs.delete("close"); ix.adjs.delete("little");
  for (const k of ["get", "gets", "getting", "got"]) ix.verbs.delete(k);
  const addV = (forms: string[], w: string) => { const e = U(w); for (const f of forms) ix.verbs.set(f, { word: w, cls: e.cls as VerbClass, canon: w, entry: e }); };
  addV(["find", "finding", "found", "finds"], "見つける");
  addV(["say", "saying", "said", "says"], "言う");
  addV(["get up", "got up", "wake up", "woke up", "waking up"], "起きる");
  addV(["go out", "went out", "going out"], "出かける");
  addV(["go back", "went back", "going back", "return", "returned", "come back", "came back"], "帰る");
  addV(["visit", "visited", "visiting"], "行く");
  addV(["do", "doing"], "する");
  addV(["listen to", "listening to", "listened to", "listens to"], "聞く");
  addV(["look at", "looking at", "looked at", "looks at"], "見る");
  addV(["wait for", "waiting for", "waited for"], "待つ");
  addV(["look for", "looking for", "looked for"], "探す");
  addV(["talk to", "talked to", "speak to", "spoke to", "talking to", "talk with", "speak with"], "話す");
  addV(["hang out", "hanging out", "hung out"], "遊ぶ");
  addV(["forgot", "forgetting", "forget", "forgets"], "忘れる");
  addV(["go to bed", "went to bed"], "寝る");
  ["got up", "woke up", "went out", "went back", "came back", "went to bed", "listened to", "looked at", "waited for", "looked for", "talked to", "spoke to", "hung out", "forgot"].forEach((p) => PAST.add(p));
  const n = (k: string, w: string) => ix.nouns.set(k, U(w));
  n("city", "町"); n("night city", "")
  n("films", "映画");
  ix.nouns.set("food", U("食べ物"));
  ix.times.set("in the morning", U("朝")); ix.times.set("at night", U("夜")); ix.times.set("in the afternoon", U("午後"));
  ix.advs.set("a lot of", U("たくさん")); ix.advs.set("lots of", U("たくさん")); ix.advs.set("so", U("とても"));
  ix.advs.delete("most");
  ix.adjs.set("okay", U("大丈夫")); ix.adjs.set("ok", U("大丈夫"));
  return (EN = ix);
}

/* ---------------- compositional English → Japanese ---------------- */
type Noun = { ja: string; canon: string; src: string; e?: Entry };

function normEn(s: string) {
  return s.toLowerCase().replace(/[’]/g, "'").replace(/[.,!?;:]+/g, " ")
    .replace(/\bi'm\b/g, "i am").replace(/\bim\b/g, "i am").replace(/\bwanna\b/g, "want to").replace(/\bgonna\b/g, "going to")
    .replace(/\bdont\b/g, "don't").replace(/\bdidnt\b/g, "didn't").replace(/\bdoesnt\b/g, "doesn't").replace(/\bcant\b/g, "can't")
    .replace(/\bcan ?not\b/g, "can't")
    .replace(/\bwon't\b/g, "will not").replace(/\b(\w+)'ll\b/g, "$1 will").replace(/\b(\w+)'re\b/g, "$1 are")
    .replace(/\b(he|she|it|that|where|what|who|today)'s\b/g, "$1 is").replace(/\bi've\b/g, "i have").replace(/\b(\w+)'d\b/g, "$1 would").replace(/\bthe movies\b/g, "the cinema")
    .replace(/\s+/g, " ").trim();
}

const FEELINGS: Record<string, { now: string; past: string; r: string }> = {
  tired: { now: "疲れました", past: "疲れていました", r: "tsukaremashita" },
  hungry: { now: "お腹がすきました", past: "お腹がすいていました", r: "onaka ga sukimashita" },
  thirsty: { now: "のどが渇きました", past: "のどが渇いていました", r: "nodo ga kawakimashita" },
};

type Tok = { raw: string; ja?: Entry };

function look<T>(map: Map<string, T>, w: string[], i: number): { v: T; n: number; src: string } | null {
  for (let n = Math.min(3, w.length - i); n >= 1; n--) {
    const src = w.slice(i, i + n).join(" ");
    const v = map.get(src);
    if (v) return { v, n, src };
  }
  return null;
}

/** Japanese words inside English input are swapped for markers so one parser handles both. */
class Parser {
  w: string[];
  marks = new Map<string, Entry>();
  issues: RewriteIssue[] = [];
  constructor(tokens: Tok[]) {
    this.w = tokens.map((t, i) => {
      if (!t.ja) return t.raw;
      const k = `§${i}`;
      this.marks.set(k, t.ja);
      return k;
    });
  }
  tip(src: string, e: Entry) {
    if (!src.startsWith("§")) this.issues.push(vocab(src, e));
  }
  mark(i: number) { return this.marks.get(this.w[i]); }
}

const kindOf = (e: Entry) => {
  const c = canonOf(e);
  if (TIMES.has(c)) return "t";
  if (ADVERBS.has(c)) return "d";
  if (isVerbClass(e.cls)) return "v";
  if (/^(i|x|j)$/.test(e.cls)) return "a";
  return "n";
};

function getNoun(p: Parser, i: number): { v: Entry; n: number; src: string } | null {
  const m = p.mark(i);
  if (m) return kindOf(m) === "n" ? { v: m, n: 1, src: p.w[i] } : null;
  return look(index().nouns, p.w, i);
}
function getAdj(p: Parser, i: number) {
  const m = p.mark(i);
  if (m) return kindOf(m) === "a" ? { v: m, n: 1, src: p.w[i] } : null;
  return look(index().adjs, p.w, i);
}
function getTime(p: Parser, i: number): ReturnType<typeof getAdj> {
  const m = p.mark(i);
  if (m) return kindOf(m) === "t" ? { v: m, n: 1, src: p.w[i] } : null;
  const lead = p.w[i];
  const direct = look(index().times, p.w, i);
  if (direct) return direct;
  if (/^(on|this|the|in)$/.test(lead)) {
    const j = p.w[i + 1] === "the" ? i + 2 : i + 1;
    const hit = look(index().times, p.w, j) || (p.mark(j) ? getTime(p, j) : null);
    if (hit && (lead !== "this" || /^(週末|午後|春|夏|秋|冬)$/.test(hit.v.word))) return { ...hit, n: hit.n + (j - i) };
    if (lead === "this" && /^(week|year)$/.test(p.w[i + 1] || "")) return { v: U(p.w[i + 1] === "week" ? "今週" : "今年"), n: 2, src: `this ${p.w[i + 1]}` };
  }
  return null;
}
function getAdv(p: Parser, i: number) {
  const m = p.mark(i);
  if (m) return kindOf(m) === "d" ? { v: m, n: 1, src: p.w[i] } : null;
  return look(index().advs, p.w, i);
}
function getVerb(p: Parser, i: number): { v: Verb; n: number; src: string } | null {
  const m = p.mark(i);
  if (m) return isVerbClass(m.cls) ? { v: { word: canonOf(m), cls: m.cls, canon: canonOf(m), entry: m }, n: 1, src: p.w[i] } : null;
  return look(index().verbs, p.w, i);
}

function nounPhrase(p: Parser, i: number): { v: Noun; n: number } | null {
  const start = i;
  let pre = "";
  let mine = false;
  const w = p.w;
  if (/^(the|a|an|some)$/.test(w[i] || "")) i++;
  if (POSS[w[i]] !== undefined) {
    const poss = POSS[w[i]];
    const nx = getNoun(p, i + 1);
    mine = w[i] === "my";
    pre = nx && /^(母|父|兄|姉|弟|妹|両親|家族|夫|妻|友達)$/.test(canonOf(nx.v)) && mine ? "" : poss;
    i++;
  } else if ((w[i] === "this" || w[i] === "that") && (getNoun(p, i + 1) || getAdj(p, i + 1))) {
    pre = w[i] === "this" ? "この" : "その";
    i++;
  } else if (w[i] === "this" || w[i] === "that") {
    const e = U(w[i] === "this" ? "これ" : "それ");
    return { v: { ja: e.word, canon: e.word, src: w[i], e }, n: 1 };
  }
  const adj = getAdj(p, i);
  if (adj && getNoun(p, i + adj.n)) {
    p.tip(adj.src, adj.v);
    pre += canonOf(adj.v) + (adj.v.cls === "j" ? "な" : "");
    if (adj.v.cls === "j") p.issues.push(gram("naadj", adj.src.startsWith("§") ? canonOf(adj.v) : adj.src, canonOf(adj.v) + "な"));
    i += adj.n;
  }
  if (w[i] === "it") return { v: { ja: "それ", canon: "それ", src: "it" }, n: i + 1 - start };
  if (/^(me|you|him|her|us|them)$/.test(w[i] || "") && i === start) {
    const c = w[i] === "you" ? "あなた" : SUBJECTS[w[i]];
    return { v: { ja: c, canon: c, src: w[i] }, n: 1 };
  }
  const hit = getNoun(p, i);
  if (!hit) return null;
  let canon = canonOf(hit.v);
  // "my father" → 父, but "your father" → お父さん.
  if (w[start] === "your") {
    const resp: Record<string, string> = { 母: "お母さん", 父: "お父さん" };
    if (resp[canon]) canon = resp[canon];
  }
  p.tip(hit.src, hit.v);
  i += hit.n;
  let ja = pre + canon;
  if (w[i] === "and") {
    const more = nounPhrase(p, i + 1);
    if (more) { ja += "と" + more.v.ja; i += 1 + more.n; }
  }
  return { v: { ja, canon, src: hit.src, e: hit.v }, n: i - start };
}

function adjPredicate(e: Entry, past: boolean, neg: boolean) {
  const a = canonOf(e);
  if (e.cls === "j") return a + (neg ? (past ? "じゃありませんでした" : "じゃありません") : past ? "でした" : "です");
  const h = a === "いい" ? "よ" : a.slice(0, -1);
  if (neg) return h + (past ? "くなかったです" : "くないです");
  return past ? h + "かったです" : a + "です";
}

const subjectWord = (s?: string) => /^(i|you|we|he|she|they)$/.test(s || "");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function translateEnglish(tokens: Tok[], english: string, question: boolean): Built | null {
  const p = new Parser(tokens);
  const w = p.w;
  const time: string[] = [];
  const adv: string[] = [];
  const rules: RewriteIssue[] = [];
  const has = (...xs: string[]) => rules.some((r) => xs.some((x) => r.explanation === rule(x).note));
  const addRule = (id: string, o: string, s: string) => { if (!has(id)) rules.push(gram(id, o.startsWith("§") ? canonOf(p.marks.get(o)!) : o, s)); };
  const done = (body: string, subj = "", tail = ""): Built => {
    const tm = time.join("");
    const sep = !tm || tm.endsWith("に") || tm === "いつ" ? ""
      : !subj && tm !== "毎日" && tm !== "今" ? "は"
      : (tm + subj + body).length > 10 ? "、" : "";
    const t = tm + sep;
    const q = question || tail === "?";
    const ja = `${t}${subj}${body}${q ? "か" : ""}。`;
    return { ja, en: cap(english) + (q ? "?" : ""), issues: [...p.issues, ...rules] };
  };
  const takeTime = (i: number) => {
    const t = getTime(p, i);
    if (!t) return 0;
    const c = canonOf(t.v);
    time.push(c + (TIME_NI.test(c) ? "に" : ""));
    p.tip(t.src, t.v);
    return t.n;
  };
  let i = 0;
  const at = (k = 0) => w[i + k] || "";
  const src = (s: string) => (s.startsWith("§") ? canonOf(p.marks.get(s)!) : s);

  // Pull trailing times and adverbs off the end so the rest parses cleanly.
  let please = false;
  const pull = () => {
    for (let changed = true; changed; ) {
      changed = false;
      for (let n = 1; n <= 3 && n <= w.length - 1; n++) {
        const k = w.length - n;
        const prevW = w[k - 1];
        if (/^(is|was|are|were|to|for)$/.test(prevW)) continue;
        const t = getTime(p, k);
        if (t && t.n === n) { takeTime(k); w.splice(k); changed = true; break; }
        if (w[k] === "please" && n === 1) { please = true; w.splice(k); changed = true; break; }
      }
    }
  };
  pull();
  if (at() === "please") { please = true; i++; }
  for (let n = takeTime(i); n; n = takeTime(i)) i = i + n;

  // Wh-questions first.
  const wh = { where: "どこ", what: "何", who: "誰", when: "いつ", why: "なぜ", how: "どう" }[at()];
  if (wh && /^(is|are|was|were)$/.test(at(1))) {
    const past = at(1).startsWith("w");
    const np = nounPhrase(p, i + 2);
    if (np && i + 2 + np.n === w.length) {
      addRule("q", w.slice(i, i + 2).join(" "), `${wh}${past ? "でした" : "です"}か`);
      return done(`${np.v.ja}は${wh}${past ? "でした" : "です"}`, "", "?");
    }
  }
  if (at() === "how" && at(1) === "much" && /^(is|are)$/.test(at(2))) {
    const np = nounPhrase(p, i + 3);
    if (np && i + 3 + np.n === w.length) {
      p.tip("how much", U("いくら"));
      addRule("q", "how much is", "いくらですか");
      return done(`${np.v.ja}はいくらです`, "", "?");
    }
  }

  // Question inversion: do you like / can you / are you
  let inv = "";
  let qi = i;
  let whq = "";
  if (wh && /^(do|does|did|are|is|was|were|will|can|should)$/.test(at(1))) { whq = wh; qi++; question = true; if (U(wh)) p.tip(at(), U(wh)); }
  if (/^(do|does|did|are|is|am|was|were|will|can|should)$/.test(w[qi] || "") && (question || subjectWord(w[qi + 1]) || w[qi + 1] === "it")) {
    inv = w[qi];
    question = true;
    w.splice(qi, 1);
    if (whq) w.splice(i, 1);

  } else if (whq) return null;

  // Subject
  let subj = "";
  let subjCanon = "私";
  let explicit = false;
  if (subjectWord(at())) {
    explicit = true;
    subjCanon = at() === "i" ? "私" : at() === "you" ? "あなた" : SUBJECTS[at()];
    subj = SUBJECTS[at()] ? SUBJECTS[at()] + "は" : "";
    i++;
  } else if (p.mark(i) && /^(私|僕|私たち|彼|彼女)$/.test(canonOf(p.mark(i)!))) {
    explicit = true;
    subjCanon = canonOf(p.mark(i)!);
    subj = subjCanon + "は";
    i++;
  } else if (at() === "it" || at() === "there") {
    subjCanon = at();
    explicit = true;
    i++;
  } else {
    const saved = p.issues.length;
    const np = /^(let's|lets)$/.test(at()) ? null : nounPhrase(p, i);
    if (np && i + np.n < w.length && !getNoun(p, i + np.n)) {
      explicit = true;
      subjCanon = np.v.canon;
      subj = np.v.ja + "は";
      i += np.n;
    } else {
      p.issues.length = saved;
      if (np && i + np.n === w.length) {
        if (np.v.e) p.tip(np.v.src, np.v.e);
        if (please) { addRule("req", "please", `${np.v.ja}をください`); return done(`${np.v.ja}をください`); }
        return { ja: np.v.ja, en: cap(english), issues: p.issues };
      }
    }
  }

  // Auxiliaries & mood
  const o = { past: false, neg: false, want: false, can: false, prog: false, lets: false, please: false };
  let copula = "";
  let mood = "";
  const applyAux = (a: string) => {
    if (a === "did" || a === "was" || a === "were") o.past = true;
    if (a === "can") o.can = true;
    if (a === "should") o.lets = true;
    if (/^(am|is|are|was|were)$/.test(a)) copula = a;
    if (/^(don't|doesn't|didn't|won't)$/.test(a)) { o.neg = true; if (a === "didn't") o.past = true; }
    if (/^(can't|couldn't)$/.test(a)) { o.can = o.neg = true; if (a === "couldn't") o.past = true; }
    if (/^(isn't|aren't|wasn't|weren't)$/.test(a)) { o.neg = true; copula = "is"; if (a.startsWith("w")) o.past = true; }
  };
  if (inv) applyAux(inv);
  const loop = () => {
    for (;;) {
      const a = at();
      if (/^(am|is|are|was|were|do|does|did|will|can|can't|couldn't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't|just|also)$/.test(a) && !(a === "do" && inv && !getVerb(p, i + 1))) { applyAux(a); i++; continue; }
      if (a === "not" || a === "never") { o.neg = true; i++; continue; }
      if (/^(let's|lets)$/.test(a)) { o.lets = true; i++; continue; }
      if ((a === "going" && at(1) === "to" && getVerb(p, i + 2))) { copula = ""; i += 2; continue; }
      if (/^(want|wants|wanted|need|needs|needed)$/.test(a) || (a === "would" && at(1) === "like")) {
        const n = a === "would" ? 2 : 1;
        mood = w.slice(i, i + n).join(" ");
        if (a === "wanted" || a === "needed") o.past = true;
        o.want = true; i += n; continue;
      }
      if (o.want && a === "to") { mood += " to"; i++; continue; }
      const ad = getAdv(p, i);
      if (ad && getVerb(p, i + ad.n)) { adv.push(canonOf(ad.v)); p.tip(ad.src, ad.v); i += ad.n; continue; }
      if (/^(like|likes|liked|love|loves|loved|enjoy|enjoyed|enjoys)$/.test(a) && !o.want) {
        const k = at(1) === "to" ? i + 2 : i + 1;
        const v = getVerb(p, k);
        if (v && (at(1) === "to" || at(1).includes("ing"))) {
          likeAct = /^(love)/.test(a) ? "大好き" : "好き"; likeSrc = a;
          i++;
          o.past = false; likedVerb = true; continue;
        }
      }
      return;
    }
  };
  let likeAct = "";
  let likeSrc = "";
  let likedVerb = false;
  loop();

  // Copula sentences
  if (copula) {
    const extra: string[] = [];
    for (let ad = getAdv(p, i); ad; ad = getAdv(p, i)) { extra.push(canonOf(ad.v)); p.tip(ad.src, ad.v); i += ad.n; }
    const ex = extra.join("");
    if (whq === "どこ" && i === w.length) {
      addRule("q", "where", "どこ");
      return done("どこ" + (o.past ? "でした" : "です"), subj || subjCanon + "は");
    }
    if (whq === "どう" && i === w.length) return done("どう" + (o.past ? "でした" : "です"), subj || (subjCanon === "あなた" ? "" : subjCanon + "は"));
    const feel = Object.prototype.hasOwnProperty.call(FEELINGS, at()) ? FEELINGS[at()] : undefined;
    if (feel && i + 1 === w.length) {
      if (o.neg) return null;
      p.issues.push({ type: "vocabulary", original: at(), suggestion: feel.now, explanation: `“I'm ${at()}” is usually said ${feel.now} (${feel.r}).` });
      return done(ex + (o.past ? feel.past : feel.now), subj);
    }
    const adj = getAdj(p, i);
    if (adj && i + adj.n === w.length) {
      p.tip(adj.src, adj.v);
      const pred = adjPredicate(adj.v, o.past, o.neg);
      if (adj.v.cls !== "j" && !o.past && !o.neg) {
        rules.push({ type: "grammar", original: src(adj.src), suggestion: pred, explanation: `${canonOf(adj.v)} is an i-adjective. Add です after it to be polite; the adjective itself carries tense.` });
      } else addRule(adj.v.cls === "j" ? "naadj" : "iadj", src(adj.src), pred);
      // "Today is hot" → 今日は暑いです
      let s = subj;
      if (subjCanon === "it" && time.length) s = time.splice(0).join("").replace(/に$/, "") + "は";
      return done(ex + pred, s);
    }
    if (subjCanon === "there") {
      const np = nounPhrase(p, i);
      if (np) {
        i += np.n;
        let loc = "";
        if (/^(in|at|near)$/.test(at())) {
          const near = at() === "near";
          const l = nounPhrase(p, i + 1);
          if (!l) return null;
          loc = l.v.ja + (near ? "の近く" : "") + "に";
          i += 1 + l.n;
        }
        if (i !== w.length) return null;
        const v = polite(PEOPLE.has(np.v.canon) ? "いる" : "ある", PEOPLE.has(np.v.canon) ? "1" : "a", o);
        addRule("exist", "there is", `${np.v.ja}が${v}`);
        return done(`${loc}${np.v.ja}が${v}`);
      }
    }
    if (/^(in|at|inside)$/.test(at())) {
      const np = nounPhrase(p, i + 1);
      if (np && i + 1 + np.n === w.length) {
        const live = PEOPLE.has(subjCanon);
        const v = polite(live ? "いる" : "ある", live ? "1" : "a", o);
        addRule("exist", `${copula} ${at()}`, `${np.v.ja}に${v}`);
        return done(`${np.v.ja}に${v}`, subj);
      }
      return null;
    }
    if (at() === "from") {
      const np = nounPhrase(p, i + 1);
      if (np && i + 1 + np.n === w.length) {
        p.issues.push(vocab("from", "から来ました", "kara kimashita"));
        addRule("copula", "I am", "私は");
        return done(`${np.v.ja}から来ました`, subj || (subjCanon === "私" ? "私は" : ""));
      }
      return null;
    }
    if (!getVerb(p, i) || getNoun(p, i)) {
      const np = nounPhrase(p, i);
      if (np && i + np.n === w.length) {
        const end = o.neg ? (o.past ? "じゃありませんでした" : "じゃありません") : o.past ? "でした" : "です";
        const s = subj || (subjCanon === "私" ? "私は" : "");
        if (s) addRule("copula", copula, `${s}${np.v.ja}${end}`);
        return done(np.v.ja + end, s);
      }
    }
    if (getVerb(p, i)) o.prog = true;
    else return null;
  }

  // Standalone adjective
  if (!explicit) {
    const adj = getAdj(p, i);
    if (adj && i + adj.n === w.length && !getVerb(p, i)) {
      p.tip(adj.src, adj.v);
      return { ja: canonOf(adj.v), en: cap(english), issues: p.issues };
    }
  }

  // ほしい
  if (o.want && !getVerb(p, i) && at() !== "have") {
    if (/^(some|more)$/.test(at())) i++;
    const np = nounPhrase(p, i);
    if (np && i + np.n === w.length) {
      const pred = adjPredicate(U("ほしい"), o.past, o.neg);
      addRule("hoshii", mood, `${np.v.ja}が${pred}`);
      return done(`${np.v.ja}が${pred}`, subj);
    }
  }

  // Like / love / have
  const head = at();
  if (!likeAct && /^(like|likes|liked|love|loves|loved|hate|hates|hated|dislike|dislikes)$/.test(head)) {
    const e = U(/^(hate|dislike)/.test(head) ? "嫌い" : /^love/.test(head) ? "大好き" : "好き");
    p.tip(head, e);
    i++;
    let obj = "";
    if (whq === "何" || whq === "誰") obj = whq;
    else {
      const np = nounPhrase(p, i);
      if (!np) return null;
      obj = np.v.ja; i += np.n;
    }
    let ex = "";
    for (let ad = getAdv(p, i); ad; ad = getAdv(p, i)) { ex += canonOf(ad.v) === "たくさん" ? "とても" : canonOf(ad.v); p.tip(ad.src, ad.v); i += ad.n; }
    if (i !== w.length) return null;
    const pred = adjPredicate(e, o.past || head.endsWith("ed"), o.neg);
    addRule("like", head, `${obj}が${pred}`);
    return done(`${obj}が${ex}${pred}`, subj);
  }
  if (/^(have|has|had)$/.test(head)) {
    i++;
    if (head === "had") o.past = true;
    if (at() === "got") i++;
    if (at() === "no") { o.neg = true; i++; }
    if (at() === "any") i++;
    const np = nounPhrase(p, i);
    if (!np || i + np.n !== w.length) return null;
    if (o.want) { addRule("hoshii", mood, `${np.v.ja}がほしいです`); return done(`${np.v.ja}が${adjPredicate(U("ほしい"), o.past, o.neg)}`, subj); }
    if (DRINKS.has(np.v.canon) || /^(昼ご飯|朝ごはん|晩ごはん|寿司|ラーメン|ピザ)$/.test(np.v.canon)) {
      const drink = DRINKS.has(np.v.canon);
      const v = polite(drink ? "飲む" : "食べる", drink ? "5" : "1", o);
      addRule("obj", head, `${np.v.ja}を${v}`);
      return done(`${np.v.ja}を${v}`, subj);
    }
    const live = PEOPLE.has(np.v.canon);
    const v = polite(live ? "いる" : "ある", live ? "1" : "a", o);
    addRule("exist", head, `${np.v.ja}が${v}`);
    return done(`${np.v.ja}が${v}`, subj);
  }

  const vb = getVerb(p, i);
  if (!vb) return null;
  let verb = vb.v;
  if (PAST.has(vb.src) && !likedVerb) o.past = true;
  if (vb.src === "read" && time.some((t) => /昨|先|去/.test(t))) o.past = true;
  if (!explicit && !o.lets && !o.want && !whq && (please || vb.src.startsWith("wait"))) o.please = true;
  if (verb.cls === "S" && verb.entry.cls === "v") {
    if (!vb.src.startsWith("§")) p.issues.push({ type: "vocabulary", original: vb.src, suggestion: verb.word, explanation: `${verb.word} (${toRomaji(verb.entry.reading)} suru) means “to ${SURU[verb.entry.word][0]}”.` });
  } else if (verb.canon !== "する") p.tip(vb.src, verb.entry);
  i += vb.n;

  const parts: string[] = [];
  let obj = "";
  let dest = "";
  const motion = /^(行く|来る|帰る|出かける|着く)$/.test(verb.canon);
  if (whq) {
    if (whq === "何") obj = "何を";
    else if (whq === "誰") parts.push(verb.canon === "会う" ? "誰に" : "誰と");
    else if (whq === "どこ") { if (motion || verb.canon === "住む") dest = "どこに"; else parts.push("どこで"); }
    else if (whq === "いつ") time.push("いつ");
    else parts.push(whq);
  }
  if (/^(talk|speak|spoke|talking) (to|with)$/.test(vb.src.replace(/talked/, "talk"))) {
    const np = nounPhrase(p, i);
    if (!np) return null;
    parts.push(np.v.ja + "と"); i += np.n;
  }
  while (i < w.length) {
    const a = at();
    const t = takeTime(i);
    if (t) { i += t; continue; }
    const ad = getAdv(p, i);
    if (ad) { adv.push(canonOf(ad.v)); p.tip(ad.src, ad.v); i += ad.n; continue; }
    if (a === "with" || a === "by" || a === "in" || a === "at" || a === "on" || a === "to" || a === "from" || a === "near") {
      const np = nounPhrase(p, i + 1);
      if (!np) return null;
      const n = np.v;
      i += 1 + np.n;
      if (a === "with") { parts.push(n.ja + "と"); addRule("with", `with ${src(n.src)}`, n.ja + "と"); }
      else if (a === "from") parts.push(n.ja + "から");
      else if (a === "by" || TRANSPORT.has(n.canon) && a !== "to") { parts.push(n.ja + "で"); addRule("place", `${a} ${src(n.src)}`, n.ja + "で"); }
      else if (a === "to" || (a === "at" && verb.canon === "着く") || verb.canon === "住む") {
        if (!motion && verb.canon !== "住む" && verb.canon !== "歩く" && verb.canon !== "走る" && verb.canon !== "旅行する" && verb.canon !== "泳ぐ") return null;
        dest = n.ja + "に";
        addRule(verb.canon === "住む" ? "prog" : "dest", `${a} ${src(n.src)}`, n.ja + "に");
      } else {
        parts.push(n.ja + (a === "near" ? "の近く" : "") + "で");
        addRule("place", `${a} ${src(n.src)}`, n.ja + "で");
      }
      continue;
    }
    let k = i;
    if (a === "any") k++;
    const np = obj ? null : nounPhrase(p, k);
    if (!np) return null;
    i = k + np.n;
    const n = np.v;
    if (motion) {
      if (n.canon === "家" && verb.canon !== "来る") {
        if (verb.canon === "行く") verb = { word: "帰る", cls: "5", canon: "帰る", entry: U("帰る") };
        p.issues = p.issues.filter((x) => x.suggestion !== "家" && x.suggestion !== "行く");
        p.tip("go home", U("帰る"));
        dest = "家に";
      } else dest = n.ja + "に";
      addRule("dest", src(n.src), dest);
      continue;
    }
    const particle = verb.canon === "乗る" || verb.canon === "会う" || verb.canon === "電話する" ? "に"
      : verb.canon === "わかる" || o.can ? "が" : "を";
    if (verb.canon === "遊ぶ") {
      parts.push(n.ja + "を");
      verb = { word: "する", cls: "S", canon: "する", entry: U("する") };
      p.issues = p.issues.filter((x) => x.suggestion !== "遊ぶ");
      p.tip(vb.src, U("する"));
      continue;
    }
    if (verb.canon === "住む" || verb.canon === "寝る" || verb.canon === "歩く") return null;
    obj = n.ja + particle;
  }
  if (verb.canon === "住む" || verb.canon === "知る") o.prog = !o.want && !(verb.canon === "知る" && o.neg);
  if (o.can && o.want) o.can = false;
  // "I'm going to Tokyo tomorrow" is a plan, so Japanese uses the plain non-past.
  if (o.prog && motion && !o.past) o.prog = false;

  if (likeAct) {
    const body = parts.join("") + dest + adv.join("") + obj + verb.word;
    addRule("like", likeSrc, `${verb.word}のが${likeAct}`);
    return done(`${body}のが${likeAct}${o.neg ? "じゃありません" : "です"}`, subj);
  }
  const form = polite(verb.word, verb.cls, o);
  const vsrc = src(vb.src);
  if (o.want) rules.unshift(gram("want", mood, form));
  else if (o.lets) rules.unshift(gram("lets", inv || "let's", form));
  else if (o.please) rules.unshift(gram("req", "please " + vsrc, form));
  else if (o.can) rules.unshift(gram("can", (o.neg ? "can't " : "can ") + vsrc, form));
  else if (o.prog) { const k = rules.findIndex((r) => r.explanation === rule("prog").note); if (k >= 0) rules.splice(k, 1); rules.unshift(gram("prog", vsrc, form)); }
  else if (o.neg) rules.unshift(gram("neg", (o.past ? "didn't " : "don't ") + vsrc, form));
  else if (o.past) rules.unshift(gram("past", verb.canon === "帰る" && vsrc === "went" ? "went home" : vsrc, form));
  else if (obj.endsWith("を")) addRule("obj", vsrc, obj + form);
  else if (question) addRule("q", vsrc, form + "か");
  if (!rules.length) addRule("order", vsrc, parts.join("") + dest + obj + form);
  if (verb.canon === "する" && !obj && !parts.some((x) => x.endsWith("を"))) return null;
  return done(parts.join("") + dest + adv.join("") + obj + form, subj);
}


/* ---------------- romaji ---------------- */

const ROMAJI_FIXED: Record<string, string> = {
  wa: "は", ha: "は", wo: "を", o: "を", e: "へ", he: "へ", ga: "が", no: "の", ni: "に", de: "で", to: "と",
  mo: "も", ka: "か", ne: "ね", yo: "よ", ja: "じゃ", dewa: "では", desu: "です", deshita: "でした", desuka: "ですか",
  arigato: "ありがとう", arigatou: "ありがとう", ohayo: "おはよう", ohayou: "おはよう", sayonara: "さようなら",
  konnichiha: "こんにちは", konichiwa: "こんにちは", konbanha: "こんばんは", onegaishimasu: "お願いします",
  gomen: "ごめんなさい", ii: "いい", daijobu: "大丈夫", ogenki: "お元気", ogenkidesuka: "お元気ですか",
};

/** Words that clearly mark input as romaji. */
const ROMAJI_HINT = /^(wa|wo|desu|deshita|watashi|boku|arigatou?|konn?ichiwa|konbanwa|ohayou?|sumimasen|gomen(nasai)?|kudasai|onegaishimasu|janai|suki|daisuki|o?genki|oishii|nihon(go)?|nani|doko|dare|itsu|kore|sore|anata|tomodachi|hajimemashite|sayonara|itadakimasu|daijou?bu|sugoi|kawaii|tanoshii)$/;

const EN_STOP = new Set("the and with want is are was my what where am don't like".split(" "));

/** Short verbs whose hiragana forms are not indexed as aliases. */
const SHORT_VERBS: [RegExp, string][] = [
  [/^き(ま[すしせ]|たい|て|た$)/, "来$1"], [/^こない/, "来ない"], [/^くる$/, "来る"],
  [/^み(ま[すしせ]|た|て|る$|ない)/, "見$1"], [/^ね(ま[すしせ]|た|て|る$|ない)/, "寝$1"],
  [/^あい(ま[すしせ])/, "会い$1"], [/^かい(ま[すしせ])/, "買い$1"], [/^か(う$|って|った)/, "買$1"],
];

/** Hiragana spelling → the usual kanji spelling of a core word. */
function toKanji(text: string, lemma?: string, cls?: string): string {
  if (!lemma || !hasKanji(lemma) || hasKanji(text) || cls === "f") return text;
  const base = lemma.endsWith("する") ? lemma.slice(0, -2) : lemma;
  const e = coreLexicon().entries.get(base);
  if (!e || !/^[一-龠々]/.test(base)) return text;
  const tail = base.match(/[ぁ-ゖ]*$/)![0];
  const headKana = e.reading.slice(0, e.reading.length - tail.length);
  if (!text.startsWith(headKana)) return text;
  return base.slice(0, base.length - tail.length) + text.slice(headKana.length);
}

function romajiWord(word: string): string | null {
  if (Object.prototype.hasOwnProperty.call(ROMAJI_FIXED, word)) return ROMAJI_FIXED[word];
  const hit = entriesForRomaji(word)[0];
  if (hit) return hit.word;
  const kana = romajiToKana(word, { strict: true });
  if (!kana) return null;
  for (const [re, to] of SHORT_VERBS) if (re.test(kana)) return kana.replace(re, to);
  const toks = tokenizeJapanese(kana);
  if (toks.some((t) => t.cls === "unk")) return kana;
  return toks.map((t) => toKanji(t.text, t.lemma, t.cls)).join("");
}

function looksRomaji(words: string[]): boolean {
  if (!words.length || !words.every((w) => /^[a-zāīūēōâîûêô'-]+$/.test(w))) return false;
  const ix = index();
  const hints = words.filter((w) => ROMAJI_HINT.test(w) || /.{2,}(masu|mashita|masen|mashou?|desu|desuka)$/.test(w)).length;
  const english = words.filter((w) => subjectWord(w) || EN_STOP.has(w) || ix.verbs.has(w) || ix.adjs.has(w)).length;
  if (hints > 0 && hints >= english) return words.every((w) => romajiWord(w) !== null);
  if (words.length !== 1) return false;
  const [w] = words;
  return w.length >= 4 && !english && !ix.nouns.has(w) && !ix.times.has(w) && !ix.advs.has(w) && entriesForRomaji(w).length > 0;
}

function fromRomaji(text: string): string | null {
  const words = text.toLowerCase().replace(/[,.!?。？！]/g, " ").split(/\s+/).filter(Boolean);
  if (!looksRomaji(words)) return null;
  return words.map((w) => romajiWord(w)).join("") + (/[?？]$/.test(text.trim()) ? "？" : "。");
}

/* ---------------- grammar notes for correct Japanese ---------------- */

const OBSERVATIONS: [RegExp, string][] = [
  [/が(大)?(好き|嫌い)/, "like"],
  [/[いきしちにびみりぎべえけて]た(い|かった)(です)?/, "want"],
  [/が(ほしい|欲しい)/, "hoshii"],
  [/[てで](います|いました|いる|いた)/, "prog"],
  [/[^緒末曜時]に(行|来|帰)/, "dest"],
  [/ました/, "past"],
  [/(かった|くない)です/, "iadj"],
  [/(静か|きれい|綺麗|元気|有名|簡単|便利)(な|でした)/, "naadj"],
  [/(ましょう)/, "lets"],
  [/ください/, "req"],
  [/ません/, "neg"],
  [/が(あります|います|ある|いる)/, "exist"],
  [/で(食べ|飲|勉強|遊|働|話|行|買)/, "place"],
  [/(友達|家族|母|父)と/, "with"],
  [/を/, "obj"],
  [/は\S+(です|でした)/, "copula"],
  [/(です|ます)か/, "q"],
];

function observe(text: string): RewriteIssue[] {
  const out: RewriteIssue[] = [];
  const toks = tokenizeJapanese(text);
  for (const [re, id] of OBSERVATIONS) {
    const m = text.match(re);
    if (!m || m.index === undefined) continue;
    // Widen the match to whole words.
    let pos = 0;
    let snippet = "";
    const start = ["naadj", "lets", "past", "neg"].includes(id) ? m.index : Math.max(0, m.index - 1);
    const end = m.index + m[0].length;
    for (const t of toks) {
      const stop = pos + t.text.length;
      if (t.kind === "word" && stop > start && pos < end) snippet += t.text;
      else if (snippet) break;
      pos = stop;
    }
    if (!snippet) continue;
    out.push({ type: "grammar", original: snippet, suggestion: snippet, explanation: rule(id).note });
    if (out.length === 2) break;
  }
  return out;
}

/** Drop Latin leftovers from punctuation and close up spaces between Japanese characters. */
function tidy(text: string): string {
  const J = "[ぁ-ゖァ-ヺー一-龠々]";
  let s = text
    .replace(new RegExp(`(${J})\\s+(?=${J})`, "g"), "$1")
    .replace(new RegExp(`(${J})\\s*\\.`, "g"), "$1。")
    .replace(new RegExp(`(${J})\\s*,\\s*`, "g"), "$1、")
    .replace(/\s+/g, " ")
    .trim();
  if (new RegExp(`${J}$`).test(s)) s += "。";
  return s;
}

/* ---------------- sentence handling ---------------- */

type Chunk = { text: string; built: Built | null; complete: boolean; fixed: boolean };
const okChunk = (built: Built): Chunk => ({ text: built.ja, built, complete: true, fixed: false });

const latinWords = (s: string) => s.toLowerCase().match(/[a-zà-ÿāīūēōâîûêô0-9'-]+/g) || [];

function englishChunk(text: string, question: boolean): Chunk | null {
  const clean = normEn(text);
  const intent = text.trim().replace(/[.!?]+$/, "");
  if (!clean) return null;
  for (const [re, ja, en, issues] of PHRASES) if (re.test(clean)) return okChunk({ ja, en, issues });
  const name = text.trim().match(/^(?:[Mm]y name is|[Ii](?:'m| am)|[Cc]all me) ([A-Z][a-z]+)[.!]?$/);
  if (name && !getLookup(name[1].toLowerCase())) {
    return okChunk({ ja: `私の名前は${name[1]}です。`, en: intent, issues: [gram("copula", "my name is", "私の名前は〜です")] });
  }
  const romaji = fromRomaji(text);
  if (romaji && !getLookup(clean)) {
    const fixes: RewriteIssue[] = [];
    const ja = tidy(applyFixes(romaji, fixes)).replace(/(です|ます)か？$/, "$1か。");
    const issues: RewriteIssue[] = [
      { type: "spelling", original: text.trim(), suggestion: ja, explanation: "Written in Japanese script from your romaji." },
      ...fixes,
      ...(fixes.length ? [] : observe(ja)),
    ];
    return { text: ja, built: { ja, en: "", issues }, complete: true, fixed: true };
  }
  const built = translateEnglish(clean.split(" ").map((raw) => ({ raw })), intent, question);
  return built ? okChunk(built) : null;
}

function getLookup(w: string) {
  const ix = index();
  return ix.nouns.get(w) || ix.adjs.get(w) || ix.verbs.get(w) || ix.times.get(w) || (Object.prototype.hasOwnProperty.call(FEELINGS, w) ? w : undefined);
}

/** English → one Japanese word usable inside a Japanese frame. */
function inlineWord(raw: string): { ja: string; e?: Entry } | null {
  const w = raw.toLowerCase();
  const ix = index();
  if (ROMAJI_HINT.test(w) || /.{2,}(masu|mashita|masen)$/.test(w)) {
    const r = romajiWord(w);
    if (r) return { ja: r };
  }
  if (w === "i") return { ja: "私", e: U("私") };
  if (w === "you") return { ja: "あなた", e: U("あなた") };
  const e = ix.nouns.get(w) || ix.times.get(w) || ix.adjs.get(w) || ix.advs.get(w);
  if (e) return { ja: e.word, e };
  const v = ix.verbs.get(w);
  if (v) return { ja: PAST.has(w) ? verbForms(v.word, v.cls, false)[2][0] : v.word, e: v.canon === v.entry.word ? v.entry : undefined };
  return null;
}

function mixedChunk(text: string, question: boolean): Chunk {
  // 1. English frame around Japanese words, e.g. "I want to eat 寿司 with 友達".
  const toks: Tok[] = [];
  let frame = true;
  for (const t of tokenizeJapanese(text)) {
    if (t.kind === "word") {
      const key = (t.lemma || t.text).replace(/する$/, "") || "する";
      const e = coreLexicon().entries.get(coreLexicon().entries.has(t.lemma || "") ? t.lemma! : key);
      if (!e || e.cls === "f" || e.cls === "e") { frame = false; break; }
      toks.push(SURU[e.word] && t.lemma?.endsWith("する") ? { raw: SURU[e.word][0] } : { raw: t.text, ja: e });
    } else {
      for (const raw of normEn(t.text).split(" ").filter(Boolean)) toks.push({ raw });
    }
  }
  if (frame) {
    const built = translateEnglish(toks, text.trim().replace(/[.!?。？]+$/, ""), question);
    if (built) return okChunk(built);
  }
  // 2. Japanese frame with single English or romaji words.
  const issues: RewriteIssue[] = [];
  let complete = true;
  const swapped = text.replace(/(?:\b(?:the|a|an|some)\s+)?([A-Za-z][A-Za-z'-]*)/g, (whole, raw: string) => {
    const hit = inlineWord(raw);
    if (!hit) { complete = false; return whole; }
    issues.push(hit.e ? vocab(raw, hit.e) : { type: "vocabulary", original: raw, suggestion: hit.ja, explanation: `“${raw}” → ${hit.ja}.` });
    return hit.ja;
  });
  const before = issues.length;
  const ja = tidy(applyFixes(swapped, issues));
  return { text: ja, built: { ja, en: complete ? text.trim() : "", issues }, complete, fixed: issues.length > before };
}

function japaneseChunk(text: string): Chunk {
  const issues: RewriteIssue[] = [];
  let ja = applyFixes(text.trim(), issues);
  const fixed = issues.length > 0;
  ja = tidy(ja);
  if (!fixed) issues.push(...observe(ja));
  return { text: ja, built: { ja, en: "", issues }, complete: true, fixed };
}

/** Last resort: teach the words that were recognised, and keep the learner's sentence. */
function partial(text: string): RewriteIssue[] {
  const w = normEn(text).split(" ");
  const ix = index();
  const out: RewriteIssue[] = [];
  const seen = new Set<string>();
  const p = new Parser(w.map((raw) => ({ raw })));
  for (let i = 0; i < w.length && out.length < 5; i++) {
    const hit = look(ix.nouns, w, i) || look(ix.adjs, w, i) || getTime(p, i);
    const v = getVerb(p, i);
    const e = hit?.v || v?.v.entry;
    const src = hit?.src || v?.src || "";
    if (!e || seen.has(e.word) || /^(do|so|right|close|well|kind|who|what|how|when|why|where)$/.test(src)) continue;
    seen.add(e.word);
    out.push(vocab(src, e));
  }
  return out;
}

function capIssues(list: RewriteIssue[]): RewriteIssue[] {
  const seen = new Set<string>();
  const uniq = list.filter((i) => {
    const k = `${i.type}|${i.suggestion}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const g = uniq.filter((i) => i.type === "grammar").slice(0, 3);
  const o = uniq.filter((i) => i.type !== "grammar").slice(0, 3);
  return [...o, ...g];
}


function translateChunk(text: string): Chunk {
  const question = /[?？]\s*$/.test(text);
  const latin = /[A-Za-z]/.test(text);
  if (!latin) return hasJapanese(text) ? japaneseChunk(text) : { text, built: null, complete: false, fixed: false };
  if (hasJapanese(text)) return mixedChunk(text, question);
  const whole = englishChunk(text, question);
  if (whole) return whole;
  // "Hello, I want…" / "Today, I…"
  const lead = text.match(/^([^,]+),\s*(.+)$/);
  if (lead && !getLookup(normEn(lead[1]).replace(/^in the /, ""))) {
    const a = englishChunk(lead[1], false);
    const b = a && englishChunk(lead[2], question);
    if (a?.built && b?.built) {
      return okChunk({ ja: a.text + b.text, en: text.replace(/[.!?]+$/, ""), issues: [...a.built.issues, ...b.built.issues] });
    }
  }
  return { text: text.trim(), built: { ja: text.trim(), en: "", issues: partial(text) }, complete: false, fixed: false };
}

export function localJaRewrite(input: string): JaRewrite {
  const original = input.trim();
  const base = { original, source: "local-ai" as const, model: MODEL };
  if (!original) return { ...base, corrected: original, intent: "", issues: [], complete: false, fixed: false };

  let chunks: Chunk[];
  if (!/[A-Za-z]/.test(original)) chunks = [translateChunk(original)];
  else {
    const pieces = original.match(/[^.!?。！？\n]+[.!?。！？]*/g)?.map((x) => x.trim()).filter(Boolean) || [original];
    chunks = pieces.map(translateChunk);
  }
  const complete = chunks.every((c) => c.complete);
  const fixed = chunks.some((c) => c.fixed);
  const corrected = chunks.map((c) => c.text).join(complete ? "" : " ");
  const issues = capIssues(chunks.flatMap((c) => c.built?.issues || []));
  let intent = chunks.map((c) => c.built?.en || "").filter(Boolean).map((s) => (/[.?!]$/.test(s) ? s : `${s}.`)).join(" ");

  if (!intent) intent = JA_SUGGESTION_GLOSS[corrected] || JA_STARTER_GLOSS[corrected] || "";
  else if (complete && hasJapanese(intent)) {
    // Mixed input: put the Japanese words of the prompt into English too.
    const toks = tokenizeJapanese(intent);
    // Only for English sentences with a few Japanese words dropped in.
    if (toks.every((t) => t.kind !== "word" || (t.en && t.cls !== "f"))) {
      intent = toks.map((t) => (t.kind === "word" ? t.en!.split(" / ")[0].replace(/ ?\(.*\)/, "") : t.text)).join("");
    }
  }

  if (!complete) {
    issues.unshift({
      type: "other",
      original: "",
      suggestion: "",
      explanation: "The built-in translator couldn't rewrite this whole sentence. Try a shorter, simpler one such as “I want to eat sushi”, or sign in where the AI model is available.",
    });
  } else if (!issues.some((i) => i.type === "grammar" || i.type === "style")) {
    const extra = observe(corrected);
    if (extra.length) issues.push(...extra);
    else if (hasJapanese(original) && !/[A-Za-z]/.test(original)) {
      issues.push({ type: "style", original: "", suggestion: "", explanation: "No common mistakes found. " + rule("polite").note });
    } else if (/(ます|ました|ません|です|でした)か?。$/.test(corrected) && hasVerb(corrected)) {
      issues.push(gram("polite", latinSnippet(original), latinSnippet(corrected), "style"));
    }
  }
  return {
    ...base,
    corrected,
    intent: intent.replace(/\.$/, "").slice(0, 480),
    issues: issues.map((i) => ({ ...i, original: i.original.slice(0, 300), suggestion: i.suggestion.slice(0, 300) })),
    complete,
    fixed,
  };
}

function hasVerb(s: string) {
  return tokenizeJapanese(s).some((t) => isVerbClass(t.cls || ""));
}

function latinSnippet(s: string) {
  return s.length > 60 ? `${s.slice(0, 60)}…` : s;
}
