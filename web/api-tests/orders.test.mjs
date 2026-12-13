import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { call, clearApiEnv, freshIp, loadHandler, setEnv, startFakeSanity, stubFetch } from "./helpers.mjs";

const handler = await loadHandler("orders");

const customer = { name: "Sari", email: "sari@example.com", phone: "0812 3456 7890", address: "Jl. Braga 1", city: "Bandung", postalCode: "40111" };
const RESEND = "https://api.resend.com/";

let restoreEnv;
let fetchStub;
beforeEach(() => {
  restoreEnv = clearApiEnv();
  fetchStub = stubFetch({ [RESEND]: () => ({ json: { id: "email_1" } }) });
});
afterEach(() => {
  fetchStub.restore();
  restoreEnv();
});

test("rejects non-POST", async () => {
  const res = await call(handler, { method: "GET" });
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.allow, "POST");
});

test("rejects requests from another website", async () => {
  const res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 1 }] }, headers: { origin: "https://evil.example" } });
  assert.equal(res.statusCode, 403);
});

test("validates the customer", async () => {
  const res = await call(handler, { body: { customer: { ...customer, email: "nope" }, items: [{ sku: "edisi-001", qty: 1 }] } });
  assert.equal(res.statusCode, 400);
  assert.match(res.body.error, /email/i);
});

test("rejects unknown products and silly quantities", async () => {
  setEnv({ RESEND_API_KEY: "re_test" });
  let res = await call(handler, { body: { customer, items: [{ sku: "does-not-exist", qty: 1 }] } });
  assert.equal(res.statusCode, 400);
  res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 0 }] } });
  assert.equal(res.statusCode, 400);
  res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 15 }, { sku: "edisi-001", qty: 15 }] } });
  assert.equal(res.statusCode, 400, "duplicate lines are merged before the max-qty check");
});

test("prices come from the catalog, not from the request", async () => {
  setEnv({ RESEND_API_KEY: "re_test" });
  const res = await call(handler, {
    body: {
      customer,
      items: [{ sku: "edisi-001", qty: 2, price: 1, title: "FREE" }],
      subtotal: 1,
      total: 1,
    },
  });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  assert.equal(res.body.total, 170000); // 2 × Rp85.000 from the demo catalog
  assert.match(res.body.orderNumber, /^[0-9A-F]{8}$/);
  const mail = fetchStub.calls.find((c) => c.url.startsWith(RESEND)).body;
  assert.match(mail.text, /Rp170\.000/);
  assert.doesNotMatch(mail.text, /FREE/);
  assert.equal(mail.reply_to, customer.email);
});

test("returns 503 when the order can't be stored anywhere", async () => {
  const res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 1 }] } });
  assert.equal(res.statusCode, 503);
});

test("saves a private, server-shaped order document to Sanity", async () => {
  const sanity = await startFakeSanity({
    query: (q) => (q.includes('_type == "product"') ? [{ _id: "prod-1", slug: "edisi-001", title: "Edisi 001", price: 90000, inStock: true }] : null),
  });
  setEnv({ SANITY_PROJECT_ID: "test", SANITY_WRITE_TOKEN: "sk_test", SANITY_API_HOST: sanity.host });
  try {
    const res = await call(handler, {
      body: {
        customer: { ...customer, _type: "article" },
        items: [{ sku: "edisi-001", qty: 1 }],
        _id: "article-1",
        _type: "article",
        status: "paid",
        action: "updatePayment",
      },
    });
    assert.equal(res.statusCode, 200, JSON.stringify(res.body));
    assert.equal(res.body.total, 90000, "Sanity price wins over the demo catalog");

    const doc = sanity.mutations[0].create;
    assert.equal(doc._type, "order");
    assert.match(doc._id, /^orders\.[0-9a-f-]{36}$/, "dot in the id keeps the order out of the public dataset");
    assert.equal(doc.status, "pending");
    assert.equal(doc.total, 90000);
    assert.deepEqual(Object.keys(doc.customer).sort(), ["address", "city", "email", "name", "phone", "postalCode"]);
    assert.equal(doc.items[0].product._ref, "prod-1");
    assert.equal(sanity.mutations.length, 1, "no other documents were touched");
  } finally {
    await sanity.close();
  }
});

test("refuses demo prices when the real catalog is unreachable", async () => {
  setEnv({ SANITY_PROJECT_ID: "test", SANITY_WRITE_TOKEN: "sk_test", SANITY_API_HOST: "http://127.0.0.1:9" });
  const res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 1 }] } });
  assert.equal(res.statusCode, 503);
});

test("asks the checkout endpoint for a payment link and only passes https URLs back", async () => {
  setEnv({ RESEND_API_KEY: "re_test", DOKU_CHECKOUT_ENDPOINT: "https://pay.example/checkout", DOKU_CHECKOUT_SECRET: "s3cret" });
  fetchStub.restore();
  let paymentUrl = "https://pay.example/inv/1";
  fetchStub = stubFetch({
    [RESEND]: () => ({}),
    "https://pay.example/checkout": () => ({ json: { paymentUrl, paymentRef: "INV-1" } }),
  });

  let res = await call(handler, { body: { customer, items: [{ sku: "tote-bag", qty: 1 }] } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.paymentUrl, "https://pay.example/inv/1");
  const pay = fetchStub.calls.find((c) => c.url === "https://pay.example/checkout");
  assert.equal(pay.body.total, 95000);
  assert.equal(pay.init.headers.Authorization, "Bearer s3cret");

  paymentUrl = "javascript:alert(1)";
  res = await call(handler, { body: { customer, items: [{ sku: "tote-bag", qty: 1 }] } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.paymentUrl, undefined);
});

test("honeypot submissions are dropped quietly", async () => {
  setEnv({ RESEND_API_KEY: "re_test" });
  const res = await call(handler, { body: { customer, items: [{ sku: "edisi-001", qty: 1 }], website: "spam.example" } });
  assert.equal(res.statusCode, 200);
  assert.equal(fetchStub.calls.length, 0);
});

test("rate-limits repeated orders from one IP", async () => {
  setEnv({ RESEND_API_KEY: "re_test" });
  const ip = freshIp();
  const codes = [];
  for (let i = 0; i < 6; i++) {
    const res = await call(handler, { ip, body: { customer, items: [{ sku: "edisi-001", qty: 1 }] } });
    codes.push(res.statusCode);
  }
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 429]);
});
