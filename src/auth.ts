import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const googleId =
  process.env.GOOGLE_CLIENT_ID || process.env.AUTH_GOOGLE_ID || "";
const googleSecret =
  process.env.GOOGLE_CLIENT_SECRET || process.env.AUTH_GOOGLE_SECRET || "";

export const googleConfigured = Boolean(googleId && googleSecret);

const authSecret =
  process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || "";

// Auth.js reads AUTH_URL. On Vercel, fall back to the deployment host when unset.
if (!process.env.AUTH_URL?.trim()) {
  const vercelHost = (
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    process.env.VERCEL_URL ||
    ""
  )
    .trim()
    .replace(/^https?:\/\//, "");
  if (vercelHost) {
    process.env.AUTH_URL = `https://${vercelHost}`;
  }
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: googleConfigured
    ? [
        Google({
          clientId: googleId,
          clientSecret: googleSecret,
        }),
      ]
    : [],
  // Never ship a public fallback secret — bind AUTH_SECRET for hosted/prod.
  ...(authSecret ? { secret: authSecret } : {}),
  trustHost: true,
  pages: {
    signIn: "/",
  },
  callbacks: {
    jwt({ token, account, profile }) {
      if (account?.provider === "google") {
        if (!profile?.sub || profile.sub !== account.providerAccountId || profile.email_verified !== true)
          throw new Error("Google did not verify this identity");
        token.sub = "oidc:" + profile.sub;
      }
      return token;
    },
    session({ session, token }) {
      if (session.user && token.sub) {
        session.user.id = token.sub;
      }
      return session;
    },
  },
});
