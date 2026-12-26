// Server-side daily sandbox allowances for this deployment (in-memory).
// Every account gets 200K tokens and 5h of sandbox session time per UTC day.
// Midnight-eve bonus: during the last hour before UTC midnight (23:00 UTC)
// the token allowance doubles, refreshing the remaining pool for late users.

export const TOKEN_DAILY_LIMIT = 200_000;
export const SANDBOX_DAILY_SECONDS = 5 * 60 * 60;

type DayRecord = { date: string; tokens: number; seconds: number };

const records = new Map<string, DayRecord>();
const suspended = new Set<string>();
const heartbeats = new Map<string, number>();

export function accountKey(email: string | null | undefined, sessionId?: string) {
  return email?.trim() ? `email:${email.trim().toLowerCase()}` : `session:${sessionId || "anon"}`;
}

function utcDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

function tokenLimitFor(record: DayRecord, now = new Date()) {
  return record.date === utcDate(now) && now.getUTCHours() === 23 ? TOKEN_DAILY_LIMIT * 2 : TOKEN_DAILY_LIMIT;
}

function recordFor(key: string) {
  const date = utcDate();
  let rec = records.get(key);
  if (!rec || rec.date !== date) {
    rec = { date, tokens: 0, seconds: 0 };
    records.set(key, rec);
  }
  return rec;
}

export function usageStatus(key: string) {
  const rec = recordFor(key);
  const tokenLimit = tokenLimitFor(rec);
  return {
    tokensUsedToday: rec.tokens,
    tokenLimit,
    tokensRemaining: Math.max(0, tokenLimit - rec.tokens),
    bonusActive: tokenLimit > TOKEN_DAILY_LIMIT,
    sandboxSecondsToday: rec.seconds,
    sandboxLimitSeconds: SANDBOX_DAILY_SECONDS,
    sandboxSecondsRemaining: Math.max(0, SANDBOX_DAILY_SECONDS - rec.seconds),
    suspended: suspended.has(key),
  };
}

export function recordTokens(key: string, amount: number) {
  if (amount > 0) recordFor(key).tokens += Math.min(amount, 1_000_000);
}

export function recordSandboxSeconds(key: string, amount: number) {
  if (amount > 0) recordFor(key).seconds += Math.min(amount, SANDBOX_DAILY_SECONDS);
}

export function heartbeat(key: string, id: string) {
  const now = Date.now();
  const last = heartbeats.get(id);
  heartbeats.set(id, now);
  if (last) recordSandboxSeconds(key, Math.min(120, Math.max(0, (now - last) / 1000)));
  return usageStatus(key);
}

export function endHeartbeat(id: string) {
  heartbeats.delete(id);
}

export function suspendAccount(key: string) {
  suspended.add(key);
}

export function isSuspended(key: string) {
  return suspended.has(key);
}

export function tokensExceeded(key: string) {
  return usageStatus(key).tokensRemaining <= 0;
}

export function sandboxTimeExceeded(key: string) {
  return usageStatus(key).sandboxSecondsRemaining <= 0;
}
