"use client";

export type VaultSettings = { provider: string; apiKey: string; model: string; baseUrl: string };
const key = "mirus.byok.v1";
export const providerPresets = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1" },
  { id: "gemini", name: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta" },
  { id: "openrouter", name: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { id: "groq", name: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { id: "custom", name: "Custom OpenAI-Compatible", baseUrl: "" },
];
export const emptyVault: VaultSettings = { provider: "openai", apiKey: "", model: "", baseUrl: providerPresets[0].baseUrl };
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
  if (!value.apiKey || !value.model || !value.baseUrl) throw new Error("Save your API key, model, and provider in Compute & API first.");
  return { "x-byok-api-key": value.apiKey, "x-byok-provider": value.provider, "x-byok-model": value.model, "x-byok-base-url": value.baseUrl };
}
