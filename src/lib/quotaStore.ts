import { createHash, randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { auth } from "@/lib/auth";
import { localAppSecret } from "@/lib/localAppSecret";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const WEEK_SECONDS = 7 * 24 * 60 * 60;
const storePath = join(process.cwd(), ".data", "weekly_quota.json");
type QuotaRecord = { usedAt: number; resetsAt: number };
type LocalState = { users: Record<string, QuotaRecord>; reservations: Record<string, { token: string; expiresAt: number }> };
type QuotaResult = { allowed: boolean; remaining: 0 | 1; resetsAt: string | null; reservation?: string; busy?: boolean };

function salt() {
  return process.env.QUOTA_HASH_SALT || localAppSecret();
}

function hashIp(ip: string) {
  return createHash("sha256").update(`${salt()}:${ip}`).digest("hex");
}

export async function quotaIdentity(request: Request, signedVisitorId: string) {
  let githubId = "anonymous";
  if (process.env.GITHUB_ID && process.env.GITHUB_SECRET) {
    try {
      const session = await auth();
      const sessionUser = session?.user as ({ id?: string } | undefined);
      githubId = sessionUser?.id || "anonymous";
    } catch { /* visitor quotas remain available when optional auth is offline */ }
  }
  const forwarded = request.headers.get("x-forwarded-for")?.split(",", 1)[0]?.trim();
  const ip = forwarded || request.headers.get("x-real-ip") || "local";
  return createHash("sha256").update(`${signedVisitorId}:${githubId}:${hashIp(ip)}`).digest("hex");
}

function redisUrl() { return process.env.QUOTA_REDIS_URL?.replace(/\/$/, ""); }
function redisHeaders() { return { Authorization: `Bearer ${process.env.QUOTA_REDIS_TOKEN}`, "Content-Type": "application/json" }; }
function redisKey(identity: string, suffix: "use" | "lock") { return `mirus:weekly:${identity}:${suffix}`; }

async function redisCommand(parts: Array<string | number>) {
  const url = redisUrl();
  if (!url || !process.env.QUOTA_REDIS_TOKEN) throw new Error("Redis quota is not configured");
  const response = await fetch(url, { method: "POST", headers: redisHeaders(), body: JSON.stringify(parts), signal: AbortSignal.timeout(2200), cache: "no-store" });
  if (!response.ok) throw new Error("Redis quota backend unavailable");
  const result = await response.json() as { result?: unknown; error?: string };
  if (result.error) throw new Error("Redis quota command failed");
  return result.result;
}

const reserveScript = "local used=redis.call('GET',KEYS[1]); if used then local ttl=redis.call('TTL',KEYS[1]); return {'used',used,ttl} end; local locked=redis.call('GET',KEYS[2]); if locked then local ttl=redis.call('TTL',KEYS[2]); return {'busy',ttl} end; redis.call('SET',KEYS[2],ARGV[1],'EX',ARGV[2],'NX'); return {'ok'}";
const commitScript = "if redis.call('GET',KEYS[2]) ~= ARGV[1] then return 0 end; redis.call('SET',KEYS[1],ARGV[2],'EX',ARGV[3]); redis.call('DEL',KEYS[2]); return 1";
const releaseScript = "if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) else return 0 end";

function resultFor(record?: QuotaRecord): QuotaResult {
  if (!record || record.resetsAt <= Date.now()) return { allowed: true, remaining: 1, resetsAt: null };
  return { allowed: false, remaining: 0, resetsAt: new Date(record.resetsAt).toISOString() };
}

async function withLocalLock<T>(work: () => Promise<T>): Promise<T> {
  await mkdir(dirname(storePath), { recursive: true });
  const lockPath = `${storePath}.lock`;
  let lock;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try { lock = await open(lockPath, "wx", 0o600); break; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      try {
        const info = await readFile(lockPath, "utf8");
        if (Date.now() - Number(info) > 15_000) await unlink(lockPath);
      } catch { /* another process removed it */ }
      await new Promise((resolve) => setTimeout(resolve, 25 + Math.min(100, attempt * 3)));
    }
  }
  if (!lock) throw new Error("Local quota store is busy");
  try { await lock.writeFile(String(Date.now())); return await work(); }
  finally { await lock.close(); await unlink(lockPath).catch(() => undefined); }
}

async function readLocal(): Promise<LocalState> {
  try {
    const parsed = JSON.parse(await readFile(/*turbopackIgnore: true*/ storePath, "utf8")) as Partial<LocalState>;
    return { users: parsed.users || {}, reservations: parsed.reservations || {} };
  } catch { return { users: {}, reservations: {} }; }
}

