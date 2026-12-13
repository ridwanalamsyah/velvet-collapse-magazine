import { useState } from "react";
import { trackEvent } from "../utils/analytics";
import { postJson } from "../utils/postJson";

const BUTTONDOWN_USERNAME = import.meta.env.VITE_BUTTONDOWN_USERNAME as string | undefined;
// Order of preference: an explicit endpoint, the public Buttondown embed, and
// otherwise our own /api/newsletter (which syncs to Buttondown server-side
// when BUTTONDOWN_API_KEY is set and always emails the editors).
const NEWSLETTER_ENDPOINT =
  (import.meta.env.VITE_NEWSLETTER_ENDPOINT as string | undefined) || (BUTTONDOWN_USERNAME ? undefined : "/api/newsletter");

export function NewsletterForm() {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [msg, setMsg] = useState("");
  const [website, setWebsite] = useState(""); // honeypot, hidden from humans

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.includes("@")) {
      setStatus("err");
      setMsg("Invalid email.");
      return;
    }
    setStatus("loading");

    // 1. Custom server endpoint (preferred — keeps API key server-side).
    //    See scripts/buttondown-worker.js for a Cloudflare Worker template.
    if (NEWSLETTER_ENDPOINT) {
      try {
        await postJson(NEWSLETTER_ENDPOINT, { email, website });
        setStatus("ok");
        setMsg("Welcome. Check your inbox to confirm.");
        setEmail("");
        trackEvent("newsletter_subscribed", { source: "endpoint" });
      } catch (err) {
        setStatus("err");
        setMsg(err instanceof Error ? err.message : "Failed to subscribe. Please try again later.");
      }
      return;
    }

    // 2. Public Buttondown embed (no secret required, uses username only).
    if (BUTTONDOWN_USERNAME) {
      try {
        const r = await fetch(`https://buttondown.email/api/emails/embed-subscribe/${BUTTONDOWN_USERNAME}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ email }).toString(),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setStatus("ok");
        setMsg("Welcome. Check your inbox to confirm.");
        setEmail("");
        trackEvent("newsletter_subscribed", { source: "embed" });
      } catch {
        setStatus("err");
        setMsg("Failed to subscribe. Please try again later.");
      }
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <div className="flex items-center border-b rule-soft py-2">
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="email@example.com"
          aria-label="Email address for the newsletter"
          autoComplete="email"
          className="flex-1 bg-transparent outline-none text-sm placeholder:text-ink/40"
        />
        <button type="submit" disabled={status === "loading"} className="kicker hover:underline disabled:opacity-50">
          {status === "loading" ? "…" : "SUBSCRIBE"}
        </button>
      </div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={(e) => setWebsite(e.target.value)} />
      {status === "ok" && <p role="status" className="text-xs text-muted">{msg}</p>}
      {status === "err" && <p role="alert" className="text-xs text-accent">{msg}</p>}
      <p className="text-xs text-muted">New editions + selected essays. Free.</p>
    </form>
  );
}
