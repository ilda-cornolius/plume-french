/** Kana, romaji and furigana helpers. */

export const hasJapanese = (s: string) => /[\u3041-\u3096\u30a1-\u30fa\u30fc\u3400-\u9fff々]/.test(s);
export const hasKanji = (s: string) => /[\u3400-\u9fff々]/.test(s);
export const isKana = (s: string) => /^[\u3041-\u3096\u30a1-\u30faー]+$/.test(s);
export const isHiragana = (s: string) => /^[\u3041-\u3096ー]+$/.test(s);
export const isKatakana = (s: string) => /^[\u30a1-\u30faー]+$/.test(s);

export function toHiragana(s: string): string {
  return s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

const BASE: Record<string, string> = {};
const ROWS: [string, string][] = [
  ["あいうえお", "a i u e o"],
  ["かきくけこ", "ka ki ku ke ko"],
  ["がぎぐげご", "ga gi gu ge go"],
  ["さしすせそ", "sa shi su se so"],
  ["ざじずぜぞ", "za ji zu ze zo"],
  ["たちつてと", "ta chi tsu te to"],
  ["だぢづでど", "da ji zu de do"],
  ["なにぬねの", "na ni nu ne no"],
  ["はひふへほ", "ha hi fu he ho"],
  ["ばびぶべぼ", "ba bi bu be bo"],
  ["ぱぴぷぺぽ", "pa pi pu pe po"],
  ["まみむめも", "ma mi mu me mo"],
  ["やゆよ", "ya yu yo"],
  ["らりるれろ", "ra ri ru re ro"],
  ["わをんゔ", "wa o n vu"],
  ["ぁぃぅぇぉ", "a i u e o"],
  ["ゎ", "wa"],
];
for (const [k, r] of ROWS) {
  const parts = r.split(" ");
  [...k].forEach((c, i) => (BASE[c] = parts[i]));
}

const DIGRAPH: Record<string, string> = {};
for (const c of "きぎにひびぴみり") {
  const stem = BASE[c].slice(0, -1);
  DIGRAPH[c + "ゃ"] = stem + "ya";
  DIGRAPH[c + "ゅ"] = stem + "yu";
  DIGRAPH[c + "ょ"] = stem + "yo";
}
for (const [c, stem] of [["し", "sh"], ["ち", "ch"], ["じ", "j"], ["ぢ", "j"]]) {
  DIGRAPH[c + "ゃ"] = stem + "a";
  DIGRAPH[c + "ゅ"] = stem + "u";
  DIGRAPH[c + "ょ"] = stem + "o";
  DIGRAPH[c + "ぇ"] = stem + "e";
}
Object.assign(DIGRAPH, {
  ふぁ: "fa", ふぃ: "fi", ふぇ: "fe", ふぉ: "fo", ふゅ: "fyu",
  てぃ: "ti", でぃ: "di", とぅ: "tu", どぅ: "du", てゅ: "tyu", でゅ: "dyu",
  うぃ: "wi", うぇ: "we", うぉ: "wo", いぇ: "ye",
  ゔぁ: "va", ゔぃ: "vi", ゔぇ: "ve", ゔぉ: "vo",
  つぁ: "tsa", つぃ: "tsi", つぇ: "tse", つぉ: "tso",
  くぁ: "kwa", ぐぁ: "gwa",
});

const MACRON: Record<string, string> = { a: "ā", i: "ī", u: "ū", e: "ē", o: "ō" };

/** Hepburn romaji. Long vowels stay spelled out; the katakana ー becomes a macron. */
export function toRomaji(kana: string): string {
  const s = toHiragana(kana);
  let out = "";
  let double = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "っ") {
      double = true;
      continue;
    }
    if (c === "ー") {
      const last = out.slice(-1);
      if (MACRON[last]) out = out.slice(0, -1) + MACRON[last];
      continue;
    }
    const pair = DIGRAPH[s.slice(i, i + 2)];
    let r = pair || BASE[c];
    if (pair) i++;
    if (!r) {
      out += c;
      double = false;
      continue;
    }
    if (c === "ん") {
      const next = DIGRAPH[s.slice(i + 1, i + 3)] || BASE[s[i + 1]] || "";
      if (/^[aiueoy]/.test(next)) r = "n'";
    }
    if (double) {
      if (!/^[aiueon]/.test(r)) out += r.startsWith("ch") ? "t" : r[0];
      double = false;
    }
    out += r;
  }
  return out;
}

