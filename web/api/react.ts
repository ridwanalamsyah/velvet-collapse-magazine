// POST /api/react
//
// Stores a GLOBAL like/dislike count per article, so every visitor sees the
// same number. The Sanity write token lives ONLY in this server-side function
// (SANITY_WRITE_TOKEN, no VITE_ prefix -> never bundled into client JS).
//
// Request: { articleId, next: label | null, previous: label | null }
//
// Abuse protection: per-IP rate limit (see _lib/rateLimit.ts), same-origin
// check, and the target must be a published *article* — the endpoint can't
// be used to write fields onto any other document.
import { guard, fail, type ApiRequest, type ApiResponse } from "./_lib/http.js";
import { getSanityAdmin } from "./_lib/sanityAdmin.js";

// Reaction labels are editor-configurable (Sanity Settings -> reactionLabels),
// so we can't hardcode "Like"/"Dislike" here. Instead we allow-list the
// *shape* of a label to stop anyone from injecting a patch path via the
// request body (e.g. "x.evilField" or "__proto__").
const LABEL_PATTERN = /^[\p{L}\p{N} '’!?-]{1,24}$/u;
// Published Sanity ids: no "drafts." / "versions." prefix, no path segments.
const ARTICLE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function isValidLabel(value: unknown): value is string {
  return typeof value === "string" && LABEL_PATTERN.test(value) && value !== "__proto__";
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const body = await guard(req, res, { name: "react", limit: 30, windowSec: 60 });
  if (!body) return;

  const sanity = getSanityAdmin();
  if (!sanity) return fail(res, 500, "Server is not configured for reactions yet (missing SANITY_WRITE_TOKEN).");

  const { articleId, next, previous } = body;

  if (typeof articleId !== "string" || !ARTICLE_ID_PATTERN.test(articleId)) return fail(res, 400, "articleId is required");
  if (next !== null && !isValidLabel(next)) return fail(res, 400, "invalid `next` label");
  if (previous !== null && !isValidLabel(previous)) return fail(res, 400, "invalid `previous` label");
  if (next === previous) return fail(res, 400, "`next` and `previous` must differ");

  try {
    const type = await sanity.fetch<string | null>(`*[_id == $id][0]._type`, { id: articleId });
    if (type !== "article") {
      return fail(res, 404, "Article not found in Sanity. Reactions only work on real, published Sanity documents.");
    }

    let patch = sanity.patch(articleId);
    if (previous) {
      const path = `reactionCounts.${previous}`;
      patch = patch.setIfMissing({ [path]: 0 }).dec({ [path]: 1 });
    }
    if (next) {
      const path = `reactionCounts.${next}`;
      patch = patch.setIfMissing({ [path]: 0 }).inc({ [path]: 1 });
    }

    const result = await patch.commit({ returnDocuments: true, autoGenerateArrayKeys: false });
    const counts: Record<string, number> = { ...((result as { reactionCounts?: Record<string, number> })?.reactionCounts ?? {}) };

    // Clamp any stray negative values (can only happen if two conflicting
    // requests race each other) so the UI never shows "-1".
    for (const key of Object.keys(counts)) {
      if (typeof counts[key] === "number" && counts[key] < 0) counts[key] = 0;
    }

    res.status(200).json({ counts });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[api/react] failed:", message);
    fail(res, 500, "Failed to save reaction");
  }
}
