// POST /api/submit
// Handles both "pitch" and "letter" submissions from web/src/pages/Submit.tsx.
// Writes to Sanity server-side (write token never touches the browser) and
// emails the editorial team so they don't have to keep checking Sanity Studio.
//
// Request: { mode: "pitch" | "letter", name, email, title?, body, website? }
import { guard, fail, type ApiRequest, type ApiResponse } from "./_lib/http.js";
import { isEmail, isHoneypotFilled, oneLine, optionalString, requiredString } from "./_lib/validate.js";
import { getSanityAdmin, privateId } from "./_lib/sanityAdmin.js";
import { sendNotification } from "./_lib/email.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const payload = await guard(req, res, { name: "submit", limit: 5, windowSec: 600 });
  if (!payload) return;

  if (isHoneypotFilled(payload)) {
    res.status(200).json({ ok: true });
    return;
  }

  const mode = payload.mode;
  if (mode !== "pitch" && mode !== "letter") return fail(res, 400, "mode must be 'pitch' or 'letter'");
  const isPitch = mode === "pitch";

  const name = requiredString(payload.name, 200);
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  const title = optionalString(payload.title, 300);
  const body = requiredString(payload.body, 20000);

  if (!name) return fail(res, 400, "Name is required (max 200 characters).");
  if (!isEmail(email)) return fail(res, 400, "A valid email is required.");
  if (title === false) return fail(res, 400, "Title is too long (max 300 characters).");
  if (!body) return fail(res, 400, "Message is required (max 20,000 characters).");

  const doc = {
    _id: privateId(isPitch ? "submissions" : "letters"),
    _type: isPitch ? "submission" : "letter",
    name,
    email,
    title: title ?? "",
    body,
    submittedAt: new Date().toISOString(),
  };

  const client = getSanityAdmin();
  let sanitySaved = false;
  if (client) {
    try {
      await client.create(doc);
      sanitySaved = true;
    } catch (err) {
      console.error("[api/submit] Sanity write failed:", err);
    }
  }

  const emailResult = await sendNotification({
    subject: isPitch ? `New pitch: ${oneLine(title || "(no title)")} — from ${oneLine(name, 80)}` : `New letter from ${oneLine(name, 80)}`,
    text: `From: ${name} <${email}>\n\n${title ? `Title: ${title}\n\n` : ""}${body}\n\n---\n${sanitySaved ? "Saved to Sanity." : "NOTE: could not save to Sanity — this email is the only record."}`,
    replyTo: email,
  });

  if (!sanitySaved && !emailResult.ok) return fail(res, 503, "Failed to save submission");

  res.status(200).json({ ok: true, savedToSanity: sanitySaved, emailed: emailResult.ok });
}
