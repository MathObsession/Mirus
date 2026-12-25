import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { localAppSecret } from "@/lib/localAppSecret";

const hasGitHub = Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET);

export const { auth, handlers, signIn, signOut } = NextAuth({
  providers: hasGitHub
    ? [GitHub({
        clientId: process.env.GITHUB_ID,
        clientSecret: process.env.GITHUB_SECRET,
        // repo scope lets Mirus commit generated projects to the signed-in user's repositories.
        authorization: { params: { scope: "read:user user:email repo" } },
      })]
    : [],
  secret: localAppSecret(),
  trustHost: true,
  session: { strategy: "jwt" },
  callbacks: {
    async jwt({ token, account, profile }) {
      if (account?.provider === "github" && account.access_token) token.accessToken = account.access_token;
      if (account?.provider === "github" && profile && "id" in profile) token.githubId = String(profile.id);
      return token;
    },
    async session({ session, token }) {
      if (session.user) Object.assign(session.user, { id: String(token.githubId || token.sub || "") });
      Object.assign(session, { accessToken: typeof token.accessToken === "string" ? token.accessToken : undefined });
      return session;
    },
  },
});
