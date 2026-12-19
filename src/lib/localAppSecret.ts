import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | undefined;

export function localAppSecret() {
  if (process.env.AUTH_SECRET) return process.env.AUTH_SECRET;
  if (process.env.QUOTA_HASH_SALT) return process.env.QUOTA_HASH_SALT;
  if (cached) return cached;
  const path = join(process.cwd(), ".data", "local_app_secret");
  try { cached = readFileSync(path, "utf8").trim(); }
  catch {
    const generated = randomBytes(32).toString("base64url");
    try {
      mkdirSync(join(process.cwd(), ".data"), { recursive: true, mode: 0o700 });
      writeFileSync(path, generated, { encoding: "utf8", mode: 0o600, flag: "wx" });
      cached = generated;
    } catch {
      try { cached = readFileSync(path, "utf8").trim(); }
      catch { cached = generated; }
    }
  }
  return cached;
}
