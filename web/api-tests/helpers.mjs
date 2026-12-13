// Test helpers for the /api handlers. The handlers are compiled by
// `npm run test:api` (tsc -p tsconfig.api.json) into BUILD_DIR as real Node
// ESM — the same way Vercel runs them — so a broken import fails here too.
import http from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
export const BUILD_DIR = path.resolve(here, "../node_modules/.cache/api-build/api");

export async function loadHandler(name) {
  const mod = await import(path.join(BUILD_DIR, `${name}.js`));
  return mod.default;
}

let ipCounter = 0;
/** A fresh client IP per request, so tests don't trip each other's rate limit. */
export function freshIp() {
  ipCounter += 1;
  return `10.0.${Math.floor(ipCounter / 250)}.${ipCounter % 250}`;
}

export function makeReq({ method = "POST", body, headers = {}, ip } = {}) {
  return {
    method,
    body,
    headers: {
      host: "velvet.test",
      origin: "https://velvet.test",
      "x-forwarded-for": ip ?? freshIp(),
      ...headers,
    },
  };
}

export function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(b) {
      this.body = b;
    },
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
  };
  return res;
}

export async function call(handler, reqOpts) {
  const res = makeRes();
  await handler(makeReq(reqOpts), res);
  return res;
}

/**
 * Replaces global fetch (used for Resend, Buttondown, DOKU, Google, Upstash).
 * `routes` maps a URL prefix to a function returning { status, json }.
 * Unmatched URLs throw, so a test can't silently reach the internet.
 */
export function stubFetch(routes) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, init, body: init.body ? JSON.parse(init.body) : undefined });
    for (const [prefix, fn] of Object.entries(routes)) {
      if (u.startsWith(prefix)) {
        const { status = 200, json = {} } = (await fn(u, init)) ?? {};
        return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
      }
    }
    throw new Error(`Unexpected fetch in test: ${u}`);
  };
  return { calls, restore: () => (globalThis.fetch = original) };
}

/**
 * Minimal fake Sanity HTTP API. @sanity/client talks to it over plain HTTP
 * via SANITY_API_HOST. `query(groq, params)` decides what a GROQ query
 * returns; every mutation is recorded in `mutations`.
 */
export async function startFakeSanity({ query = () => null, failMutations = false } = {}) {
  const mutations = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const send = (status, body) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.pathname.includes("/data/query/")) {
      let groq = url.searchParams.get("query");
      const params = {};
      for (const [k, v] of url.searchParams) if (k.startsWith("$")) params[k.slice(1)] = JSON.parse(v);
      if (!groq && raw) {
        const b = JSON.parse(raw);
        groq = b.query;
        Object.assign(params, b.params ?? {});
      }
      return send(200, { result: query(groq, params), ms: 1 });
    }

    if (url.pathname.includes("/data/mutate/")) {
      if (failMutations) return send(500, { error: "boom" });
      const body = JSON.parse(raw);
      mutations.push(...body.mutations);
      const documents = body.mutations.map((m) => m.create ?? m.createOrReplace ?? { _id: m.patch?.id, reactionCounts: { Like: 1 } });
      return send(200, {
        transactionId: "tx1",
        results: documents.map((d) => ({ id: d._id, operation: "create" })),
        documents,
      });
    }
    send(404, { error: "not found" });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  return {
    host: `http://127.0.0.1:${port}`,
    mutations,
    close: () => new Promise((r) => server.close(r)),
  };
}

export function setEnv(vars) {
  const prev = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => setEnv(prev);
}

/** Clears every env var the handlers read, so tests start from a known state. */
export function clearApiEnv() {
  return setEnv({
    SANITY_PROJECT_ID: undefined,
    VITE_SANITY_PROJECT_ID: undefined,
    SANITY_DATASET: undefined,
    VITE_SANITY_DATASET: undefined,
    SANITY_WRITE_TOKEN: undefined,
    SANITY_API_HOST: undefined,
    RESEND_API_KEY: undefined,
    NOTIFY_EMAILS: undefined,
    BUTTONDOWN_API_KEY: undefined,
    DOKU_CHECKOUT_ENDPOINT: undefined,
    VITE_DOKU_CHECKOUT_ENDPOINT: undefined,
    DOKU_CHECKOUT_SECRET: undefined,
    GOOGLE_TTS_API_KEY: undefined,
    UPSTASH_REDIS_REST_URL: undefined,
    UPSTASH_REDIS_REST_TOKEN: undefined,
    ALLOWED_ORIGINS: undefined,
    SITE_URL: undefined,
    VITE_SITE_URL: undefined,
  });
}
