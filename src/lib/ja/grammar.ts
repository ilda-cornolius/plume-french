import type { GrammarChatInput } from "@/lib/grammar-chat";

export type JaRule = {
  id: string;
  /** Finds this rule in a grammar note or a follow-up question. */
  match: RegExp;
  note: string;
  detail: string;
  examples: string[];
  quiz: string;
};

/** Order matters: more specific rules come first. */
export const JA_RULES: JaRule[] = [
  {
    id: "iadj",
    match: /i-adjective|い-adjective|い adjective|adjective ending in い/i,
    note: "An i-adjective carries tense itself: 高い → 高かった (past), 高くない (negative). Don't add でした.",
    detail: "i-adjectives end in い and conjugate on their own. Past: 楽しい → 楽しかったです. Negative: 楽しくないです. Adding でした after an i-adjective is a common mistake. いい is irregular: よかったです, よくないです.",
    examples: ["映画は楽しかったです。(eiga wa tanoshikatta desu) — The movie was fun.", "今日は寒くないです。(kyou wa samukunai desu) — It isn't cold today."],
    quiz: "Make this past: 寿司はおいしいです。",
  },
  {
    id: "naadj",
    match: /na-adjective|な-adjective|な adjective/i,
    note: "A na-adjective takes な before a noun and です／でした at the end of a sentence.",
    detail: "na-adjectives act like nouns at the end of a sentence: 静かです, 静かでした, 静かじゃありません. Before a noun, link them with な: 静かな町. Watch out for きれい, 嫌い and 有名: they end in an 'i' sound but are na-adjectives.",
    examples: ["静かな町です。(shizuka na machi desu) — It's a quiet town.", "部屋はきれいでした。(heya wa kirei deshita) — The room was clean."],
    quiz: "Link 有名 and 人 (a famous person).",
  },
  {
    id: "prog",
    match: /〜ています|progressive|te-iru|te imasu|-te form|て form|te form/i,
    note: "〜ています (the te-form + います) describes an action in progress or a lasting state.",
    detail: "Make the te-form and add います: 食べます → 食べています (eating), 飲みます → 飲んでいます, 行きます → 行っています. With some verbs it describes a state: 住んでいます (live), 知っています (know).",
    examples: ["今、日本語を勉強しています。(ima, nihongo o benkyou shite imasu) — I'm studying Japanese now.", "東京に住んでいます。(toukyou ni sunde imasu) — I live in Tokyo."],
    quiz: "How do you say 'I'm reading a book'?",
  },
  {
    id: "like",
    match: /〜が好き|things you like|likes and dislikes|\bga suki\b|が好き/i,
    note: "With 好き (like), the thing you like takes が: 寿司が好きです.",
    detail: "Grammatically 好き is an adjective meaning 'liked', so the liked thing is marked with が. 嫌い (dislike) works the same way. The person who likes it takes は.",
    examples: ["音楽が好きです。(ongaku ga suki desu) — I like music.", "猫が大好きです。(neko ga daisuki desu) — I love cats."],
    quiz: "Fill in the particle: コーヒー___好きです。",
  },
  {
    id: "want",
    match: /〜たい|tai[- ]form|\btai\b|たい/i,
    note: "To say 'want to (do)', add 〜たいです to the verb stem, the part before ます.",
    detail: "Drop ます and add たい: 食べます → 食べたい, 行きます → 行きたい. It then behaves like an i-adjective: 食べたくないです (don't want to eat) and 食べたかったです (wanted to eat). Use it for yourself, or to ask the listener what they want.",
    examples: ["水を飲みたいです。(mizu o nomitai desu) — I want to drink water.", "日本に行きたいです。(nihon ni ikitai desu) — I want to go to Japan."],
    quiz: "How do you say 'I want to watch a movie' using 映画 and 見ます?",
  },
  {
    id: "hoshii",
    match: /ほしい|hoshii|欲しい/,
    note: "To say 'want (a thing)', use 〜がほしいです.",
    detail: "ほしい means 'wanted' and is used for things, marked with が. For actions, use the 〜たい form of the verb.",
    examples: ["新しい車がほしいです。(atarashii kuruma ga hoshii desu) — I want a new car.", "時間がほしいです。(jikan ga hoshii desu) — I want time."],
    quiz: "How do you say 'I want a book'?",
  },
  {
    id: "lets",
    match: /ましょう|mashou|let's/i,
    note: "Change ます to ましょう to say 'let's'.",
    detail: "ましょう is a polite suggestion: 行きましょう (let's go). ませんか is a softer invitation.",
    examples: ["一緒に食べましょう。(issho ni tabemashou) — Let's eat together.", "日本語で話しましょう。(nihongo de hanashimashou) — Let's talk in Japanese."],
    quiz: "How do you say 'Let's go home'?",
  },
  {
    id: "req",
    match: /ください|kudasai|request/i,
    note: "〜をください asks for a thing; the te-form + ください asks someone to do something.",
    detail: "Noun + をください = 'Please give me …'. te-form + ください = 'Please do …'.",
    examples: ["水をください。(mizu o kudasai) — Water, please.", "ちょっと待ってください。(chotto matte kudasai) — Please wait a moment."],
    quiz: "How do you ask for tea politely?",
  },
  {
    id: "can",
    match: /potential|ability/i,
    note: "The potential form expresses 'can': 食べます → 食べられます, 話します → 話せます.",
    detail: "godan verbs change the last sound to the e-row + る (行く → 行ける). ichidan verbs add られる (見る → 見られる). する becomes できる. The object often takes が.",
    examples: ["日本語が少し話せます。(nihongo ga sukoshi hanasemasu) — I can speak a little Japanese.", "今日は行けません。(kyou wa ikemasen) — I can't go today."],
    quiz: "How do you say 'I can swim' using 泳ぐ?",
  },
  {
    id: "dest",
    match: /destination|\(ni\)|particle に|に marks/i,
    note: "に marks the destination of a movement verb: 学校に行きます.",
    detail: "Use に (or へ, pronounced 'e') after the place you are going, coming or returning to. Use で for the place where an action happens: 公園で遊びます.",
    examples: ["駅に行きます。(eki ni ikimasu) — I go to the station.", "家に帰りました。(ie ni kaerimashita) — I went home."],
    quiz: "Fill in the particle: 明日、図書館___行きます。",
  },
  {
    id: "place",
    match: /where an action|particle で|で marks|means of/i,
    note: "で marks the place where an action happens or the means used.",
    detail: "Compare 図書館に行きます (go to the library) with 図書館で勉強します (study at the library). で also marks tools, transport and languages: 電車で, 日本語で.",
    examples: ["レストランで食べました。(resutoran de tabemashita) — I ate at a restaurant.", "電車で行きます。(densha de ikimasu) — I go by train."],
    quiz: "Fill in に or で: カフェ___コーヒーを飲みます。",
  },
  {
    id: "with",
    match: /companion|と marks|particle と/i,
    note: "と after a person means 'with': 友達と食べます.",
    detail: "と links the person you do something with, often followed by 一緒に (together). Between two nouns, と means 'and'.",
    examples: ["友達と映画を見ました。(tomodachi to eiga o mimashita) — I watched a movie with a friend.", "母と話します。(haha to hanashimasu) — I talk with my mother."],
    quiz: "How do you say 'I go to the park with a friend'?",
  },
  {
    id: "obj",
    match: /direct object|\(o\)|particle を|を marks/i,
    note: "を (pronounced 'o') marks the direct object, and the verb comes last.",
    detail: "を follows the thing that receives the action. Japanese order is usually subject–object–verb, so パンを食べます is literally 'bread (object) eat'.",
    examples: ["本を読みます。(hon o yomimasu) — I read a book.", "水を飲みました。(mizu o nomimashita) — I drank water."],
    quiz: "Put in order: 食べます / りんご / を",
  },
  {
    id: "no",
    match: /possess|particle の|の links/i,
    note: "の links two nouns, like 's or 'of', with the owner first.",
    detail: "の works like English 's: 私の本 (my book). It also describes: 日本語の先生 (a Japanese teacher).",
    examples: ["友達の家 (tomodachi no ie) — a friend's house", "日本の音楽 (nihon no ongaku) — Japanese music"],
    quiz: "How do you say 'my name'?",
  },
  {
    id: "exist",
    match: /existence|there is|あります|\barimasu\b|\bimasu\b/i,
    note: "Use あります for things and います for people and animals. Both can mean 'to have'.",
    detail: "Mark what exists with が and the location with に: 机の上に本があります. います is for living beings: 犬がいます (I have a dog / there is a dog).",
    examples: ["駅の近くにカフェがあります。(eki no chikaku ni kafe ga arimasu) — There's a café near the station.", "妹がいます。(imouto ga imasu) — I have a younger sister."],
    quiz: "あります or います? 公園に子供が___。",
  },
  {
    id: "past",
    match: /〜ました|polite past|\bmashita\b|past tense|\bpast\b/i,
    note: "For the polite past, change ます to 〜ました.",
    detail: "The polite past of any verb replaces ます with ました: 行きます → 行きました. The negative past is ませんでした. Nouns and na-adjectives use でした, and i-adjectives change い to かったです.",
    examples: ["昨日、本を読みました。(kinou, hon o yomimashita) — I read a book yesterday.", "肉を食べませんでした。(niku o tabemasen deshita) — I didn't eat meat."],
    quiz: "Make this past: お茶を飲みます。",
  },
  {
    id: "neg",
    match: /〜ません|negative|\bmasen\b|じゃありません/i,
    note: "To make a polite verb negative, change ます to 〜ません.",
    detail: "ません is the polite negative: 行きません (won't go). In the past add でした: 行きませんでした. For nouns use じゃありません or the more formal ではありません.",
    examples: ["コーヒーを飲みません。(kōhī o nomimasen) — I don't drink coffee.", "学生じゃありません。(gakusei ja arimasen) — I'm not a student."],
    quiz: "Make this negative: テレビを見ます。",
  },
  {
    id: "copula",
    match: /copula|A ?は ?B ?です|\bdesu\b/i,
    note: "A は B です means 'A is B'. は (pronounced 'wa') marks the topic and です comes at the end.",
    detail: "は introduces what the sentence is about, and が points out who or what does something or answers 'who/what'. です is the polite 'is/am/are'. Subjects that are clear from context are often left out.",
    examples: ["私は学生です。(watashi wa gakusei desu) — I'm a student.", "今日は土曜日です。(kyou wa doyoubi desu) — Today is Saturday."],
    quiz: "How do you say 'This is my book'?",
  },
  {
    id: "wa",
    match: /\bwa\b|\bga\b|particle [はが]|は and が|は vs|topic|subject marker/i,
    note: "は marks the topic of the sentence, and が marks the subject.",
    detail: "は (written は, said 'wa') sets the topic: 'as for X'. が identifies the subject, especially new information and answers to who or what.",
    examples: ["私はカナダ人です。(watashi wa kanadajin desu) — I'm Canadian (as for me…).", "誰が来ましたか。— 田中さんが来ました。(Who came? — Tanaka came.)"],
    quiz: "は or が? だれ___来ましたか。",
  },
  {
    id: "q",
    match: /question|ends? with か|か turns/i,
    note: "Adding か to the end of a polite sentence turns it into a question.",
    detail: "Keep the word order and add か. Question words stay where the answer would go: どこに行きますか (Where are you going?).",
    examples: ["トイレはどこですか。(toire wa doko desu ka) — Where is the restroom?", "コーヒーを飲みますか。(kōhī o nomimasu ka) — Will you have coffee?"],
    quiz: "Turn this into a question: これは本です。",
  },
  {
    id: "order",
    match: /word order|verb (?:comes|goes) (?:last|at the end)/i,
    note: "In Japanese the verb comes at the end of the sentence.",
    detail: "The usual order is topic + time + place + object + verb. Particles show each word's role, so other parts can move, but the verb stays last.",
    examples: ["明日、家で本を読みます。(ashita, ie de hon o yomimasu) — Tomorrow I'll read a book at home.", "パンを買いました。(pan o kaimashita) — I bought bread."],
    quiz: "Put in order: 飲みます / 私は / お茶を",
  },
  {
    id: "polite",
    match: /polite|です／ます|ます form|casual|plain form/i,
    note: "です and ます endings make a sentence polite, which is the safe choice with people you don't know well.",
    detail: "Casual speech uses plain forms (行く, 食べた, 学生だ). Polite speech uses ます and です (行きます, 食べました, 学生です). Try to keep one level within a conversation.",
    examples: ["行く → 行きます (ikimasu) — go", "楽しかった → 楽しかったです (tanoshikatta desu) — was fun"],
    quiz: "Make this polite: 毎日コーヒーを飲む。",
  },
];

