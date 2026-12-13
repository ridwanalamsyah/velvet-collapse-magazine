// POST /api/orders
//
// Creates an order from the cart (web/src/pages/Cart.tsx). The browser only
// sends WHO is buying and WHICH products (slug + quantity). Everything else —
// titles, unit prices, totals, status, the Sanity document id — is decided
// here on the server, so a shopper can't change the price or write arbitrary
// documents into Sanity.
//
// Flow:
//   1. validate customer + items
//   2. price the items from the server-side catalog
//   3. save a "pending" order to Sanity (private id, see sanityAdmin.ts)
//   4. if DOKU_CHECKOUT_ENDPOINT is set, ask it for a payment link and store
//      the reference on the order
//   5. email the editors
//
// Request:  { customer: {name, email, phone, address, city?, postalCode?}, items: [{sku, qty}] }
// Response: { orderNumber, total, paymentUrl? }
//
// Payment status changes (paid, shipped, ...) are NOT possible through this
// endpoint. Editors set them in Studio, or the payment provider's verified
// webhook does.
import { guard, fail, type ApiRequest, type ApiResponse } from "./_lib/http.js";
import { isEmail, isHoneypotFilled, optionalString, requiredString } from "./_lib/validate.js";
import { CatalogUnavailableError, loadCatalog } from "./_lib/catalog.js";
import { getSanityAdmin, privateId } from "./_lib/sanityAdmin.js";
import { sendNotification } from "./_lib/email.js";

const MAX_LINES = 20;
const MAX_QTY = 20;
const SKU_RE = /^[a-z0-9][a-z0-9-]{0,95}$/;

type Customer = { name: string; email: string; phone: string; address: string; city?: string; postalCode?: string };
type PricedItem = { _key: string; _type: "orderItem"; sku: string; title: string; price: number; qty: number; product?: { _type: "reference"; _ref: string; _weak: true } };

function parseCustomer(v: unknown): Customer | string {
  if (!v || typeof v !== "object") return "customer is required";
  const c = v as Record<string, unknown>;
  const name = requiredString(c.name, 120);
  const phone = requiredString(c.phone, 40);
  const address = requiredString(c.address, 500);
  const city = optionalString(c.city, 80);
  const postalCode = optionalString(c.postalCode, 12);
  const email = typeof c.email === "string" ? c.email.trim() : "";
  if (!name) return "Name is required (max 120 characters).";
  if (!isEmail(email)) return "A valid email is required.";
  if (!phone || !/^[0-9+()\-\s.]{6,40}$/.test(phone)) return "A valid phone number is required.";
  if (!address) return "Address is required (max 500 characters).";
  if (city === false) return "City is too long.";
  if (postalCode === false) return "Postal code is too long.";
  return { name, email, phone, address, city, postalCode };
}

function parseItems(v: unknown): Map<string, number> | string {
  if (!Array.isArray(v) || v.length === 0) return "Your cart is empty.";
  if (v.length > MAX_LINES) return `Too many items (max ${MAX_LINES} lines).`;
  const lines = new Map<string, number>();
  for (const raw of v) {
    if (!raw || typeof raw !== "object") return "Invalid item.";
    const { sku, qty } = raw as Record<string, unknown>;
    if (typeof sku !== "string" || !SKU_RE.test(sku)) return "Invalid product.";
    if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 1) return "Invalid quantity.";
    lines.set(sku, (lines.get(sku) ?? 0) + qty);
  }
  for (const [sku, qty] of lines) if (qty > MAX_QTY) return `Max ${MAX_QTY} of "${sku}" per order.`;
  return lines;
}

