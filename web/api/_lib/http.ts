// Shared request/response helpers for the serverless functions in /api.
//
// Every handler goes through `guard()` first, which enforces:
//   - POST only
//   - same-origin browser requests (a form on another site cannot post here)
//   - a per-IP rate limit
//   - a JSON body
// so the individual handlers only deal with their own validation.
import { rateLimit } from "./rateLimit.js";

export type ApiRequest = {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
};

export type ApiResponse = {
  status(code: number): ApiResponse;
  json(body: unknown): void;
  setHeader(name: string, value: string): void;
};

export function header(req: ApiRequest, name: string): string | undefined {
  const v = req.headers[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
}

export function clientIp(req: ApiRequest): string {
  const fwd = header(req, "x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return header(req, "x-real-ip") ?? "unknown";
}

function allowedOrigins(req: ApiRequest): Set<string> {
  const out = new Set<string>();
  const host = header(req, "x-forwarded-host") ?? header(req, "host");
  if (host) {
    out.add(`https://${host}`);
    out.add(`http://${host}`);
  }
  for (const o of (process.env.ALLOWED_ORIGINS ?? "").split(",")) {
    const t = o.trim().replace(/\/$/, "");
    if (t) out.add(t);
  }
  const site = process.env.SITE_URL ?? process.env.VITE_SITE_URL;
  if (site) out.add(site.replace(/\/$/, ""));
  return out;
}

/**
 * Browsers always send `Origin` on a cross-site POST, so rejecting a
 * mismatching Origin blocks other websites from submitting forms through our
 * API. Requests without Origin (curl, server-to-server) pass this check and
 * are held back by the rate limit instead.
 */
export function isAllowedOrigin(req: ApiRequest): boolean {
  const origin = header(req, "origin");
  if (!origin) return true;
  return allowedOrigins(req).has(origin.replace(/\/$/, ""));
}

export function parseJson(req: ApiRequest): Record<string, unknown> | null {
  try {
    const raw = typeof req.body === "string" ? JSON.parse(req.body) : (req.body ?? {});
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function fail(res: ApiResponse, status: number, error: string): void {
  res.status(status).json({ error });
}

type GuardOptions = {
  /** Bucket name for the rate limiter, e.g. "orders". */
  name: string;
  /** Max requests per IP per window. */
  limit: number;
  /** Window length in seconds. */
  windowSec: number;
};

/**
 * Runs the common checks. Returns the parsed JSON body, or null after it has
 * already sent an error response.
 */
export async function guard(req: ApiRequest, res: ApiResponse, opts: GuardOptions): Promise<Record<string, unknown> | null> {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    fail(res, 405, "Method not allowed");
    return null;
  }
  if (!isAllowedOrigin(req)) {
    fail(res, 403, "Cross-origin requests are not allowed");
    return null;
  }

  const rl = await rateLimit(`${opts.name}:${clientIp(req)}`, opts.limit, opts.windowSec);
  if (!rl.ok) {
    res.setHeader("Retry-After", String(rl.retryAfterSec));
    fail(res, 429, "Too many requests. Please wait a moment and try again.");
    return null;
  }

  const body = parseJson(req);
  if (!body) {
    fail(res, 400, "Invalid JSON body");
    return null;
  }
  return body;
}