export function rule(id: string): JaRule {
  return JA_RULES.find((r) => r.id === id)!;
}
export function findRule(text: string): JaRule | undefined {
  return JA_RULES.find((r) => r.note === text) || JA_RULES.find((r) => r.match.test(text));
}

export const JA_GRAMMAR_SYSTEM = `You are Lune, a Japanese grammar tutor for English speakers.
The learner sent grammar notes from a writing rewrite. Explain THOSE notes.
- Stay on the notes and answer follow-up questions about them directly.
- Explain in clear, accurate English.
- Give one or two short Japanese examples, each followed by Hepburn romaji in parentheses and an English translation.
- End with one short practice question about the same rule. If the learner answered a practice question, check the answer first.
- Keep replies to 3–6 sentences. Never send the learner to another website.`;

const ANSWERS: Record<string, RegExp> = {
  like: /^(が|ga)$|コーヒーが/, want: /見たい|mitai/, hoshii: /ほしい|欲しい|hoshii/, past: /飲みました|nomimashita/,
  iadj: /おいしかった|美味しかった|oishikatta/, naadj: /有名な人|yuumei na|yumei na/, neg: /見ません|mimasen/,
  prog: /読んでいます|yonde/, dest: /^(に|へ|ni|e|he)$|図書館[にへ]/, obj: /^りんごを食べます/, place: /^(で|de)$|カフェで/,
  with: /友達と.*公園|公園に友達と|tomodachi to/, exist: /います|imasu/, can: /泳げ|oyoge/, q: /ですか|desu ?ka/,
  req: /お茶を?ください|ocha/, lets: /帰りましょう|kaerimashou|kaerimaso/, copula: /私の本|watashi no hon/, wa: /^(が|ga)$|(だれ|誰)が/,
  no: /私の名前|watashi no namae/, polite: /飲みます|nomimasu/, order: /^私はお茶を飲みます/,
};

