import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { localAppSecret } from "@/lib/localAppSecret";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const token = await getToken({ req: request, secret: localAppSecret() });
  const accessToken = (token as { accessToken?: string } | null)?.accessToken;
  if (!accessToken) {
    return NextResponse.json({ error: "github_not_connected", message: "Sign in with GitHub to list repositories." }, { status: 401 });
  }
  const response = await fetch("https://api.github.com/user/repos?type=owner&per_page=100&sort=updated", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null);
  if (!response || !response.ok) {
    return NextResponse.json({ error: "github_repos_failed", message: "GitHub repositories could not be loaded. Sign in again to grant repo access." }, { status: 502 });
  }
  const data = await response.json() as Array<{ full_name?: string; name?: string; private?: boolean; default_branch?: string }>;
  const repos = data
    .filter((repo) => repo.full_name && repo.name)
    .map((repo) => ({ fullName: repo.full_name!, name: repo.name!, private: Boolean(repo.private), defaultBranch: repo.default_branch || "main" }));
  return NextResponse.json({ repos }, { headers: { "Cache-Control": "no-store" } });
}