function pruneLocal(state: LocalState) {
  const now = Date.now();
  for (const [identity, record] of Object.entries(state.users)) if (!record?.resetsAt || record.resetsAt <= now) delete state.users[identity];
  for (const [identity, reservation] of Object.entries(state.reservations)) if (!reservation?.expiresAt || reservation.expiresAt <= now) delete state.reservations[identity];
}

async function writeLocal(state: LocalState) {
  await mkdir(dirname(storePath), { recursive: true });
  const temporary = `${storePath}.${process.pid}.${randomUUID()}.tmp`;
  await open(temporary, "w", 0o600).then(async (file) => { await file.writeFile(JSON.stringify(state)); await file.close(); });
  await rename(temporary, storePath);
}

export async function quotaStatus(identity: string): Promise<QuotaResult> {
  if (redisUrl() && process.env.QUOTA_REDIS_TOKEN) {
    try {
      const value = await redisCommand(["GET", redisKey(identity, "use")]);
      if (value) return resultFor({ usedAt: Number(value), resetsAt: Number(value) + WEEK_MS });
      return { allowed: true, remaining: 1, resetsAt: null };
    } catch { /* persistent KV can fail over to local single-instance storage */ }
  }
  return withLocalLock(async () => {
    const state = await readLocal();
    pruneLocal(state);
    const record = state.users[identity];
    await writeLocal(state);
    return resultFor(record);
  });
}

export async function reserveQuota(identity: string): Promise<QuotaResult> {
  const token = randomUUID();
  if (redisUrl() && process.env.QUOTA_REDIS_TOKEN) {
    try {
      const value = await redisCommand(["EVAL", reserveScript, 2, redisKey(identity, "use"), redisKey(identity, "lock"), token, 900]);
      const row = Array.isArray(value) ? value.map(String) : [];
      if (row[0] === "used") {
        const timestamp = Number(row[1]);
        return { allowed: false, remaining: 0, resetsAt: new Date(timestamp + WEEK_MS).toISOString() };
      }
      if (row[0] === "busy") return { allowed: false, remaining: 0, resetsAt: new Date(Date.now() + Math.max(1, Number(row[1])) * 1000).toISOString(), busy: true };
      if (row[0] === "ok") return { allowed: true, remaining: 1, resetsAt: null, reservation: token };
      throw new Error("Quota reservation failed");
    } catch { /* persistent KV can fail over to local single-instance storage */ }
  }
  return withLocalLock(async () => {
    const state = await readLocal();
    pruneLocal(state);
    const result = resultFor(state.users[identity]);
    if (!result.allowed) return result;
    const reservation = state.reservations[identity];
    if (reservation && reservation.expiresAt > Date.now()) return { allowed: false, remaining: 0, resetsAt: new Date(reservation.expiresAt).toISOString(), busy: true };
    state.reservations[identity] = { token: `local:${token}`, expiresAt: Date.now() + 900_000 };
    await writeLocal(state);
    return { ...result, reservation: `local:${token}` };
  });
}

export async function commitQuota(identity: string, token: string) {
  const usedAt = Date.now();
  const localToken = token.startsWith("local:") ? token.slice("local:".length) : null;
  if (!localToken && redisUrl() && process.env.QUOTA_REDIS_TOKEN) {
    try { return Number(await redisCommand(["EVAL", commitScript, 2, redisKey(identity, "use"), redisKey(identity, "lock"), token, usedAt, WEEK_SECONDS])) === 1; }
    catch { /* fall back to local persistence if the KV service disappears */ }
  }
  return withLocalLock(async () => {
    const state = await readLocal();
    pruneLocal(state);
    if (state.reservations[identity]?.token !== `local:${localToken ?? token}`) return false;
    state.users[identity] = { usedAt, resetsAt: usedAt + WEEK_MS };
    delete state.reservations[identity];
    await writeLocal(state);
    return true;
  });
}

export async function releaseQuota(identity: string, token: string) {
  const localToken = token.startsWith("local:") ? token.slice("local:".length) : null;
  if (!localToken && redisUrl() && process.env.QUOTA_REDIS_TOKEN) {
    try { return Number(await redisCommand(["EVAL", releaseScript, 1, redisKey(identity, "lock"), token])) === 1; }
    catch { /* a local reservation may have been used after the KV service failed */ }
  }
  return withLocalLock(async () => {
    const state = await readLocal();
    pruneLocal(state);
    if (state.reservations[identity]?.token !== `local:${localToken ?? token}`) return false;
    delete state.reservations[identity];
    await writeLocal(state);
    return true;
  });
}
