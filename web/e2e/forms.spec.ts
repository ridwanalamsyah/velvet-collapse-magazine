import { expect, test } from "@playwright/test";

// The /api functions don't run under `vite preview`, so these tests stand in
// for them with page.route and check what the browser sends: in particular
// that checkout never sends prices and nothing writes to Sanity directly.

test("checkout sends only slugs and quantities, then shows the order number", async ({ page }) => {
  let sent: any = null;
  await page.route("**/api/orders", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { orderNumber: "AB12CD34", total: 170000 } });
  });
  const sanityWrites: string[] = [];
  page.on("request", (r) => {
    if (/sanity\.io\/.*\/data\/mutate/.test(r.url())) sanityWrites.push(r.url());
  });

  await page.goto("/shop/edisi-001");
  await page.getByRole("button", { name: /add to cart/i }).first().click();
  await page.goto("/cart");
  await page.getByRole("button", { name: /\+/ }).first().click();
  await page.getByRole("button", { name: /checkout/i }).click();

  await page.getByLabel("Full name").fill("Sari");
  await page.getByLabel("Email").fill("sari@example.com");
  await page.getByLabel("WhatsApp number").fill("081234567890");
  await page.getByLabel("Full address").fill("Jl. Braga 1");
  await page.getByRole("button", { name: /continue to payment/i }).click();

  await expect(page.getByText("AB12CD34", { exact: true })).toBeVisible();
  expect(sent.items).toEqual([{ sku: "edisi-001", qty: 2 }]);
  expect(JSON.stringify(sent)).not.toMatch(/price|total|subtotal|status/);
  expect(sanityWrites).toEqual([]);
});

test("checkout shows the server's error and keeps the cart", async ({ page }) => {
  await page.route("**/api/orders", (route) => route.fulfill({ status: 400, json: { error: "\"Edisi 001\" is out of stock." } }));
  await page.goto("/shop/edisi-001");
  await page.getByRole("button", { name: /add to cart/i }).first().click();
  await page.goto("/cart");
  await page.getByRole("button", { name: /checkout/i }).click();
  await page.getByLabel("Full name").fill("Sari");
  await page.getByLabel("Email").fill("sari@example.com");
  await page.getByLabel("WhatsApp number").fill("081234567890");
  await page.getByLabel("Full address").fill("Jl. Braga 1");
  await page.getByRole("button", { name: /continue to payment/i }).click();

  await expect(page.getByRole("alert")).toContainText("out of stock");
  await page.getByRole("button", { name: /back to cart/i }).click();
  await expect(page.getByText(/edisi 001/i).first()).toBeVisible();
});

test("pitch form posts to /api/submit", async ({ page }) => {
  let sent: any = null;
  await page.route("**/api/submit", async (route) => {
    sent = route.request().postDataJSON();
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto("/submit");
  await page.getByLabel("Name").fill("Budi");
  await page.getByLabel("Email").fill("budi@example.com");
  await page.getByLabel("Pitch", { exact: true }).fill("Tentang buruh pabrik di Rancaekek.");
  await page.getByRole("button", { name: /send pitch/i }).click();
  await expect(page.getByText(/pitch sent/i)).toBeVisible();
  expect(sent).toMatchObject({ mode: "pitch", name: "Budi", email: "budi@example.com", website: "" });
});
