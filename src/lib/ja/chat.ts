/** Local Japanese conversation replies. All vocabulary is in the core lexicon. */
import type { ChatCorrection, ChatTurn, LocalChatResult } from "@/lib/local-chat";
import { hasJapanese } from "./kana";
import { localJaRewrite } from "./rewrite";

const MODEL = "lune-local-ja-chat";
const out = (reply: string, correction: ChatCorrection | null = null): LocalChatResult => ({ reply, model: MODEL, correction });

function correctionFor(original: string, r: ReturnType<typeof localJaRewrite>): ChatCorrection | null {
  if (!r.complete || (!r.fixed && !/[A-Za-z]/.test(original))) return null;
  const note = r.issues.find((i) => i.type === "grammar") || r.issues.find((i) => i.explanation);
  return { original, suggested: r.corrected, explanation: note?.explanation || "A natural way to say this in Japanese." };
}

function topic(t: string): string | null {
  if (/(何|なに|どんな.{1,6})が(一番|いちばん)?(大)?好き|what.{0,30}\b(like|love)\b|(your favou?rite)|一番好きな.{1,6}は何/.test(t)) {
    return "私はラーメンが大好きです。あなたは何が好きですか。";
  }
  if (/(コーヒー|カフェ|喫茶店|coffee|caf[eé])/.test(t)) return "コーヒーはいいですね。ミルクを入れますか。";
  if (/(店|買|スーパー|コンビニ|市場|store|shop|market|buy|bought)/.test(t)) {
    return /(ました|行った|買った|went|bought|was)/.test(t)
      ? "買い物は楽しいですね。何を買いましたか。"
      : "いいですね。何を買いたいですか。";
  }
  if (/(食べ|飲|寿司|すし|ラーメン|ピザ|ご飯|料理|お腹|カレー|うどん|\beat\b|food|hungry|sushi|ramen|pizza|cook)/.test(t)) {
    return "おいしそうですね！どんな食べ物が一番好きですか。";
  }
  if (/(旅行|日本に|東京|京都|大阪|電車|飛行機|空港|travel|trip|vacation|tokyo|kyoto|osaka|japan|train)/.test(t)) {
    return /に住|live/.test(t)
      ? "そうですか。その町は住みやすいですか。"
      : "旅行は楽しいですね。そこで何をしたいですか。";
  }
  if (/(勉強|練習|学校|大学|習|宿題|study|learn|school|practice|homework)/.test(t)) {
    return "すごいですね！毎日勉強していますか。";
  }
  if (/(仕事|働|会社|work|job|office)/.test(t)) return "お仕事ですね。最近は忙しいですか。";
  if (/(疲|眠|tired|sleepy|exhaust)/.test(t)) return "大変ですね。昨日はよく寝ましたか。";
  if (/(悲|さみし|寂し|sad|lonely|upset)/.test(t)) return "そうですか。大変でしたね。話を聞きますよ。どうしましたか。";
  if (/(嬉|うれし|楽し|たのし|happy|glad|fun|great|excited)/.test(t)) return "よかったですね！何が一番楽しかったですか。";
  if (/(週末|土曜|日曜|weekend|saturday|sunday)/.test(t)) return "週末ですね。何か予定がありますか。";
  if (/(映画|音楽|歌|本を|本が|読|ゲーム|アニメ|漫画|スポーツ|サッカー|趣味|movie|music|book|game|anime|manga|sport|hobby)/.test(t)) {
    return "楽しそうですね。どうしてそれが好きですか。";
  }
  if (/(猫|犬|ねこ|いぬ|\b(cats?|dogs?)\b)/.test(t)) return "かわいいですね！名前は何ですか。";
  if (/(友達|友だち|ともだち|家族|母|父|friend|family|mom|dad)/.test(t)) return "いいですね。一緒に何をしますか。";
  if (/(天気|暑|寒|雨|雪|\b(weather|hot|cold|rain|snow))/.test(t)) return "そうですか。どんな季節が好きですか。";
  return null;
}

const GENERIC = [
  "そうですか。もう少し教えてください。",
  "面白いですね。どうしてそう思いましたか。",
  "そうですか。それから、何をしますか。",
  "なるほど。最近、何か楽しいことがありましたか。",
];

export function localJaChatReply(messages: ChatTurn[]): LocalChatResult {
  const users = messages.filter((m) => m.role === "user").map((m) => m.content.trim());
  const original = users[users.length - 1] || "";
  if (!original) return out("何か書いてください。英語でも大丈夫ですよ。");

  const r = localJaRewrite(original);
  const said = r.complete ? r.corrected : original;
  const t = `${original} ${said}`.toLowerCase();
  const fix = correctionFor(original, r);

  if (/(さようなら|さよなら|じゃあね|またね|おやすみ|bye|good ?night)/.test(t)) {
    return out("またね！いつでも話しに来てください。", fix);
  }
  if (/(わかりません|分かりません|わからない|分からない|もう一度|don'?t understand|do not understand|\bhelp\b|say (it|that) again)/.test(t)) {
    return out("大丈夫ですよ。簡単な言葉で話しましょう。英語で書いてもいいですよ。", fix);
  }
  if (/(名前|your name|who are you)/.test(t) && !/(私の名前|my name)/.test(t)) {
    return out("私の名前はルネです。あなたの名前は何ですか。", fix);
  }
  if (/(私の名前|my name|と申します)/.test(t)) return out("はじめまして！よろしくお願いします。今日は何をしましたか。", fix);

  const topical = topic(t);
  if (/(こんにちは|こんばんは|おはよう|お元気|元気ですか|hello|\bhi\b|\bhey\b|how are you|good morning)/.test(t) && !topical) {
    return out("こんにちは！元気です、ありがとうございます。今日は何をしましたか。", fix);
  }
  if (/(ありがと|thank)/.test(t) && !topical) return out("どういたしまして！ほかに何を話しましょうか。", fix);
  if (/^(はい|うん|yes|yeah|ok|okay|そう|そうです|sure)[。.!！]*$/i.test(original)) {
    return out("よかったです！もう少し教えてください。", null);
  }
  if (/^(いいえ|ううん|no|nope|not really)[。.!！]*$/i.test(original)) {
    return out("そうですか。大丈夫ですよ。では、何について話しましょうか。", null);
  }
  if (topical) {
    const repeated = messages.some((m) => m.role === "assistant" && m.content === topical);
    return out(repeated ? GENERIC[users.length % GENERIC.length] : topical, fix);
  }
  if (/(元気|\bgood\b|\bfine\b)/.test(t) && original.length < 20) {
    return out("それはよかったです！今日は何をしましたか。", fix);
  }
  if (hasJapanese(said) && /([?？]|か[。？]?)$/.test(said)) {
    return out("いい質問ですね。あなたはどう思いますか。", fix);
  }
  return out(GENERIC[(users.length - 1) % GENERIC.length], fix);
}