async function requestPayment(order: { orderId: string; orderNumber: string; customer: Customer; items: PricedItem[]; subtotal: number; total: number }) {
  const endpoint = process.env.DOKU_CHECKOUT_ENDPOINT ?? process.env.VITE_DOKU_CHECKOUT_ENDPOINT;
  if (!endpoint) return null;

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (process.env.DOKU_CHECKOUT_SECRET) headers.Authorization = `Bearer ${process.env.DOKU_CHECKOUT_SECRET}`;

  const r = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      orderId: order.orderId,
      orderNumber: order.orderNumber,
      customer: order.customer,
      items: order.items.map(({ sku, title, price, qty }) => ({ sku, title, price, qty })),
      subtotal: order.subtotal,
      total: order.total,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`Checkout endpoint HTTP ${r.status}`);
  const data = (await r.json()) as { paymentUrl?: unknown; redirect?: unknown; paymentRef?: unknown };
  const rawUrl = typeof data.paymentUrl === "string" ? data.paymentUrl : typeof data.redirect === "string" ? data.redirect : undefined;
  // Only ever redirect shoppers to an https URL.
  let paymentUrl: string | undefined;
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol === "https:") paymentUrl = u.toString();
    } catch {
      /* ignore malformed URL */
    }
  }
  const paymentRef = typeof data.paymentRef === "string" ? data.paymentRef.slice(0, 200) : undefined;
  return { paymentUrl, paymentRef };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const body = await guard(req, res, { name: "orders", limit: 5, windowSec: 600 });
  if (!body) return;

  if (isHoneypotFilled(body)) {
    // Pretend it worked so bots don't retry.
    res.status(200).json({ orderNumber: "RECEIVED", total: 0 });
    return;
  }

  const customer = parseCustomer(body.customer);
  if (typeof customer === "string") return fail(res, 400, customer);
  const lines = parseItems(body.items);
  if (typeof lines === "string") return fail(res, 400, lines);

  let catalog;
  try {
    catalog = await loadCatalog();
  } catch (err) {
    if (err instanceof CatalogUnavailableError) return fail(res, 503, "The shop is temporarily unavailable. Please try again in a few minutes.");
    throw err;
  }

  const items: PricedItem[] = [];
  for (const [sku, qty] of lines) {
    const p = catalog.get(sku);
    if (!p) return fail(res, 400, `Product "${sku}" is no longer available.`);
    if (!p.inStock) return fail(res, 400, `"${p.title}" is out of stock.`);
    items.push({
      _key: sku,
      _type: "orderItem",
      sku,
      title: p.title,
      price: p.price,
      qty,
      ...(p._id ? { product: { _type: "reference" as const, _ref: p._id, _weak: true as const } } : {}),
    });
  }

  const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
  const shipping = 0;
  const total = subtotal + shipping;

  const orderId = privateId("orders");
  const orderNumber = orderId.replace(/-/g, "").slice(-8).toUpperCase();
  const placedAt = new Date().toISOString();

  const client = getSanityAdmin();
  let saved = false;
  if (client) {
    try {
      await client.create({
        _id: orderId,
        _type: "order",
        orderNumber,
        status: "pending",
        customer,
        items,
        subtotal,
        shipping,
        total,
        paymentProvider: "doku",
        placedAt,
      });
      saved = true;
    } catch (err) {
      console.error("[api/orders] Sanity create failed:", err);
    }
  }

  let payment: Awaited<ReturnType<typeof requestPayment>> = null;
  let paymentError = false;
  try {
    payment = await requestPayment({ orderId, orderNumber, customer, items, subtotal, total });
    if (payment && saved && client && (payment.paymentUrl || payment.paymentRef)) {
      await client
        .patch(orderId)
        .set({ ...(payment.paymentUrl ? { paymentUrl: payment.paymentUrl } : {}), ...(payment.paymentRef ? { paymentRef: payment.paymentRef } : {}) })
        .commit()
        .catch((err) => console.error("[api/orders] payment patch failed:", err));
    }
  } catch (err) {
    paymentError = true;
    console.error("[api/orders] checkout endpoint failed:", err);
  }

  const idr = (n: number) => `Rp${n.toLocaleString("id-ID")}`;
  const emailed = await sendNotification({
    subject: `New order #${orderNumber} — ${customer.name} — ${idr(total)}`,
    text: [
      `Order #${orderNumber}`,
      "",
      `Customer: ${customer.name} <${customer.email}>`,
      `Phone: ${customer.phone}`,
      `Address: ${customer.address}${customer.city ? `, ${customer.city}` : ""}${customer.postalCode ? ` ${customer.postalCode}` : ""}`,
      "",
      ...items.map((it) => `- ${it.title} x${it.qty} @ ${idr(it.price)}`),
      "",
      `Total: ${idr(total)}`,
      "",
      "---",
      saved ? "Saved to Sanity (Orders)." : "NOTE: could not save to Sanity — this email is the only record.",
      payment?.paymentUrl ? `Payment link: ${payment.paymentUrl}` : paymentError ? "NOTE: payment link request failed — send one manually." : "No payment gateway configured — send a payment link manually.",
    ].join("\n"),
    replyTo: customer.email,
  });

  if (!saved && !emailed.ok) {
    return fail(res, 503, "We couldn't place your order right now. Please try again, or contact us directly.");
  }

  res.status(200).json({ orderNumber, total, ...(payment?.paymentUrl ? { paymentUrl: payment.paymentUrl } : {}) });
}