const REVERSE = new Map<string, string>();
for (const [k, r] of Object.entries(DIGRAPH)) if (!REVERSE.has(r)) REVERSE.set(r, k);
for (const [k, r] of Object.entries(BASE)) {
  if ("ぢづをぁぃぅぇぉゎ".includes(k)) continue;
  if (!REVERSE.has(r)) REVERSE.set(r, k);
}
Object.entries({
  si: "し", ti: "ち", tu: "つ", hu: "ふ", zi: "じ", di: "ぢ", du: "づ", wo: "を",
  sya: "しゃ", syu: "しゅ", syo: "しょ", tya: "ちゃ", tyu: "ちゅ", tyo: "ちょ",
  cya: "ちゃ", cyu: "ちゅ", cyo: "ちょ", zya: "じゃ", zyu: "じゅ", zyo: "じょ",
  jya: "じゃ", jyu: "じゅ", jyo: "じょ", ja: "じゃ", ju: "じゅ", jo: "じょ",
  xtu: "っ", ltu: "っ", xtsu: "っ", xa: "ぁ", xi: "ぃ", xu: "ぅ", xe: "ぇ", xo: "ぉ",
}).forEach(([k, v]) => REVERSE.set(k, v));

/** Comparable key so "gakko", "gakkou" and "gakkō" match. */
export function romajiKey(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f'’\s-]/g, "")
    .replace(/([ou])u/g, "$1")
    .replace(/oo/g, "o")
    .replace(/aa/g, "a")
    .replace(/ii/g, "i")
    .replace(/ee/g, "e");
}

/**
 * Convert romaji to hiragana. Returns null when part of the input is not
 * valid romaji and `strict` is set. With `partial`, an unfinished trailing
 * syllable is left in Latin so live typing works.
 */
export function romajiToKana(
  input: string,
  opts: { strict?: boolean; partial?: boolean } = {}
): string | null {
  const s = input
    .toLowerCase()
    .replace(/[āâ]/g, "aa").replace(/[īî]/g, "ii").replace(/[ūû]/g, "uu")
    .replace(/[ēê]/g, "ee").replace(/[ōô]/g, "ou");
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    const rest = s.slice(i, i + 4);
    if (c === "-") { out += "ー"; i++; continue; }
    if (!/[a-z]/.test(c)) { out += c; i++; continue; }
    if (c === "n") {
      const n1 = s[i + 1];
      if (n1 === "'" || n1 === "’") { out += "ん"; i += 2; continue; }
      if (n1 === "n") {
        out += "ん";
        i += s[i + 2] && /[aiueoy]/.test(s[i + 2]) ? 1 : 2;
        continue;
      }
      if (n1 === undefined) {
        if (opts.partial) return out + "n";
        out += "ん"; i++; continue;
      }
      if (!/[aiueoy]/.test(n1)) { out += "ん"; i++; continue; }
    }
    if (rest.startsWith("tch")) { out += "っ"; i++; continue; }
    if (s[i + 1] === c && /[kstpcgzbdhfjmrvw]/.test(c)) {
      out += "っ"; i++; continue;
    }
    let hit = false;
    for (let len = 4; len >= 1; len--) {
      const k = REVERSE.get(s.slice(i, i + len));
      if (k && s.length - i >= len) {
        out += k; i += len; hit = true; break;
      }
    }
    if (hit) continue;
    if (opts.partial && /^[a-z]{1,3}$/.test(s.slice(i))) return out + s.slice(i);
    if (opts.strict) return null;
    out += c; i++;
  }
  return out;
}

export type Ruby = { base: string; rt?: string };

/** Align a kana reading to the kanji runs of a word. */
export function furigana(word: string, reading: string): Ruby[] {
  if (!reading || !hasKanji(word) || !isKana(reading)) return [{ base: word }];
  const runs = word.match(/[\u3400-\u9fff々]+|[^\u3400-\u9fff々]+/g) || [word];
  const pattern = runs
    .map((r) =>
      hasKanji(r)
        ? "(.+?)"
        : toHiragana(r).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    )
    .join("");
  const hira = toHiragana(reading);
  const m = hira.match(new RegExp(`^${pattern}$`));
  if (!m) return [{ base: word, rt: hira }];
  let g = 1;
  return runs.map((r) => (hasKanji(r) ? { base: r, rt: m[g++] } : { base: r }));
}
