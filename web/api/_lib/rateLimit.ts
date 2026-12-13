// Fixed-window rate limiter.
//
// If UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN are set, counts are
// shared across every serverless instance via Upstash Redis (free tier is
// plenty for this site). Otherwise it falls back to an in-memory counter,
// which only limits per warm instance — still enough to stop a single script
// hammering the endpoint, but not a distributed attack.

type Result = { ok: true } | { ok: false; retryAfterSec: number };

const memory = new Map<string, { count: number; resetAt: number }>();

function memoryLimit(key: string, limit: number, windowSec: number): Result {
  const now = Date.now();
  // Opportunistic cleanup so the map can't grow without bound.
  if (memory.size > 5000) {
    for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  }
  const entry = memory.get(key);
  if (!entry || entry.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return { ok: true };
  }
  entry.count += 1;
  if (entry.count > limit) return { ok: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  return { ok: true };
}

async function upstashLimit(url: string, token: string, key: string, limit: number, windowSec: number): Promise<Result> {
  const bucket = `rl:${key}:${Math.floor(Date.now() / (windowSec * 1000))}`;
  const r = await fetch(`${url.replace(/\/$/, "")}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify([
      ["INCR", bucket],
      ["EXPIRE", bucket, String(windowSec)],
    ]),
    signal: AbortSignal.timeout(2000),
  });
  if (!r.ok) throw new Error(`Upstash HTTP ${r.status}`);
  const data = (await r.json()) as Array<{ result?: number }>;
  const count = Number(data[0]?.result ?? 0);
  if (count > limit) return { ok: false, retryAfterSec: windowSec };
  return { ok: true };
}

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<Result> {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    try {
      return await upstashLimit(url, token, key, limit, windowSec);
    } catch (err) {
      console.error("[rateLimit] Upstash failed, falling back to memory:", err);
    }
  }
  return memoryLimit(key, limit, windowSec);
}

/** Test hook. */
export function _resetMemoryRateLimit(): void {
  memory.clear();
}
