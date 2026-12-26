"use client";

export type VaultSettings = { provider: string; apiKey: string; model: string; baseUrl: string };
const key = "mirus.byok.v1";
export const providerPresets = [
  { id: "opencode", name: "OpenCode Zen (free models)", baseUrl: "https://opencode.ai/inference/openai/v1", model: "deepseek-v4.1-flash-free" },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-5.5" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", model: "claude-sonnet-5-6" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-3.8-flash" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-5.5" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "custom", name: "Custom OpenAI-Compatible", baseUrl: "", model: "" },
];
export const emptyVault: VaultSettings = { provider: "openai", apiKey: "", model: "gpt-5.5", baseUrl: "https://api.openai.com/v1" };
export function loadVault(): VaultSettings {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null") as VaultSettings | null;
    return value && ["provider", "apiKey", "model", "baseUrl"].every((field) => typeof value[field as keyof VaultSettings] === "string") ? value : emptyVault;
  } catch { return emptyVault; }
}
export function saveVault(value: VaultSettings) { localStorage.setItem(key, JSON.stringify(value)); }
export function clearVault() { localStorage.removeItem(key); }
export function byokHeaders() {
  const value = loadVault();
  if (!value.apiKey || !value.model || !value.baseUrl) throw new Error("Save your API key, model, and provider in Settings first.");
  return { "x-byok-api-key": value.apiKey, "x-byok-provider": value.provider, "x-byok-model": value.model, "x-byok-base-url": value.baseUrl };
}
export function sandboxByokPayload(): { byokBaseUrl: string; byokModel: string; byokApiKey: string } | null {
  const value = loadVault();
  if (!value.baseUrl || !value.model) return null;
  if (!value.apiKey && value.provider !== "opencode") return null;
  return { byokBaseUrl: value.baseUrl, byokModel: value.model, byokApiKey: value.apiKey };
}
