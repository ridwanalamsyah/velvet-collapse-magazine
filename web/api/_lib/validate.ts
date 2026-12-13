// Small input validators shared by the API handlers. Every field that ends up
// in Sanity or an email is checked here: type, trimmed, length-capped.

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;

export function isEmail(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && EMAIL_RE.test(v);
}

/** Trimmed string within `max` characters, or undefined if absent/empty. */
export function optionalString(v: unknown, max: number): string | undefined | false {
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string") return false;
  const t = v.trim();
  if (t.length > max) return false;
  return t || undefined;
}

/** Trimmed, non-empty string within `max` characters, or false. */
export function requiredString(v: unknown, max: number): string | false {
  const r = optionalString(v, max);
  return typeof r === "string" ? r : false;
}

/** For email subjects/headers: no line breaks, capped. */
export function oneLine(s: string, max = 150): string {
  return s.replace(/[\r\n\t]+/g, " ").slice(0, max);
}

/**
 * Hidden "website" form field. Real visitors never see it, so a value means
 * a bot filled the form in.
 */
export function isHoneypotFilled(body: Record<string, unknown>): boolean {
  return typeof body.website === "string" && body.website.trim().length > 0;
}
