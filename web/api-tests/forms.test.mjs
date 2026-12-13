// /api/submit, /api/newsletter, /api/react, /api/tts
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { call, clearApiEnv, loadHandler, setEnv, startFakeSanity, stubFetch } from "./helpers.mjs";

const submit = await loadHandler("submit");
const newsletter = await loadHandler("newsletter");
const react = await loadHandler("react");
const tts = await loadHandler("tts");

const RESEND = "https://api.resend.com/";
let restoreEnv;
let fetchStub;
beforeEach(() => {
  restoreEnv = clearApiEnv();
  fetchStub = stubFetch({ [RESEND]: () => ({}) });
});
afterEach(() => {
  fetchStub.restore();
  restoreEnv();
});

const pitch = { mode: "pitch", name: "Budi", email: "budi@example.com", title: "Buruh pabrik", body: "Isi pitch." };

test("submit: validates mode, email and length", async () => {
  assert.equal((await call(submit, { body: { ...pitch, mode: "article" } })).statusCode, 400);
  assert.equal((await call(submit, { body: { ...pitch, email: "x" } })).statusCode, 400);
  assert.equal((await call(submit, { body: { ...pitch, body: "a".repeat(20001) } })).statusCode, 400);
});

test("submit: stores a private submission and emails the editors", async () => {
  const sanity = await startFakeSanity();
  setEnv({ SANITY_PROJECT_ID: "test", SANITY_WRITE_TOKEN: "sk_test", SANITY_API_HOST: sanity.host, RESEND_API_KEY: "re_test" });
  try {
    const res = await call(submit, { body: { ...pitch, _type: "article", name: "Budi\r\nBcc: x@y.z" } });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    const doc = sanity.mutations[0].create;
    assert.equal(doc._type, "submission");
    assert.match(doc._id, /^submissions\./);
    const mail = fetchStub.calls.find((c) => c.url.startsWith(RESEND)).body;
    assert.doesNotMatch(mail.subject, /[\r\n]/, "no header injection through the subject");
  } finally {
    await sanity.close();
  }
});

test("submit: letters get their own private id prefix", async () => {
  const sanity = await startFakeSanity();
  setEnv({ SANITY_PROJECT_ID: "test", SANITY_WRITE_TOKEN: "sk_test", SANITY_API_HOST: sanity.host });
  try {
    const res = await call(submit, { body: { ...pitch, mode: "letter" } });
    assert.equal(res.statusCode, 200);
    assert.match(sanity.mutations[0].create._id, /^letters\./);
    assert.equal(sanity.mutations[0].create._type, "letter");
  } finally {
    await sanity.close();
  }
});

test("submit: 503 when nothing is configured, so the reader isn't told it worked", async () => {
  fetchStub.restore();
  fetchStub = stubFetch({});
  const res = await call(submit, { body: pitch });
  assert.equal(res.statusCode, 503);
});

test("newsletter: subscribes via Buttondown server-side", async () => {
  fetchStub.restore();
  fetchStub = stubFetch({ "https://api.buttondown.email/": () => ({ status: 201 }), [RESEND]: () => ({}) });
  setEnv({ BUTTONDOWN_API_KEY: "bd_test", RESEND_API_KEY: "re_test" });
  const res = await call(newsletter, { body: { email: "a@b.co" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.subscribed, true);
  const bd = fetchStub.calls.find((c) => c.url.startsWith("https://api.buttondown.email/"));
  assert.equal(bd.init.headers.Authorization, "Token bd_test");
});

test("newsletter: invalid email and unconfigured service", async () => {
  assert.equal((await call(newsletter, { body: { email: "not-an-email" } })).statusCode, 400);
  assert.equal((await call(newsletter, { body: { email: "a@b.co" } })).statusCode, 503);
});

test("react: only articles can be reacted to", async () => {
  const sanity = await startFakeSanity({ query: (_q, p) => (p.id === "article-1" ? "article" : p.id === "settings" ? "settings" : null) });
  setEnv({ SANITY_PROJECT_ID: "test", SANITY_WRITE_TOKEN: "sk_test", SANITY_API_HOST: sanity.host });
  try {
    assert.equal((await call(react, { body: { articleId: "orders.abc", next: "Like", previous: null } })).statusCode, 400);
    assert.equal((await call(react, { body: { articleId: "settings", next: "Like", previous: null } })).statusCode, 404);
    assert.equal((await call(react, { body: { articleId: "article-1", next: "x.evil", previous: null } })).statusCode, 400);
    assert.equal(sanity.mutations.length, 0);

    const ok = await call(react, { body: { articleId: "article-1", next: "Like", previous: null } });
    assert.equal(ok.statusCode, 200, JSON.stringify(ok.body));
    assert.equal(sanity.mutations[0].patch.id, "article-1");
  } finally {
    await sanity.close();
  }
});

test("tts: key goes in a header, not the URL", async () => {
  fetchStub.restore();
  fetchStub = stubFetch({ "https://texttospeech.googleapis.com/": () => ({ json: { audioContent: "QUJD" } }) });
  setEnv({ GOOGLE_TTS_API_KEY: "AIza_test" });
  const res = await call(tts, { body: { text: "Halo. Apa kabar?" } });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.audioChunks, ["QUJD"]);
  const c = fetchStub.calls[0];
  assert.doesNotMatch(c.url, /AIza/);
  assert.equal(c.init.headers["X-Goog-Api-Key"], "AIza_test");
});
