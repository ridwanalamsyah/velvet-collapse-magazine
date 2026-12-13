import { useState } from "react";
import { SEO } from "../components/SEO";
import { postJson } from "../utils/postJson";

type Mode = "pitch" | "letter";

export function SubmitPage({ mode = "pitch" }: { mode?: Mode }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ok" | "err">("idle");
  const [msg, setMsg] = useState("");
  const [website, setWebsite] = useState(""); // honeypot, hidden from humans

  const isPitch = mode === "pitch";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name || !email || !body) { setStatus("err"); setMsg("All required fields must be filled in."); return; }
    setStatus("loading");
    try {
      await postJson("/api/submit", { mode, name, email, title, body, website });
      setStatus("ok");
      setMsg(isPitch ? "Pitch sent. The editorial team will reach out within 1–2 weeks if it's a fit." : "Thanks. Your letter will be reviewed by the editorial team.");
      setName(""); setEmail(""); setTitle(""); setBody("");
    } catch (err) {
      setStatus("err");
      setMsg(`${err instanceof Error ? err.message : "Failed to send."} You can also email submissions@velcolmagazine.com.`);
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-5 md:px-0 pt-6 md:pt-14 pb-10">
      <SEO title={isPitch ? "Submit pitch" : "Letters to editor"} />
      <header className="border-b rule-soft pb-6 mb-8">
        <p className="kicker text-accent">{isPitch ? "SUBMIT PITCH" : "LETTERS TO EDITOR"}</p>
        <h1 className="headline-display text-4xl md:text-5xl mt-2">
          {isPitch ? "Got a story you think we should run?" : "Feedback, corrections, or thoughts."}
        </h1>
        <p className="text-muted mt-3">
          {isPitch
            ? "Send a short pitch. No need for a full draft — 2–4 paragraphs on who, what, and why now is enough. The editorial team reads every submission."
            : "Addressed to the editors. Selected letters will be published in an upcoming edition."}
        </p>
      </header>
      {status === "ok" ? (
        <div className="border rule-soft p-6">
          <p className="kicker text-accent">SENT</p>
          <p className="mt-3">{msg}</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <input className="w-full border rule-soft bg-transparent px-3 py-2" placeholder="Name" aria-label="Name" autoComplete="name" required value={name} onChange={(e) => setName(e.target.value)} />
          <input className="w-full border rule-soft bg-transparent px-3 py-2" placeholder="Email" aria-label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          {isPitch && <input className="w-full border rule-soft bg-transparent px-3 py-2" placeholder="Pitch title (working)" aria-label="Pitch title" value={title} onChange={(e) => setTitle(e.target.value)} />}
          <textarea className="w-full border rule-soft bg-transparent px-3 py-2" rows={10} required aria-label={isPitch ? "Pitch" : "Letter"} placeholder={isPitch ? "Pitch — who is the subject, what is the conflict, why now, and what evidence have you collected." : "Write your letter here."} value={body} onChange={(e) => setBody(e.target.value)} />
          <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={(e) => setWebsite(e.target.value)} />
          <button type="submit" disabled={status === "loading"} className="bg-ink text-paper px-4 py-3 kicker disabled:opacity-50">
            {status === "loading" ? "SENDING…" : isPitch ? "SEND PITCH" : "SEND LETTER"}
          </button>
          {status === "err" && <p role="alert" className="text-xs text-accent">{msg}</p>}
        </form>
      )}
    </div>
  );
}
