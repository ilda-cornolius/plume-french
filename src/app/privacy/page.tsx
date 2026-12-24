import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy draft — Plume",
  description:
    "Draft privacy notice for Plume on www.lune.global, prepared for owner review. Unresolved owner choices are marked as placeholders.",
};

function Placeholder({ children }: { children: React.ReactNode }) {
  return (
    <mark className="rounded bg-ember/20 px-1.5 py-0.5 font-medium text-ember">
      {children}
    </mark>
  );
}

export default function PrivacyPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-3 pb-16 pt-2 sm:px-6 lg:px-8">
      <p className="mb-3 text-sm font-semibold uppercase tracking-[0.22em] text-citrus">
        Draft for owner review
      </p>
      <h1 className="brand-display text-4xl font-extrabold text-paper sm:text-5xl">
        Privacy
      </h1>
      <p className="mt-4 text-base leading-relaxed text-mist sm:text-lg">
        This draft describes Plume at{" "}
        <span className="text-paper">https://www.lune.global</span> only. It
        covers current live behavior observed on 24 December 2026, plus optional
        features that the code can enable later. It is not a finished legal
        policy and does not claim compliance with a privacy law. Remaining owner
        choices are marked as placeholders.
      </p>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Who runs Plume
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The public site name is Plume / lune.global. The operator’s legal
          name, mailing address, and privacy contact are{" "}
          <Placeholder>[PLACEHOLDER: operator identity and contact]</Placeholder>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          Applicable law and any required legal bases are{" "}
          <Placeholder>[PLACEHOLDER: jurisdiction and legal basis]</Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          What this site does
        </h2>
        <p className="text-base leading-relaxed text-mist">
          Plume is a French practice site. You can rewrite mixed French and
          English on Écrire, chat on Parler, connect AnkiWeb on Anki, and review
          cards on Réviser. You can use parts of the site without signing in.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Google sign-in and sessions
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The live site offers Google sign-in. On 24 December 2026,{" "}
          <span className="text-paper">/api/auth/status</span> reported that
          Google login was configured. Starting sign-in sent the browser to
          Google and asked for <span className="text-paper">openid</span>,{" "}
          <span className="text-paper">profile</span>, and{" "}
          <span className="text-paper">email</span>. The callback address was{" "}
          <span className="text-paper">
            https://www.lune.global/api/auth/callback/google
          </span>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          After sign-in, Plume can receive your Google account id, name, email,
          and profile image URL. The navigation can show your name or email and
          can load that profile image. The app uses that Google account to
          decide who is signed in and whether Gemini rewrite or chat may run.
        </p>
        <p className="text-base leading-relaxed text-mist">
          The signed-in session is kept in an Auth.js cookie. This app does not
          set a custom session lifetime or cookie name. Auth.js documents the
          HTTPS session cookie as{" "}
          <span className="text-paper">__Secure-authjs.session-token</span> and
          a default lifetime of 30 days. This draft did not complete a Google
          login, so that signed-in cookie was not inspected on the live site.
        </p>
        <p className="text-base leading-relaxed text-mist">
          Sign out is available after login. Signing out of Plume does not sign
          you out of Google. Google’s handling of your Google Account is
          described in Google’s Privacy Policy:{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://policies.google.com/privacy"
          >
            https://policies.google.com/privacy
          </a>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Practice text
        </h2>
        <p className="text-base leading-relaxed text-mist">
          Text you type for a rewrite, a chat message, or a word lookup is sent
          to Plume’s server. Unsigned visitors still send that text to the
          server. On the live site, unsigned rewrite currently uses the app’s
          local fallback, not Gemini.
        </p>
        <p className="text-base leading-relaxed text-mist">
          If you are signed in with Google, rewrite, chat, and some word lookups
          can send that practice text to Google’s Gemini API at{" "}
          <span className="text-paper">generativelanguage.googleapis.com</span>.
          Live status endpoints reported Gemini as configured, and Groq and
          OpenAI as not configured.
        </p>
        <p className="text-base leading-relaxed text-mist">
          Google’s Gemini API Additional Terms, effective 23 March 2026, treat
          unpaid and paid Gemini API use differently. For unpaid Gemini API
          quota, Google says it uses submitted content and generated responses
          to provide and improve Google products, and that human reviewers may
          read API input and output. For paid Gemini API use through a Cloud
          project with active billing, Google says it does not use prompts or
          responses to improve products, and logs them for a limited period to
          detect prohibited use. Those terms are at{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://ai.google.dev/gemini-api/terms"
          >
            https://ai.google.dev/gemini-api/terms
          </a>
          . Whether this site’s Gemini key is unpaid or paid cannot be seen from
          the public site:{" "}
          <Placeholder>
            [PLACEHOLDER: confirm whether the live Gemini API key is unpaid or
            paid]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Audio
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The current app code does not include microphone capture, speech
          recording, or audio upload. “Pronunciation” in the interface means
          English sound-alike spellings shown as text. The live homepage, chat,
          decks, and review pages, and the JavaScript files those pages first
          load, did not contain microphone or recording APIs.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Saved writing and chat
        </h2>
        <p className="text-base leading-relaxed text-mist">
          Current live behavior: saved conversation storage is not working on
          www.lune.global. On 24 December 2026,{" "}
          <span className="text-paper">GET /api/conversations</span> returned
          HTTP 500 with the message that{" "}
          <span className="text-paper">DATABASE_URL</span> is required on Vercel
          so conversations persist. The live site still issued a browser owner
          cookie during that failed request.
        </p>
        <p className="text-base leading-relaxed text-mist">
          Optional future feature: the code can save Écrire rewrites and Parler
          chats in Postgres if a database URL is added later. That storage would
          keep conversation titles, timestamps, message text, and rewrite notes.
          The code would allow 50 conversations per owner and 200 messages per
          conversation. Parler can delete a chat. Écrire can reopen past writing
          and does not show a delete control. No automatic expiry is coded. A
          database vendor is not in use on the live site today. If storage is
          enabled later, the provider, region, retention, and deletion process
          would need to be decided before that feature is described as live:{" "}
          <Placeholder>
            [PLACEHOLDER: only if conversation storage is enabled later —
            provider, region, retention, and deletion]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Cookies
        </h2>
        <p className="text-base leading-relaxed text-mist">
          Cookie values were not read for this draft. Names and attributes
          below come from live signed-out responses or from the app code.
        </p>
        <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-mist">
          <li>
            <span className="text-paper">__Host-authjs.csrf-token</span> and{" "}
            <span className="text-paper">__Secure-authjs.callback-url</span>:
            Auth.js sign-in cookies observed as Secure, HttpOnly, SameSite=Lax,
            with no expiry date shown.
          </li>
          <li>
            <span className="text-paper">plume_owner</span>: signed anonymous
            browser id. Live response attributes: Max-Age 365 days, Secure,
            HttpOnly, SameSite=lax.
          </li>
          <li>
            <span className="text-paper">plume_rl</span>: signed browser id for
            rate limits. Live response attributes: Max-Age 30 days, Secure,
            HttpOnly, SameSite=lax.
          </li>
          <li>
            <span className="text-paper">plume_anki_session</span>: set after a
            successful AnkiWeb connect. The code stores an encrypted Anki host
            key, username, connection time, and sync endpoint for 14 days. The
            Anki password is sent to AnkiWeb and is not stored in the cookie.
            Disconnect clears the cookie. A live Anki connect was not performed
            for this draft.
          </li>
        </ul>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Browser storage and offline cache
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The app stores practice progress in this browser’s local storage:
          XP, level, streak, last practice date, and correction count. It also
          stores the English-under-French and pronunciation display toggles.
          Word meanings looked up during a visit stay in page memory.
        </p>
        <p className="text-base leading-relaxed text-mist">
          The live site serves a service worker that can cache some same-origin
          pages and icons. It does not cache <span className="text-paper">/api/</span>{" "}
          routes. Clearing site data in the browser removes local storage and
          that cache.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          AnkiWeb
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The live Anki page asks for an AnkiWeb username and password. Plume
          sends those credentials to AnkiWeb, then keeps the returned host key
          in the encrypted cookie described above. Sync downloads deck and note
          data so the site can show cards. Saving a card uploads notes to the
          AnkiWeb deck named Plume · Appris. Réviser grades stay in the current
          page session and are not written back to AnkiWeb.
        </p>
        <p className="text-base leading-relaxed text-mist">
          AnkiWeb’s published privacy policy says it stores card data, media,
          and review history; logs requests, including IP address, and removes
          those logs after 1 month; and may expire unused account data after 6
          months or more. Users can delete an AnkiWeb account from AnkiWeb.
          Sources:{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://ankiweb.net/account/privacy"
          >
            https://ankiweb.net/account/privacy
          </a>{" "}
          and{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://ankiweb.net/account/terms"
          >
            https://ankiweb.net/account/terms
          </a>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Hosting
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The live site is served by Vercel. Fonts on the homepage were served
          from the site itself. The homepage HTML did not load Google Fonts
          from fonts.googleapis.com and did not include a separate analytics
          script. The app code does not add Vercel Analytics.
        </p>
        <p className="text-base leading-relaxed text-mist">
          Vercel’s Privacy Notice says that, when Vercel processes information
          for a customer site, it can receive end-user IP address and location
          derived from IP address. Vercel’s runtime-log documentation lists
          different viewing windows by plan, including 1 hour on Hobby and 1 day
          on Pro. The live plan for this project was not visible from the public
          site:{" "}
          <Placeholder>
            [PLACEHOLDER: confirm the Vercel plan so the matching published log
            window can be named]
          </Placeholder>
          . Sources:{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://vercel.com/legal/privacy-notice"
          >
            https://vercel.com/legal/privacy-notice
          </a>{" "}
          and{" "}
          <a
            className="text-citrus underline-offset-4 hover:underline"
            href="https://vercel.com/docs/logs/runtime"
          >
            https://vercel.com/docs/logs/runtime
          </a>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Audience
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The app does not ask for age. Google’s Gemini API Additional Terms say
          the developer must be 18 or older and must not make an API client
          directed toward people under 18. Google’s API Services User Data
          Policy also has separate rules for child-directed apps that use Google
          Sign-In. The intended audience for this site is{" "}
          <Placeholder>[PLACEHOLDER: intended audience and age limit]</Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Changes
        </h2>
        <p className="text-base leading-relaxed text-mist">
          This draft was updated for owner review on 24 December 2026 after
          checking the live www.lune.global deployment and the official sources
          named above.
        </p>
        <p className="text-base leading-relaxed text-mist">
          <Link href="/" className="text-citrus underline-offset-4 hover:underline">
            Back to practice
          </Link>
        </p>
      </section>
    </main>
  );
}
