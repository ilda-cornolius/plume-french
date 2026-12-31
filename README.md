# Lune

French and Japanese writing + chat practice with Gemini AI, Google sign-in, levels, AnkiWeb sync, and installable PWA.

## Run locally

```bash
cd plume
cp .env.example .env.local
npm install
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Environment

| Variable | Purpose |
| --- | --- |
| `GEMINI_API_KEY` | Google AI Studio key (recommended free tier) — [get a key](https://aistudio.google.com/apikey) |
| `GEMINI_MODEL` | Default `gemini-flash-lite-latest` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth (Web client). Redirect: `{AUTH_URL}/api/auth/callback/google` |
| `AUTH_SECRET` | Random secret for Auth.js sessions (required in production) |
| `AUTH_URL` | Public site origin, e.g. `https://your-host` or `http://127.0.0.1:3000` |
| `PLUME_SESSION_SECRET` | Encrypts AnkiWeb session cookie |
| `GROQ_API_KEY` / `OPENAI_API_KEY` | Optional LLM fallbacks |

Never commit `.env.local`.

### Google OAuth setup

1. [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials)
2. Create **OAuth client ID** → Web application
3. Authorized redirect URI: `http://127.0.0.1:3000/api/auth/callback/google` (and your hosted URL when live)
4. Copy client ID/secret into `.env.local` as `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`
5. Set `AUTH_SECRET` (e.g. `openssl rand -base64 32`) and `AUTH_URL`

Until these are set, the nav shows “Google login off”; the rest of the app still works.

## Features

- **Écrire** — Franglais → French (Gemini); XP / levels / streaks; **Save phrase to AnkiWeb** uses the remembered deck; past sessions and Word tips restored
- **Parler** — conversation chat (Gemini) with **server-side history** (Postgres on publish / PGlite locally)
- **Cahier** — mixed French/English chat with rewrite, word help, saved history, next-topic prompts, and a new in-app deck from the conversation. AnkiWeb save uses the remembered deck. If the live site has no database, Cahier history and decks stay on the device.
- **Hover → Anki** — hover (or tap) a word → pick an Anki deck, then save. The chosen deck name is remembered for later saves.
- **Flash cards** — saved words are also reviewable in-app at `/cards` (separate French and Japanese decks with English meanings)
- **EN under FR** — toggle English glosses under French words
- **Pronunciation** — toggle English sound-alikes (e.g. bohn-ZHOOR) under words / hover
- **Anki** — AnkiWeb connect / refresh / upload. Clicking a deck remembers it as the save target for later rewrite, word, and Cahier saves.
- **PWA** — installable on Android Chrome (Add to Home Screen) via `manifest.webmanifest` + service worker
- **Google login** — Auth.js (NextAuth v5); chats keyed by Cursor identity → Google → cookie

## Languages

The **French / Japanese** toggle in the header switches every feature. French is the default and the choice is remembered in the browser. Japanese mode adds word segmentation, furigana, romaji, IME-safe Enter handling and optional romaji → kana typing. It works with Gemini or with the built-in engine in `src/lib/ja/`.

History, decks, progress and the remembered Anki deck are separate per language. French keeps its original storage, so existing data is unchanged. Japanese rows in the database use the owner id `<owner>#lang=ja`, which needs no migration. When the server store is unavailable, French and Japanese writing, chat, Ask Lune, and vocabulary lessons stay on the device, and the page says so.

To make a new feature language-aware:

- Read `const lang = useLanguage()` from `@/components/LanguageProvider`. Page content remounts when it changes.
- Call APIs with `fetcherFor(lang)` from `@/lib/lang-fetch` and read the language on the server with `langFromRequest(req, body)`.
- Namespace storage with `langKey(key, lang)` on the device and `storageOwner(owner, request)` in database routes.
- Use `<HoverSaveWords>` for word help and `isImeComposing(e)` in Enter-key handlers.

