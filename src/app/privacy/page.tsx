import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy draft — Plume",
  description:
    "Draft privacy notice for Plume, prepared for owner review. Unresolved facts are marked as placeholders.",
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
        This is a draft notice for Plume on{" "}
        <span className="text-paper">https://www.lune.global</span>. It describes
        what the current app code and the live site were observed to do on 24
        December 2026. It is not a finished legal policy. Facts that could not
        be confirmed are marked as placeholders.
      </p>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Who runs Plume
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The public site name used here is Plume / lune.global. The operator’s
          legal name, mailing address, and privacy contact are{" "}
          <Placeholder>[PLACEHOLDER: operator identity and contact]</Placeholder>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          Applicable law, the operator’s country, and any required legal bases
          are <Placeholder>[PLACEHOLDER: jurisdiction and legal basis]</Placeholder>
          . This draft does not claim compliance with a privacy law.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          What this app is for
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
          The site offers Google sign-in. On 24 December 2026,{" "}
          <span className="text-paper">https://www.lune.global/api/auth/status</span>{" "}
          reported that Google login was configured. Starting sign-in sent the
          browser to Google’s account page and asked for the scopes{" "}
          <span className="text-paper">openid</span>,{" "}
          <span className="text-paper">profile</span>, and{" "}
          <span className="text-paper">email</span>. The callback address used
          by the live site was{" "}
          <span className="text-paper">
            https://www.lune.global/api/auth/callback/google
          </span>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          After Google sign-in, the app can receive your Google account id,
          name, email, and profile image URL. The navigation can show your name
          or email, and it can load the profile image from the URL Google
          provides. Saved writing and chat, when storage works, are keyed to
          that Google account as <span className="text-paper">google:</span> plus
          the account id, or the email if no id is present.
        </p>
        <p className="text-base leading-relaxed text-mist">
          The app keeps the signed-in session in an Auth.js cookie. The code
          does not set its own session lifetime. Auth.js documentation for this
          library lists a default session lifetime of 30 days when the app does
          not override it. This draft did not complete a Google login, so the
          signed-in cookie itself was not inspected on the live site:{" "}
          <Placeholder>
            [PLACEHOLDER: confirm signed-in session cookie name and lifetime on
            the live site]
          </Placeholder>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          Sign out is available in the navigation after login. Signing out of
          Plume does not by itself sign you out of Google.
        </p>
        <p className="text-base leading-relaxed text-mist">
          What Google stores from the sign-in, and for how long, is controlled
          by Google:{" "}
          <Placeholder>
            [PLACEHOLDER: Google account / OAuth retention and sharing]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Practice text
        </h2>
        <p className="text-base leading-relaxed text-mist">
          Text you type for a rewrite, a chat message, or a word lookup is sent
          to Plume’s server so the app can answer. Unsigned visitors still send
          that text to the server. For unsigned visitors, rewrite, chat, and
          gloss currently use the app’s local fallback instead of Gemini.
        </p>
        <p className="text-base leading-relaxed text-mist">
          If you are signed in with Google, rewrite, chat, and some word lookups
          can send that practice text to an AI provider. On the live Vercel
          site, the public status endpoints reported Gemini as configured, and
          Groq and OpenAI as not configured. The code can fall back to Groq or
          OpenAI if those keys are set later.
        </p>
        <p className="text-base leading-relaxed text-mist">
          When Gemini is used, the server sends the practice text to Google’s
          Generative Language API. What Google keeps from those requests is{" "}
          <Placeholder>
            [PLACEHOLDER: Gemini / Google AI Studio retention and use of prompt
            text]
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
          English sound-alike spellings shown as text, such as bohn-ZHOOR. This
          draft did not complete a signed-in browser session, so a later check
          should confirm that the live pages still never ask for microphone
          access:{" "}
          <Placeholder>
            [PLACEHOLDER: confirm live pages never request microphone or audio
            recording]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Saved writing and chat
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The code can save Écrire rewrites and Parler chats in a Postgres
          database: conversation title, timestamps, message text, and rewrite
          notes such as intent and issues. Each owner is limited to 50
          conversations, and each conversation to 200 stored messages. Chat
          history can be deleted from the Parler sidebar. The Écrire sidebar
          can reopen past rewrites; it does not show a delete control.
        </p>
        <p className="text-base leading-relaxed text-mist">
          On Vercel, the code requires <span className="text-paper">DATABASE_URL</span>{" "}
          for that storage. On 24 December 2026,{" "}
          <span className="text-paper">GET /api/conversations</span> on
          www.lune.global returned HTTP 500 with the message that{" "}
          <span className="text-paper">DATABASE_URL</span> is required on Vercel
          so conversations persist. That means hosted conversation storage was
          not working on the live site at that check. Which database vendor
          will be used, and whether storage is added later, is{" "}
          <Placeholder>
            [PLACEHOLDER: database provider, region, and whether conversation
            storage will be enabled]
          </Placeholder>
          .
        </p>
        <p className="text-base leading-relaxed text-mist">
          How long saved conversations are kept, and how a person can ask for
          deletion of an account or of all saved text, is{" "}
          <Placeholder>
            [PLACEHOLDER: conversation retention and deletion process]
          </Placeholder>
          . The code deletes a chat when the Parler delete control is used. It
          does not show an automatic expiry for conversation rows.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Cookies
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The live site set these cookies during this check. Cookie values are
          not listed here.
        </p>
        <ul className="list-disc space-y-2 pl-5 text-base leading-relaxed text-mist">
          <li>
            <span className="text-paper">__Host-authjs.csrf-token</span> and{" "}
            <span className="text-paper">__Secure-authjs.callback-url</span>:
            Auth.js sign-in cookies. Observed as Secure, HttpOnly, SameSite=Lax.
            No expiry date was shown, so they behave as browser-session cookies.
          </li>
          <li>
            <span className="text-paper">plume_owner</span>: a signed anonymous
            browser id used to attach saved conversations to “This browser”
            when you are not signed in. Observed Max-Age 31536000 seconds (365
            days), Secure, HttpOnly, SameSite=lax. On the live check this cookie
            was issued even though conversation storage then failed.
          </li>
          <li>
            <span className="text-paper">plume_rl</span>: a signed browser id
            used for rate limits. Observed Max-Age 2592000 seconds (30 days),
            Secure, HttpOnly, SameSite=lax.
          </li>
          <li>
            <span className="text-paper">plume_anki_session</span>: set only
            after a successful AnkiWeb connect. The code stores an encrypted
            Anki host key, username, connection time, and sync endpoint. The
            code sets a 14-day lifetime, HttpOnly, SameSite=lax, and Secure in
            production. Disconnect clears this cookie. The Anki password is sent
            to AnkiWeb to obtain the host key; the password is not stored in
            the cookie.
          </li>
        </ul>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Browser storage and offline cache
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The app stores practice progress in this browser’s local storage under{" "}
          <span className="text-paper">plume_progress_v1</span>: XP, level,
          streak, last practice date, and correction count. It also stores two
          display toggles: <span className="text-paper">plume_gloss_en</span> and{" "}
          <span className="text-paper">plume_pronunciation</span>. Word meanings
          looked up during a visit are kept in page memory only.
        </p>
        <p className="text-base leading-relaxed text-mist">
          In production, the site can register a service worker that caches
          some same-origin pages and icons for offline use. The service worker
          does not cache <span className="text-paper">/api/</span> routes.
          Clearing site data in the browser removes local storage and that
          cache.
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          AnkiWeb
        </h2>
        <p className="text-base leading-relaxed text-mist">
          If you connect AnkiWeb, you type your Anki username and password on
          Plume. The server sends those credentials to AnkiWeb, then keeps the
          returned host key in the encrypted cookie described above. Sync
          downloads deck and note data so the site can show your cards. Saving
          a card uploads notes to the AnkiWeb deck named Plume · Appris. Anki
          review grades on Réviser stay in the current page session and are not
          written back to AnkiWeb.
        </p>
        <p className="text-base leading-relaxed text-mist">
          AnkiWeb’s own handling of your collection is{" "}
          <Placeholder>
            [PLACEHOLDER: AnkiWeb retention and account terms]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Hosting and other services
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The live site is served by Vercel. Response headers included{" "}
          <span className="text-paper">Server: Vercel</span>. Fonts used by the
          page were served from the site itself as font files. This check did
          not see the homepage load Google Fonts from fonts.googleapis.com.
        </p>
        <p className="text-base leading-relaxed text-mist">
          Hosting logs, IP addresses, and analytics are{" "}
          <Placeholder>
            [PLACEHOLDER: Vercel logs, IP addresses, analytics, and retention]
          </Placeholder>
          . The app code searched for this draft does not add a separate
          analytics script, and it does not read visitor IP headers for rate
          limits. That does not prove the host keeps no request logs.
        </p>
        <p className="text-base leading-relaxed text-mist">
          The same app code can also run on a Cursor-hosted address, where a
          Cursor sign-in identity may be used instead of Google. That hosted
          path is separate from www.lune.global. Whether that host is in scope
          for this notice is{" "}
          <Placeholder>
            [PLACEHOLDER: whether lun.apps.grok.bot is covered by this notice]
          </Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Children
        </h2>
        <p className="text-base leading-relaxed text-mist">
          The app does not ask for age. Whether Plume is intended for children,
          and any age limit, is{" "}
          <Placeholder>[PLACEHOLDER: intended audience and age limit]</Placeholder>
          .
        </p>
      </section>

      <section className="mt-10 space-y-3">
        <h2 className="brand-display text-2xl font-bold text-paper">
          Changes
        </h2>
        <p className="text-base leading-relaxed text-mist">
          This draft was prepared for owner review on 24 December 2026. A later
          published notice should replace placeholders with confirmed facts.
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
