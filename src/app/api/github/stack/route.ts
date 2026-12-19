import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { sanitizeProductValue } from "@/lib/productLanguage";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!process.env.GITHUB_ID || !process.env.GITHUB_SECRET) return NextResponse.json({ signedIn: false, configured: false, repositories: [], languages: [] });
  try {
    const session = await auth();
    const accessToken = (session as (typeof session & { accessToken?: string }) | null)?.accessToken;
    if (!session?.user || !accessToken) return NextResponse.json({ signedIn: false, configured: true, repositories: [], languages: [] });
    const response = await fetch("https://api.github.com/user/repos?per_page=100&sort=updated&visibility=all", { headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, signal: AbortSignal.timeout(5000), cache: "no-store" });
    if (!response.ok) return NextResponse.json({ signedIn: true, configured: true, repositories: [], languages: [], message: "GitHub repositories could not be loaded." }, { status: 502 });
    const rows = await response.json() as Array<{ name?: string; language?: string | null; private?: boolean; html_url?: string; description?: string | null }>;
    const languages = new Map<string, number>();
    for (const repo of rows) if (repo.language) languages.set(repo.language, (languages.get(repo.language) ?? 0) + 1);
    return NextResponse.json(sanitizeProductValue({ signedIn: true, configured: true, repositories: rows.slice(0, 40).map((repo) => ({ name: repo.name, language: repo.language ?? "Other", private: Boolean(repo.private), url: repo.html_url, description: repo.description ?? "" })), languages: [...languages.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })) }), { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ signedIn: false, configured: true, repositories: [], languages: [], message: "GitHub is temporarily unavailable." }, { status: 503 });
  }
}
