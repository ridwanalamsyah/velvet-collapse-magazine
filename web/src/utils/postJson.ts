// POST JSON to one of our own /api functions and surface the server's error
// message (it is written for readers, e.g. "A valid email is required.").
export async function postJson<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let data: unknown = null;
  try {
    data = await r.json();
  } catch {
    /* non-JSON (e.g. the SPA fallback when /api isn't deployed) */
  }
  if (!r.ok || data === null) {
    const msg = data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
      ? (data as { error: string }).error
      : r.status === 429
        ? "Too many attempts. Please wait a few minutes and try again."
        : "Something went wrong. Please try again.";
    throw new Error(msg);
  }
  return data as T;
}
