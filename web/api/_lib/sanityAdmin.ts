// Server-only Sanity clients. SANITY_WRITE_TOKEN (no VITE_ prefix) is never
// bundled into client JS. All writes (submissions, letters, orders,
// reactions) go through the functions in /api instead of the browser.
import { createClient, type SanityClient } from "@sanity/client";

const API_VERSION = "2024-10-01";

function config() {
  return {
    projectId: process.env.SANITY_PROJECT_ID ?? process.env.VITE_SANITY_PROJECT_ID,
    dataset: process.env.SANITY_DATASET ?? process.env.VITE_SANITY_DATASET ?? "production",
    token: process.env.SANITY_WRITE_TOKEN,
    // Test hook only: point the client at a local fake Sanity API.
    ...(process.env.SANITY_API_HOST ? { apiHost: process.env.SANITY_API_HOST, useProjectHostname: false } : {}),
  };
}

/** Write-capable client, or null when SANITY_WRITE_TOKEN isn't configured. */
export function getSanityAdmin(): SanityClient | null {
  const cfg = config();
  if (!cfg.projectId || !cfg.token) return null;
  return createClient({ ...cfg, apiVersion: API_VERSION, useCdn: false });
}

/** Read client (uses the token when present, so it also sees private docs). */
export function getSanityReader(): SanityClient | null {
  const cfg = config();
  if (!cfg.projectId) return null;
  return createClient({ ...cfg, apiVersion: API_VERSION, useCdn: false });
}

/**
 * The dataset is public, so anyone can query documents with a plain id.
 * Documents whose id contains a dot ("orders.abc") are only readable with a
 * token, which keeps customer names, addresses and phone numbers private.
 * Studio still lists and edits them normally.
 */
export function privateId(prefix: "orders" | "submissions" | "letters"): string {
  return `${prefix}.${crypto.randomUUID()}`;
}
