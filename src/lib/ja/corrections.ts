/** Rule-based corrections for common beginner mistakes in Japanese. */
import type { RewriteIssue } from "@/lib/ai-rewrite";
import { isVerbClass, stems, verbForms } from "./conjugate";
import { rule } from "./grammar";
import { hasKanji } from "./kana";
import { coreLexicon } from "./tokenizer";

type Fix = {
  find: string | RegExp;
  to: string;
  ex: string;
  type?: RewriteIssue["type"];
};

const dropI = (list: string) => list.split(" ").map((a) => a.slice(0, -1)).join("|");
const ADJ = dropI("おいしい 美味しい 高い 安い 楽しい 大きい 小さい 新しい 古い 面白い おもしろい 難しい 暑い 寒い 忙しい かわいい すごい 嬉しい うれしい 悲しい 長い 早い 悪い 近い 遠い");
const NA = "静か|きれい|綺麗|元気|有名|便利|簡単|好き|嫌い|上手|下手|素敵|親切|暇|大変|大切|必要";
const LIKE = "大好き|好き|すき|嫌い|きらい|上手|下手";
const NOUN = "人|町|街|部屋|店|場所|公園|食べ物|もの|料理|映画|本|音楽|色|花|車";
const PLACE = "学校|駅|家|日本|東京|京都|大阪|会社|店|公園|病院|図書館|空港|大学";
const n = (id: string) => rule(id).note;

const FIXES: Fix[] = [
  { find: /(こんにち|こんばん)わ/g, to: "$1は", type: "spelling", ex: "The final 'wa' in こんにちは and こんばんは is written は because it comes from the topic particle." },
  { find: /(ありがと|おはよ)(?=ございます|[。！!？?]|$)/g, to: "$1う", type: "spelling", ex: "In writing, keep the long vowel: ありがとう, おはよう." },
  { find: "すいません", to: "すみません", type: "spelling", ex: "The standard spelling is すみません." },
  { find: /(わたし|私|あなた|これ|それ|あれ|今日|きょう)わ(?![かけっ])/g, to: "$1は", type: "spelling", ex: "The topic particle is pronounced 'wa' but written は." },
  { find: /([一-龠ァ-ヶ])お(食べ|飲み|見|読み|書|買い|買っ)/g, to: "$1を$2", type: "spelling", ex: "The object particle is written を, even though it sounds like お." },
  { find: new RegExp(`を(${LIKE})`, "g"), to: "が$1", ex: n("like") },
  { find: /(日本語|英語|フランス語|これ|それ|意味)を(わか|分か|でき|出来)/g, to: "$1が$2", ex: "With わかる (understand) and できる (can do), the thing understood usually takes が." },
  { find: new RegExp(`(${ADJ})い(?:じゃありません|じゃない|ではありません)`, "g"), to: "$1くないです", ex: n("iadj") },
  { find: "いいでした", to: "よかったです", ex: "いい is an irregular i-adjective. Its past is よかったです." },
  { find: /(かった|くなかった)でした/g, to: "$1です", ex: n("iadj") },
  { find: new RegExp(`(${ADJ})いでした`, "g"), to: "$1かったです", ex: n("iadj") },
  { find: /(きれ|嫌)いくない(です)?/g, to: "$1いじゃありません", ex: n("naadj") },
  { find: /(きれ|嫌)いかった(です)?/g, to: "$1いでした", ex: n("naadj") },
  { find: /(綺麗|静か|元気|有名|簡単|便利)かった(です)?/g, to: "$1でした", ex: n("naadj") },
  { find: new RegExp(`(${NA})の(${NOUN})`, "g"), to: "$1な$2", ex: n("naadj") },
  { find: new RegExp(`(${ADJ})いな(${NOUN})`, "g"), to: "$1い$2", ex: "An i-adjective goes directly before a noun, without な: おいしい料理." },
  { find: /(好き|嫌い)ます/g, to: "$1です", ex: "好き and 嫌い are na-adjectives, so they take です: 寿司が好きです." },
  { find: /(好き|嫌い)ました/g, to: "$1でした", ex: "好き and 嫌い are na-adjectives, so their past takes でした." },
  { find: new RegExp(`(${PLACE})[でを](行きます|行きました|行く|行った)`, "g"), to: "$1に$2", ex: n("dest") },
  { find: /(公園|図書館|レストラン|カフェ|学校|家)に(食べ|飲|勉強|遊|働|読)/g, to: "$1で$2", ex: n("place") },
  { find: /(東京|日本|大阪|京都|カナダ|トロント|ここ|どこ)で住/g, to: "$1に住", ex: "住む (to live) marks the place with に: 東京に住んでいます." },
  { find: /(猫|犬|ねこ|いぬ|友達|子供|子ども|兄|弟|姉|妹|先生)があり(ません|ました|ます)/g, to: "$1がい$2", ex: n("exist") },
  { find: /(猫|犬|ねこ|いぬ|友達|子供|兄|弟|姉|妹)がある/g, to: "$1がいる", ex: n("exist") },
  { find: /(^|[^一-龠])(本|車|お金|時間|傘|自転車)がいま/g, to: "$1$2がありま", ex: n("exist") },
  {
    find: /(昨日|きのう|先週|去年|先月)([^。！？?]{0,20}?(?:食べ|飲み|行き|見|買い|遊び|勉強し|読み|帰り))ます(?=[。！!？?]|$)/g,
    to: "$1$2ました",
    ex: "A past time word such as 昨日 needs the past tense 〜ました.",
  },
  { find: /(たい)ます/g, to: "$1です", ex: "〜たい behaves like an adjective, so its polite form is 〜たいです." },
  { find: /行[いき]([たて])(?![いく])/g, to: "行っ$1", ex: "行く is irregular in the past and te-form: 行った, 行って." },
];

/** Invented conjugations such as 食べるます or 飲みた. */
function verbFixes(s: string): Fix[] {
  const out: Fix[] = [];
  for (const e of coreLexicon().entries.values()) {
    if (e.canon || !isVerbClass(e.cls) || !hasKanji(e.word[0]) || !s.includes(e.word[0])) continue;
    const st = stems(e.word, e.cls);
    for (const end of ["ます", "ました", "ません", "ましょう", "たい"]) {
      if (s.includes(e.word + end)) {
        out.push({ find: e.word + end, to: st.masu + end, ex: `${e.word} uses its verb stem before ${end}: ${st.masu}${end}.` });
      }
    }
    if (e.cls === "5") {
      const [, [te], [ta]] = verbForms(e.word, e.cls, false);
      if (s.includes(st.masu + "た")) out.push({ find: new RegExp(`${st.masu}た(?![いくかけそ])`, "g"), to: ta, ex: `The plain past of ${e.word} is ${ta}.` });
      if (s.includes(st.masu + "て")) out.push({ find: st.masu + "て", to: te, ex: `The te-form of ${e.word} is ${te}.` });
    }
  }
  return out;
}

export function applyFixes(input: string, issues: RewriteIssue[]): string {
  let s = input;
  for (const fix of [...FIXES, ...verbFixes(input)]) {
    const re = typeof fix.find === "string" ? new RegExp(fix.find, "g") : fix.find;
    s = s.replace(re, (whole: string) => {
      const to = whole.replace(new RegExp(re.source), fix.to);
      if (to === whole) return whole;
      issues.push({ type: fix.type || "grammar", original: whole.trim(), suggestion: to.trim(), explanation: fix.ex });
      return to;
    });
  }
  return s;
}