export function localJaGrammarReply(input: GrammarChatInput): string {
  const rules: JaRule[] = [];
  for (const n of input.notes) {
    const r = findRule(n.explanation) || findRule(`${n.original} ${n.suggestion}`);
    if (r && !rules.includes(r)) rules.push(r);
  }
  const sentence = input.corrected.trim();
  const notesLine = input.notes
    .map((n, i) => `${i + 1}. ${n.original && n.suggestion && n.original !== n.suggestion ? `${n.original} → ${n.suggestion}: ` : ""}${n.explanation}`)
    .join("\n");

  if (!input.followUp) {
    const r = rules[0];
    return [
      `Here is what your notes cover:\n${notesLine}`,
      sentence ? `Your sentence: 「${sentence}」` : "",
      r ? `${r.detail}\n${r.examples[0]}` : "",
      r ? `Try this: ${r.quiz}` : "Try changing one word in the sentence and ask me about it.",
    ].filter(Boolean).join("\n\n");
  }

  const ask = input.lastUser.trim();
  for (const r of rules) {
    if (ANSWERS[r.id]?.test(ask.replace(/[。.!]/g, ""))) {
      const other = rules[(rules.indexOf(r) + 1) % rules.length];
      return `Looks right! ${r.note}\n\n${r.examples[1]}${other !== r ? `\n\nNext: ${other.quiz}` : ""}`;
    }
  }
  const asked = JA_RULES.find((r) => r.match.test(ask) && !rules.includes(r));
  const focused = rules.find((r) => r.match.test(ask));
  const r = focused || asked || rules[0];
  if (!r) {
    const general = findRule(sentence);
    return general
      ? `${general.detail}\n\n${general.examples.join("\n")}`
      : `Staying on your notes:\n${notesLine}\n\nYou can ask about a specific point, such as は vs が, the past tense, or 〜たい.`;
  }
  if (/example|more|another|例/i.test(ask)) {
    return `Examples for this rule:\n${r.examples.join("\n")}\n\n${r.quiz}`;
  }
  return `${r.detail}\n\n${r.examples.join("\n")}\n\nPractice: ${r.quiz}`;
}
