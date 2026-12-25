import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { localAppSecret } from "@/lib/localAppSecret";
import { safeProjectFiles, validatePostRequest } from "@/lib/requestSecurity";
import type { ProjectFile } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const repoPattern = /^[\w.-]+\/[\w.-]+$/;
const branchPattern = /^[A-Za-z0-9._/-]+$/;

async function githubFetch(accessToken: string, path: string, init?: RequestInit) {
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
    signal: AbortSignal.timeout(60_000),
  });
}

export async function POST(request: NextRequest) {
  const securityError = validatePostRequest(request);
  if (securityError) return securityError;
  const token = await getToken({ req: request, secret: localAppSecret() });
  const accessToken = (token as { accessToken?: string } | null)?.accessToken;
  if (!accessToken) {
    return NextResponse.json({ error: "github_not_connected", message: "Sign in with GitHub to commit. If you signed in before repo access was added, sign out and sign in again." }, { status: 401 });
  }
  const body = await request.json().catch(() => ({})) as { repo?: unknown; files?: unknown; message?: unknown; branch?: unknown };
  const repo = typeof body.repo === "string" ? body.repo.trim() : "";
  const files = body.files as ProjectFile[] | undefined;
  const message = (typeof body.message === "string" && body.message.trim() ? body.message.trim() : "Mirus sketch").slice(0, 200);
  if (!repoPattern.test(repo) || !safeProjectFiles(files)) {
    return NextResponse.json({ error: "invalid_request", message: "Provide a valid owner/repo and a safe project file tree." }, { status: 400 });
  }
  let branch = typeof body.branch === "string" && branchPattern.test(body.branch) ? body.branch : "";
  if (!branch) {
    const repoResponse = await githubFetch(accessToken, `/repos/${repo}`).catch(() => null);
    if (!repoResponse || !repoResponse.ok) {
      return NextResponse.json({ error: "github_repo_lookup_failed", message: "Repository not found or not accessible with your GitHub sign-in." }, { status: 502 });
    }
    const repoData = await repoResponse.json() as { default_branch?: string };
    branch = repoData.default_branch || "main";
  }

  const committed: string[] = [];
  const failed: string[] = [];
  let lastCommitUrl: string | undefined;
  for (const file of files) {
    try {
      const encodedPath = file.path.split("/").map(encodeURIComponent).join("/");
      const existing = await githubFetch(accessToken, `/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`);
      const sha = existing.ok ? (await existing.json() as { sha?: string }).sha : undefined;
      if (existing.status !== 404 && !existing.ok && existing.status !== 422) {
        failed.push(file.path);
        continue;
      }
      const putResponse = await githubFetch(accessToken, `/repos/${repo}/contents/${encodedPath}`, {
        method: "PUT",
        body: JSON.stringify({
          message,
          content: Buffer.from(file.content, "utf8").toString("base64"),
          branch,
          ...(sha ? { sha } : {}),
        }),
      });
      if (!putResponse.ok) {
        failed.push(file.path);
        continue;
      }
      const putData = await putResponse.json() as { commit?: { html_url?: string } };
      lastCommitUrl = putData.commit?.html_url ?? lastCommitUrl;
      committed.push(file.path);
    } catch {
      failed.push(file.path);
    }
  }

  if (!committed.length) {
    return NextResponse.json({ error: "github_commit_failed", message: "No files could be committed. Check repo access and try again.", failed }, { status: 502 });
  }
  return NextResponse.json({
    ok: failed.length === 0,
    partial: failed.length > 0,
    repo,
    branch,
    committed,
    failed,
    url: lastCommitUrl,
    message: failed.length ? `Committed ${committed.length} file(s); ${failed.length} failed.` : `Committed ${committed.length} file(s) to ${repo}@${branch}.`,
  }, { headers: { "Cache-Control": "no-store" } });
}
