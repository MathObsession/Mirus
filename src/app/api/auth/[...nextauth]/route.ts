import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { handlers } from "@/lib/auth";

function enabled() {
  return Boolean(process.env.GITHUB_ID && process.env.GITHUB_SECRET);
}

export async function GET(request: NextRequest) {
  return enabled() ? handlers.GET(request) : NextResponse.json({ error: "github_auth_disabled", message: "GitHub sign-in is optional and is not configured." }, { status: 404 });
}

export async function POST(request: NextRequest) {
  return enabled() ? handlers.POST(request) : NextResponse.json({ error: "github_auth_disabled", message: "GitHub sign-in is optional and is not configured." }, { status: 404 });
}
