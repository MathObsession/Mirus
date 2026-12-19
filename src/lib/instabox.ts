import { readFile } from "node:fs/promises";
import { Sandbox } from "@insforge/instabox-sdk";
import type { ProjectFile } from "@/lib/types";
import { safeProjectFiles } from "@/lib/requestSecurity";

const workspaceRoot = "/data/home/workspaces";
const sessionPattern = /^[a-zA-Z0-9_-]{4,32}$/;
let sandboxPromise: Promise<Sandbox> | undefined;
let agentReady = false;

function apiKey() { return process.env.INSTABOX_API_KEY || process.env.INSTABOX_API || ""; }

export function instaboxConfigured() { return Boolean(apiKey()); }

function errorCode(error: unknown) {
  return error && typeof error === "object" && "code" in error ? String((error as { code?: unknown }).code) : "unknown";
}

async function connectOrCreate() {
  const key = apiKey();
  if (!key) throw new Error("instabox_not_configured");
  const options = { apiKey: key, operationTimeoutMs: 180_000, requestTimeoutMs: 90_000 };
  const existing = (await Sandbox.list({ apiKey: key })).find((item) => item.metadata?.app === "mirus");
  if (existing) return Sandbox.connect(existing.sandboxId, options);
  return Sandbox.create("agent-browser", {
    ...options,
    name: "mirus-agent",
    metadata: { app: "mirus", role: "judge-sandbox" },
    autoSuspendMs: 30 * 60 * 1000,
    vault: false,
  });
}

async function getSandbox() {
  if (!sandboxPromise) sandboxPromise = connectOrCreate().catch((error) => { sandboxPromise = undefined; throw error; });
  return sandboxPromise;
}

async function prepareAgent(sandbox: Sandbox) {
  if (agentReady) return;
  const helper = await readFile(`${process.cwd()}/instabox-agent/sandbox_helper.py`, "utf8");
  const bootstrap = await readFile(`${process.cwd()}/instabox-agent/bootstrap.sh`, "utf8");
  await sandbox.files.write("/data/home/mirus-agent/sandbox_helper.py", helper);
  await sandbox.files.write("/data/home/mirus-agent/bootstrap.sh", bootstrap);
  const result = await sandbox.commands.run("bash /data/home/mirus-agent/bootstrap.sh", { timeoutMs: 240_000 });
  if (result.exitCode !== 0) throw new Error(`sandbox_bootstrap_failed:${result.stderr || result.stdout}`);
  agentReady = true;
}

function workspacePath(sessionId: string) {
  if (!sessionPattern.test(sessionId)) throw new Error("invalid_session_id");
  return `${workspaceRoot}/${sessionId}`;
}

export async function runSandboxAction(action: "start" | "build" | "test", sessionId: string, files: ProjectFile[]) {
  if (!safeProjectFiles(files)) throw new Error("invalid_project_files");
  const sandbox = await getSandbox();
  await prepareAgent(sandbox);
  const workspace = workspacePath(sessionId);
  await sandbox.commands.run(`mkdir -p ${workspace}`, { timeoutMs: 30_000 });
  if (action === "start" || action === "build" || action === "test") {
    for (const file of files) await sandbox.files.write(`${workspace}/${file.path}`, file.content);
  }
  let result: { exitCode: number; stdout: string; stderr: string };
  try {
    result = await sandbox.commands.run(`python3 /data/home/mirus-agent/sandbox_helper.py --action ${action === "start" ? "scaffold" : action} --workspace ${workspace}`, { timeoutMs: 300_000 });
  } catch (error) {
    if (errorCode(error) !== "command_exit") throw error;
    const failure = error as { exitCode?: number; stdout?: string; stderr?: string };
    result = { exitCode: failure.exitCode ?? 1, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" };
  }
  let parsed: { ok?: boolean; logs?: string[]; helper?: string; files?: ProjectFile[] } | null = null;
  try { parsed = JSON.parse(result.stdout) as { ok?: boolean; logs?: string[]; helper?: string; files?: ProjectFile[] }; } catch { /* return raw bounded logs */ }
  return {
    state: "RUNNING" as const,
    ok: result.exitCode === 0 && parsed?.ok !== false,
    demo: false,
    machineId: sandbox.sandboxId,
    logs: parsed?.logs ?? [result.stdout || result.stderr || "Sandbox action completed."],
    helper: parsed?.helper,
    files: parsed?.files,
  };
}

export function sandboxErrorResponse(error: unknown) {
  const code = errorCode(error);
  const message = error instanceof Error ? error.message : "The InstaBox sandbox is unavailable.";
  if (["machine_cooldown", "cooldown", "machine_paused", "not_running"].includes(code)) return { status: "COOLDOWN" as const, code, message: "The InstaBox machine is cooling down. Try again in a few seconds, or export the project locally." };
  if (["rate_limited", "quota_exceeded", "no_capacity", "template_job_only"].includes(code)) return { status: "COOLDOWN" as const, code, message: "InstaBox is at its free-tier capacity or start limit. Export the project locally and retry later." };
  if (code === "instabox_not_configured") return { status: "STANDBY" as const, code, message: "INSTABOX_API_KEY is not configured; the simulated sandbox remains available." };
  return { status: "STANDBY" as const, code, message: message.slice(0, 500) };
}
