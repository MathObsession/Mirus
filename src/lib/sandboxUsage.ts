// Daily sandbox allowances, persisted in Neon Postgres when DATABASE_URL is
// set (shared by the Deployxa and Vercel deployments, survives restarts).
// Falls back to in-process maps when DATABASE_URL is absent (local dev).
// Every account gets 200K tokens and 5h of sandbox session time per UTC day.
// Midnight-eve bonus: during the last hour before UTC midnight (23:00 UTC)
// the token allowance doubles, refreshing the remaining pool for late users.

export const TOKEN_DAILY_LIMIT = 200_000;
export const SANDBOX_DAILY_SECONDS = 5 * 60 * 60;

type DayRecord = { date: string; tokens: number; seconds: number };

const records = new Map<string, DayRecord>();
const suspendedMem = new Set<string>();
const heartbeatsMem = new Map<string, number>();

export function accountKey(email: string | null | undefined, sessionId?: string) {
  return email?.trim() ? `email:${email.trim().toLowerCase()}` : `session:${sessionId || "anon"}`;
}

function utcDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function tokenLimitFor(record: DayRecord, now = new Date()) {
  return record.date === utcDate(now) && now.getUTCHours() === 23 ? TOKEN_DAILY_LIMIT * 2 : TOKEN_DAILY_LIMIT;
}

function buildStatus(rec: DayRecord, suspended: boolean) {
  const tokenLimit = tokenLimitFor(rec);
  return {
    tokensUsedToday: rec.tokens,
    tokenLimit,
    tokensRemaining: Math.max(0, tokenLimit - rec.tokens),
    bonusActive: tokenLimit > TOKEN_DAILY_LIMIT,
    sandboxSecondsToday: Math.floor(rec.seconds),
    sandboxLimitSeconds: SANDBOX_DAILY_SECONDS,
    sandboxSecondsRemaining: Math.max(0, SANDBOX_DAILY_SECONDS - Math.floor(rec.seconds)),
    suspended,
  };
}

// ---- in-memory fallback ----

function memRecordFor(key: string) {
  const date = utcDate();
  let rec = records.get(key);
  if (!rec || rec.date !== date) {
    rec = { date, tokens: 0, seconds: 0 };
    records.set(key, rec);
  }
  return rec;
}

// ---- Neon backing store ----

import { neon } from "@neondatabase/serverless";

type Sql = ReturnType<typeof neon>;
let sqlCache: Sql | null = null;
let schemaReady: Promise<void> | null = null;

function getSql(): Sql | null {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) return null;
  if (!sqlCache) sqlCache = neon(url);
  return sqlCache;
}

async function ensureSchema(sql: Sql) {
  if (!schemaReady) {
    schemaReady = (async () => {
      await sql`CREATE TABLE IF NOT EXISTS quota_days (account_key TEXT NOT NULL, date TEXT NOT NULL, tokens BIGINT NOT NULL DEFAULT 0, seconds DOUBLE PRECISION NOT NULL DEFAULT 0, PRIMARY KEY (account_key, date))`;
      await sql`CREATE TABLE IF NOT EXISTS suspended_accounts (account_key TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await sql`CREATE TABLE IF NOT EXISTS sandbox_heartbeats (id TEXT PRIMARY KEY, account_key TEXT NOT NULL, last_seen_ms BIGINT NOT NULL)`;
    })();
  }
  return schemaReady;
}

async function dbStatus(sql: Sql, key: string) {
  await ensureSchema(sql);
  const date = utcDate();
  await sql`INSERT INTO quota_days (account_key, date, tokens, seconds) VALUES (${key}, ${date}, 0, 0) ON CONFLICT (account_key, date) DO NOTHING`;
  const rows = (await sql`SELECT tokens, seconds FROM quota_days WHERE account_key = ${key} AND date = ${date}`) as unknown as Array<{ tokens: number | string; seconds: number }>;
  const susp = (await sql`SELECT 1 AS ok FROM suspended_accounts WHERE account_key = ${key}`) as unknown as unknown[];
  const row = rows[0];
  return buildStatus(
    { date, tokens: Number(row?.tokens ?? 0), seconds: Number(row?.seconds ?? 0) },
    susp.length > 0,
  );
}

async function dbAdd(sql: Sql, key: string, tokens: number, seconds: number) {
  await ensureSchema(sql);
  const date = utcDate();
  await sql`INSERT INTO quota_days (account_key, date, tokens, seconds) VALUES (${key}, ${date}, ${tokens}, ${seconds}) ON CONFLICT (account_key, date) DO UPDATE SET tokens = quota_days.tokens + EXCLUDED.tokens, seconds = quota_days.seconds + EXCLUDED.seconds`;
}

// ---- public API (async; uses Neon when DATABASE_URL is set) ----

export async function usageStatus(key: string) {
  const sql = getSql();
  if (sql) return dbStatus(sql, key);
  return buildStatus(memRecordFor(key), suspendedMem.has(key));
}

export async function recordTokens(key: string, amount: number) {
  if (!(amount > 0)) return;
  const capped = Math.min(amount, 1_000_000);
  const sql = getSql();
  if (sql) { await dbAdd(sql, key, capped, 0); return; }
  memRecordFor(key).tokens += capped;
}

export async function recordSandboxSeconds(key: string, amount: number) {
  if (!(amount > 0)) return;
  const capped = Math.min(amount, SANDBOX_DAILY_SECONDS);
  const sql = getSql();
  if (sql) { await dbAdd(sql, key, 0, capped); return; }
  memRecordFor(key).seconds += capped;
}

export async function heartbeat(key: string, id: string) {
  const now = Date.now();
  const sql = getSql();
  if (sql) {
    await ensureSchema(sql);
    const rows = (await sql`SELECT last_seen_ms FROM sandbox_heartbeats WHERE id = ${id}`) as unknown as Array<{ last_seen_ms: number }>;
    const last = rows[0]?.last_seen_ms;
    await sql`INSERT INTO sandbox_heartbeats (id, account_key, last_seen_ms) VALUES (${id}, ${key}, ${now}) ON CONFLICT (id) DO UPDATE SET last_seen_ms = EXCLUDED.last_seen_ms, account_key = EXCLUDED.account_key`;
    if (last) await dbAdd(sql, key, 0, Math.min(120, Math.max(0, (now - Number(last)) / 1000)));
    return dbStatus(sql, key);
  }
  const last = heartbeatsMem.get(id);
  heartbeatsMem.set(id, now);
  if (last) memRecordFor(key).seconds += Math.min(120, Math.max(0, (now - last) / 1000));
  return buildStatus(memRecordFor(key), suspendedMem.has(key));
}

export async function endHeartbeat(id: string) {
  const sql = getSql();
  if (sql) {
    await ensureSchema(sql);
    await sql`DELETE FROM sandbox_heartbeats WHERE id = ${id}`;
    return;
  }
  heartbeatsMem.delete(id);
}

export async function suspendAccount(key: string) {
  const sql = getSql();
  if (sql) {
    await ensureSchema(sql);
    await sql`INSERT INTO suspended_accounts (account_key) VALUES (${key}) ON CONFLICT (account_key) DO NOTHING`;
    return;
  }
  suspendedMem.add(key);
}

export async function isSuspended(key: string) {
  const sql = getSql();
  if (sql) {
    await ensureSchema(sql);
    const rows = (await sql`SELECT 1 AS ok FROM suspended_accounts WHERE account_key = ${key}`) as unknown as unknown[];
    return rows.length > 0;
  }
  return suspendedMem.has(key);
}
