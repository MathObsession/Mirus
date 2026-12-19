import type { Blueprint, ProjectFile } from "@/lib/types";
import { safeProjectFiles } from "@/lib/requestSecurity";

export async function gatewayRequest<T>(path: string, body?: unknown, timeout = 90_000): Promise<T> {
  const base = process.env.C1_BLOOM_SERVER_URL?.replace(/\/$/, "");
  if (!base) throw new Error("Remote inference is not configured.");
  const response = await fetch(`${base}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "x-c1-bloom-secret": process.env.C1_BLOOM_API_SECRET ?? "" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout), cache: "no-store", redirect: "error",
  });
  if (!response.ok) throw new Error(`Remote inference returned HTTP ${response.status}.`);
  return response.json() as Promise<T>;
}

export async function gatewayHealth() {
  try {
    const value = await gatewayRequest<{ ok?: boolean; lowUsage?: boolean; memoryOk?: boolean; promptChatActive?: number; code9bActive?: number; code9bAvailable?: boolean; queueDepth?: number }>("/health", undefined, 2500);
    return { remoteAvailable: value.ok === true, remoteLowUsage: value.ok === true && value.lowUsage === true && value.memoryOk === true && value.code9bAvailable === true && (value.promptChatActive ?? 4) <= 1 && value.code9bActive === 0 && value.queueDepth === 0 };
  } catch { return { remoteAvailable: false, remoteLowUsage: false }; }
}

export function blueprintContext(blueprint: Blueprint) {
  const { sampleFiles: _sampleFiles, ...context } = blueprint;
  void _sampleFiles;
  return context;
}

export async function gatewayChat(blueprint: Blueprint, files: ProjectFile[], message: string) {
  const value = await gatewayRequest<{ answer?: string; edit?: { path: string; content: string; summary?: string } }>("/chat", { blueprint: blueprintContext(blueprint), files, message });
  if (typeof value.answer !== "string") throw new Error("Remote chat returned no answer.");
  const edit = value.edit && safeProjectFiles([value.edit]) ? { ...value.edit, summary: String(value.edit.summary ?? "Suggested project edit").slice(0, 180) } : undefined;
  return { answer: value.answer.slice(0, 5000), edit, source: "gateway" as const };
}
