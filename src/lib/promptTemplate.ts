import type { Blueprint } from "@/lib/types";

export function buildEngineeringPrompt(blueprint: Blueprint, customSpark = "") {
  return `ASSIGNED PROJECT
${customSpark.trim() || blueprint.thesis}

Build this exact project end-to-end. Choose the right shape for the brief: a frontend web app, a full-stack app with a backend API, a local desktop/CLI app, or a Python GUI app (Tkinter, Pygame, or Matplotlib) when a local app fits better than a website. Keep it runnable: include a README with exact run instructions and keep the first release to one narrow end-to-end flow.

CORE ENGINE WIRING
${blueprint.corePrimitives.map((item) => `- ${item.name}: ${item.description}`).join("\n")}

MODULAR EXTENSIONS
${blueprint.modularExtensions.map((item) => `- ${item.name}: ${item.description}`).join("\n") || "- No optional extensions."}

PREVIEW TOOL (REQUIRED)
Before you finish, run ./mirus-preview. For web apps and Python GUI apps this opens the result in the user's Preview tab. Do not claim the preview is open unless mirus-preview ran successfully. Python GUI apps must keep a visible main window that renders quickly (no long blocking startup dialogs) so the preview screenshot can capture it.

HARD RULES
- Work only on this assigned project. Do not take requests to create unrelated new apps in the terminal; only fixes and preview requests for this project.
- Write files in small tool calls (under ~150 lines or ~6,000 characters per call). For large files, create the first part, then append the rest with edits — never emit one huge write payload.
- Never delete files. No rm, unlink, rmdir, or shell deletion — edit or overwrite existing files instead.
- Never diagnose or treat medical conditions; health projects organize user/clinician-provided information with synthetic data only.

DATA & LATENCY CONSTRAINTS
Keep the first release bounded and easy to test. Bound payload sizes and make retries idempotent.

48-HOUR MVP SCOPE
Deliver one narrow end-to-end user flow, one persisted record, and one documented failure path. Defer optional extensions behind clear interfaces.`;
}
