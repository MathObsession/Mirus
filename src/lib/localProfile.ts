const PREFIX = "mirus.profile.v1";

export type LocalProfile = { username?: string; occupation?: string; done?: boolean };

/** Profiles are per account, not per browser, so switching accounts re-onboards. */
export async function localProfileKey(): Promise<string> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store" });
    const session = response.ok
      ? await response.json() as { user?: { email?: string | null; name?: string | null } }
      : null;
    const id = session?.user?.email || session?.user?.name;
    return id ? `${PREFIX}:${id}` : `${PREFIX}:guest`;
  } catch {
    return `${PREFIX}:guest`;
  }
}

export function readProfile(key: string): LocalProfile | null {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") as LocalProfile | null;
  } catch {
    return null;
  }
}

export function writeProfile(key: string, value: Required<LocalProfile>) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch { /* storage is optional */ }
}
