// POST /api/newsletter
// Newsletter signup. If BUTTONDOWN_API_KEY is set, subscribes the reader via
// Buttondown's authenticated API (server-side, so the key never reaches the
// browser). Either way, notifies the editorial team of the new signup.
//
// Request: { email, website? }
import { guard, fail, type ApiRequest, type ApiResponse } from "./_lib/http.js";
import { isEmail, isHoneypotFilled } from "./_lib/validate.js";
import { sendNotification } from "./_lib/email.js";

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const payload = await guard(req, res, { name: "newsletter", limit: 5, windowSec: 600 });
  if (!payload) return;

  if (isHoneypotFilled(payload)) {
    res.status(200).json({ ok: true, subscribed: false });
    return;
  }

  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  if (!isEmail(email)) return fail(res, 400, "A valid email is required");

  const buttondownKey = process.env.BUTTONDOWN_API_KEY;
  let subscribed = false;

  if (buttondownKey) {
    try {
      const r = await fetch("https://api.buttondown.email/v1/subscribers", {
        method: "POST",
        headers: {
          Authorization: `Token ${buttondownKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ email_address: email }),
        signal: AbortSignal.timeout(8000),
      });
      // 409/400 "already subscribed" still counts as success for the reader.
      const text = r.ok ? "" : await r.text().catch(() => "");
      subscribed = r.ok || /already/i.test(text);
      if (!subscribed) console.error("[api/newsletter] Buttondown error:", r.status, text);
    } catch (err) {
      console.error("[api/newsletter] Buttondown request failed:", err);
    }
  }

  const emailed = await sendNotification({
    subject: `New newsletter signup: ${email}`,
    text: `${email} just subscribed to the newsletter.\n\n${buttondownKey ? (subscribed ? "Synced to Buttondown." : "NOTE: Buttondown sync failed — add them manually.") : "NOTE: BUTTONDOWN_API_KEY not set — add them manually."}`,
  });

  // Don't tell the reader "you're in" if the address went nowhere.
  if (!subscribed && !emailed.ok) return fail(res, 503, "Signup is temporarily unavailable. Please try again later.");

  res.status(200).json({ ok: true, subscribed });
}