Checks: `npx tsx scripts/japanese-mode-check.mts` and `npx tsx scripts/saved-history-check.mts`

`src/lib/ja/jmdict-data.ts` is derived from JMdict, the property of the Electronic Dictionary Research and Development Group, and is used in conformance with the [Group's licence](https://www.edrdg.org/edrdg/licence.html) (CC BY-SA 4.0).

## AnkiWeb sync

Default save decks are `Lune · Appris` and `Lune · 日本語`. A collection that already has the older `Plume · Appris` deck keeps receiving French cards there.

Uses the Anki sync protocol (not AnkiConnect):

1. `hostKey` → host key
2. Follow **301/302/303/307/308** redirects + `meta` `hostNum` / `new_endpoint` for regional hosts
3. `download` collection → parse decks/notes (sql.js)
4. Optional mutate + `upload` for learned cards

Passwords are never logged; only an encrypted httpOnly host-key cookie is kept. Demo decks show when disconnected or if live sync still fails.

**Caveats:** AnkiWeb has no public REST API; protocol may change. Media is not synced. Full upload replaces the server collection after a local merge — sync Anki desktop first if you have unsynced local edits.

## Android install (PWA)

On Android Chrome (HTTPS or localhost):

1. Open Lune
2. Menu → **Add to Home screen** / **Install app**
3. Launch from the home-screen icon (standalone)

## Hosted publish

This app is deploy-ready (`npm run build`). Cursor `publish-app` must run from a **repository-linked** cloud agent on `ilda-cornolius/plume-french`. Bind secrets there: `GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET`, `AUTH_URL`, `PLUME_SESSION_SECRET`.

## Vercel

Import `ilda-cornolius/plume-french` in Vercel (Hobby is enough for a personal, non-commercial project). Framework: Next.js. Build command: `npm run build`. Do not change the Grok Build publish path.

Set these environment variables in the Vercel project (values stay in Vercel, never in git):

| Name | Required | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Yes for Gemini | Google AI Studio key |
| `AUTH_SECRET` | Yes | Auth.js sessions; also signs browser cookies if `PLUME_SESSION_SECRET` is unset |
| `PLUME_SESSION_SECRET` | Yes | Encrypts the AnkiWeb session cookie |
| `DATABASE_URL` | Yes | Hosted Postgres. Vercel will not keep in-memory PGlite |
| `DATABASE_URL_UNPOOLED` | If the provider uses a pooler | Direct URL for `scripts/migrate.mjs` |
| `AUTH_URL` | After the public URL is known | Site origin, e.g. `https://lune.global` |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | For Google login | Redirect: `{AUTH_URL}/api/auth/callback/google` |

Use a free Postgres such as Neon Free. Keep `sslmode=require` in the connection string. After adding `DATABASE_URL`, redeploy so the build can run migrations.

Custom domain `lune.global`: add it under the Vercel project **Settings → Domains**, then paste the DNS records Vercel shows into Namecheap. Apex domains use the A record Vercel displays; do not reuse another project’s IP. Turn off Namecheap URL forwarding first, or visitors will keep being redirected.

## Conversations DB

- `cursor-app.json` + `migrations/001_conversations.sql` → hosted Postgres (`DATABASE_URL`)
- Local/dev: in-memory PGlite (no setup). Build runs `node scripts/migrate.mjs` when `DATABASE_URL` is set.
- Vercel: `DATABASE_URL` is required for conversation and vocabulary-lesson storage. Without it, `/api/conversations` returns `DATABASE_URL is required on Vercel so conversations persist.` The site then keeps history on the device.
- Cahier reuses that conversation store (`kind=cahier`) and `learner_decks`. Without a database, Cahier keeps working history and decks in the browser.
- Word tips are also saved in `vocabulary_lessons` (`migrations/003_vocabulary_lessons.sql`).

## Stack

Next.js 16 · Auth.js · Gemini · AnkiWeb sync · Postgres/PGlite · sql.js · PWA
