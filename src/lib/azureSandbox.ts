import type { ProjectFile } from "@/lib/types";

export type SandboxAction = "start" | "build" | "test";

type AzureSandboxResult = {
  state?: string;
  ok?: boolean;
  logs?: string[];
  files?: ProjectFile[];
};

function sandboxConfig() {
  const baseUrl = process.env.AZURE_MODEL_URL?.replace(/\/$/, "");
  const apiKey = process.env.AZURE_MODEL_API_KEY;
  return baseUrl && apiKey ? { baseUrl, apiKey } : null;
}

export function azureSandboxConfigured() {
  return Boolean(sandboxConfig());
}

export async function runSandboxAction(action: SandboxAction, sessionId: string, files: ProjectFile[], prompt?: string) {
  const config = sandboxConfig();
  if (!config) throw new Error("azure_sandbox_not_configured");
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/sandbox/run`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": config.apiKey,
        "ngrok-skip-browser-warning": "true",
      },
      body: JSON.stringify({ sessionId, action, files, ...(prompt ? { prompt } : {}) }),
      signal: AbortSignal.timeout(570_000),
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new Error("Azure sandbox run timed out. Try again or export the project locally.");
    }
    throw new Error("Azure sandbox is unreachable. Export the project locally and retry later.");
  }
  const data = await response.json().catch(() => ({})) as AzureSandboxResult & { detail?: string; message?: string };
  if (!response.ok) {
    throw new Error(data.detail ?? data.message ?? `Azure sandbox returned ${response.status}`);
  }
  return {
    state: "RUNNING" as const,
    ok: data.ok !== false,
    demo: false,
    machineId: "azure-opencode",
    logs: data.logs ?? ["Azure sandbox action completed."],
    files: data.files,
  };
}

export function sandboxErrorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "The Azure sandbox is unavailable.";
  if (/concurr|busy|queue/i.test(message)) {
    return { status: "COOLDOWN" as const, code: "sandbox_busy", message: "Azure sandbox is at its 10-session concurrency limit. Retry in a few seconds, or export the project locally." };
  }
  if (/timed out|timeout/i.test(message)) {
    return { status: "COOLDOWN" as const, code: "sandbox_timeout", message: "The Azure sandbox run timed out. Retry, simplify the project, or export it locally." };
  }
  if (message === "azure_sandbox_not_configured") {
    return { status: "STANDBY" as const, code: message, message: "Azure sandbox is not configured; the simulated sandbox remains available." };
  }
  return { status: "STANDBY" as const, code: "azure_sandbox_unavailable", message: message.slice(0, 500) };
}
