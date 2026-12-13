# Velvet Collapse Magazine

Indonesian longform magazine — labor, society, culture. Based in Bandung.

Customer-facing brand: **Velvet Collapse**.

Stack: React 19 + Vite (frontend) + Sanity v5 (CMS) + DOKU (payments).

## Live

- Web: https://velvet-collapse-magazine.vercel.app
- Studio: https://velvet-collapse-magazine.sanity.studio

## Repo layout

```
velvet-collapse-magazine/
├── web/        React + Vite frontend
└── studio/     Sanity v5 Studio
```

## Local dev

### Frontend

```bash
cd web
npm install
cp .env.production .env   # see VITE_* keys below
npm run dev               # http://localhost:5173
npm run build             # outputs web/dist
```

### Tests

```bash
cd web
npm run typecheck     # app + /api (the /api config rejects ESM imports without .js)
npm run lint
npm run test:api      # compiles /api like Vercel does and tests every handler
npm run test:e2e      # Playwright: smoke, checkout/forms, axe accessibility (light + dark), 360px layout
```

All of these run in GitHub Actions on every push and PR.

### Studio

```bash
cd studio
npm install
# .env file with SANITY_STUDIO_PROJECT_ID + SANITY_STUDIO_DATASET
npx sanity dev            # http://localhost:3333
npx sanity build          # outputs studio/dist
```

## Environment variables

### web/.env (or .env.production)

```
VITE_SANITY_PROJECT_ID=lyo17dt8
VITE_SANITY_DATASET=production
VITE_SITE_URL=https://velvet-collapse-magazine.vercel.app

# Newsletter (optional) — by default the form posts to our own /api/newsletter
VITE_BUTTONDOWN_USERNAME=...          # use the public Buttondown embed instead
VITE_NEWSLETTER_ENDPOINT=...          # or an external endpoint instead

# Analytics
VITE_PLAUSIBLE_DOMAIN=velvet-collapse-magazine.vercel.app   # turn on Plausible script
VITE_PLAUSIBLE_HOST=https://plausible.io # optional override for self-hosted Plausible
VITE_VERCEL_ANALYTICS=1                  # alternative: turn on Vercel Web Analytics

# Sentry (error tracking)
VITE_SENTRY_DSN=https://...@oXXXX.ingest.sentry.io/YYYY
VITE_SENTRY_ENVIRONMENT=production
VITE_SENTRY_TRACES_SAMPLE_RATE=0.1
```

Anything prefixed `VITE_` ends up in the public JavaScript bundle. **Never put a token or API key in a `VITE_*` variable.** The browser no longer writes to Sanity at all; every write goes through the backend below.

### Backend — Vercel serverless functions (`web/api/`)

Set these in Vercel → Project → Settings → Environment Variables (Production + Preview). None of them reach the browser.

| Variable | Used by | Notes |
|---|---|---|
| `SANITY_PROJECT_ID`, `SANITY_DATASET` | all | fall back to the `VITE_` values |
| `SANITY_WRITE_TOKEN` | orders, submit, react | Editor-scoped token from sanity.io/manage |
| `RESEND_API_KEY`, `RESEND_FROM` | orders, submit, newsletter | email notifications to the editors |
| `NOTIFY_EMAILS` | email | optional, comma-separated; defaults to the two editor inboxes |
| `BUTTONDOWN_API_KEY` | newsletter | optional; without it editors get an email to add the reader manually |
| `DOKU_CHECKOUT_ENDPOINT`, `DOKU_CHECKOUT_SECRET` | orders | optional payment-link service, see "DOKU backend" |
| `GOOGLE_TTS_API_KEY` | tts | optional "Listen" voice |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | all | optional; shares the rate limit across instances (otherwise per instance) |
| `ALLOWED_ORIGINS` | all | optional extra origins (comma-separated) allowed to POST; the site's own host is always allowed |

| Endpoint | Does | Limit per IP |
|---|---|---|
| `POST /api/orders` | prices the cart on the server, saves the order, asks DOKU for a payment link, emails editors | 5 / 10 min |
| `POST /api/submit` | pitch or letter → Sanity + email | 5 / 10 min |
| `POST /api/newsletter` | Buttondown (server-side) + email | 5 / 10 min |
| `POST /api/react` | global like/dislike count on an article | 30 / min |
| `POST /api/tts` | Google text-to-speech | 10 / 10 min |

Every endpoint accepts POST only, rejects requests whose `Origin` is another website, validates and length-caps every field, and drops form submissions that fill the hidden `website` honeypot field.

Orders, pitches and letters are stored with ids like `orders.<uuid>`. The dataset is public, but documents whose id contains a dot can only be read with a token, so customer names, addresses and phone numbers stay private. They show up in Studio as usual.

### studio/.env

```
SANITY_STUDIO_PROJECT_ID=lyo17dt8
SANITY_STUDIO_DATASET=production
```

## Features

- Mobile-first Consumed-style layout (hamburger / centered wordmark / search+cart)
- Hero + sidebar features + Latest/Commented tabs + Load More
- ArticleCard variants: hero / row / feature / compact / default
- Per-category Unsplash fallback covers so articles never render blank
- Drop cap + reading progress bar + reading time + share buttons + prev/next nav
- Bookmark localStorage + /saved page
- Text size adjuster + serif/sans toggle + audio (Web Speech)
- Sticky header + live search overlay
- Trending strip (numbered Pirata One)
- SEO meta + OG/Twitter + sitemap.xml + robots.txt + rss.xml
- Newsletter form (Buttondown-ready) + submit pitch + letters to editor
- Cusdis comments embed
- Notes feed (Substack-style mini posts)
- Tip jar links in footer (Saweria / Trakteer / Patreon — URLs from Sanity Settings)
- Real shopping cart + DOKU checkout (with visible payment-methods step)
- Dark/light theme + no-flash hydration

## Sanity schemas

Article · Category · Author · Edition · Note · Product · Order · Settings · Submission · Letter

Custom rich-text blocks: pullQuote · imageWithCaption · embed (YouTube/Spotify autodetect) · callout (info/warn/accent) · divider

Custom desk: Articles (All / Editor's picks / Recently published / Scheduled / Drafts / Needs cover image / By category / By edition / By author) · Categories · Authors · Editions · Notes · **Shop** (Products + Orders: all / pending / paid / shipped / cancelled) · Inbox (Pitches + Letters) · Settings singleton.

Settings singleton drives:

- `homepageLayout.sections[]` — admin reorders / disables homepage sections (hero, editors, edition, notes, popular, feed, shop). Empty layout falls back to the default ordering.
- `homepageLayout.heroArticle` — optionally pin a specific article into the hero slot.
- `reactionLabels[]` — text labels for the reader-reaction component on each article (default: Like, Dislike). Symbols are intentionally avoided.
- `colophon` — Portable Text block rendered at `/colophon`. Empty colophon falls back to baked-in credits.
- `tipJarSaweria` / `tipJarTrakteer` / `tipJarPatreon` — URLs surfaced in the footer tip-jar block. Empty URLs are hidden.

## Seeding Sanity

A one-shot seed script lives at `scripts/seed-sanity.mjs`. It upserts a baseline editorial setup (4 categories, 2 editors, Edition 001, 4 shop products priced in IDR, and a Settings singleton with the default homepage layout):

```bash
# dry run — prints docs without writing, no deps needed
node scripts/seed-sanity.mjs --dry-run

# actual write — needs an Editor-scoped write token; run from web/ so @sanity/client resolves
cd web
SANITY_PROJECT_ID=lyo17dt8 \
SANITY_DATASET=production \
SANITY_WRITE_TOKEN=sk-... \
node ../scripts/seed-sanity.mjs
```

Documents use deterministic `_id` values (`seed-*`), so re-running the script is idempotent.

## Shop & checkout flow

1. Visitor browses `/shop` (grid) → opens product detail `/shop/:slug` → adds to cart.
2. `/cart` reviews the order, then collects shipping + contact info.
3. On submit, the browser sends only the customer details and `{ sku, qty }` per line to `POST /api/orders`. The server looks up titles and prices (Sanity products, or the demo catalog while Sanity has none), saves a `pending` order and emails the editors. Editors see it in **Shop → Orders → Pending payment**.
4. If `DOKU_CHECKOUT_ENDPOINT` is set, the server asks it for a payment link, stores `paymentRef` / `paymentUrl` on the order and the shopper is redirected there (https links only).
5. The DOKU webhook on your payment backend should patch the Sanity order to `status: "paid"` and set `paidAt`. The public API cannot change an order's status.

If no DOKU endpoint is set, the order is still saved as `pending` and the editor can send a manual payment link from the Studio.

## Newsletter

- **Default**: the form posts to `/api/newsletter`, which subscribes the reader via Buttondown when `BUTTONDOWN_API_KEY` is set and always emails the editors.
- **Embed**: set `VITE_BUTTONDOWN_USERNAME` to post straight to Buttondown's public embed instead.
- **External endpoint**: set `VITE_NEWSLETTER_ENDPOINT` (e.g. `scripts/buttondown-worker.js` on Cloudflare).

Never put a Buttondown API key into a `VITE_*` variable — it would be inlined into the public bundle.

## Analytics & errors

- **Plausible**: set `VITE_PLAUSIBLE_DOMAIN=velvet-collapse-magazine.vercel.app`. Loads `script.js` from `plausible.io` (override with `VITE_PLAUSIBLE_HOST` for self-hosted). Custom events fire on `add_to_cart`, `checkout_started`, `newsletter_subscribed`.
- **Vercel Web Analytics**: set `VITE_VERCEL_ANALYTICS=1` (only meaningful when hosted on Vercel — it serves `/_vercel/insights/script.js` automatically).
- **Sentry**: set `VITE_SENTRY_DSN`. `@sentry/react` is dynamically imported, so the bundle stays small when Sentry is disabled. `VITE_SENTRY_TRACES_SAMPLE_RATE` (default `0.1`) controls perf tracing.

## Hosting

- **Web (Vite frontend)** — recommended: Vercel or Netlify, both free tier. Set env vars in the dashboard, point at `web/` as the project root, build command `npm run build`, output `dist`.
- **Studio (Sanity)** — `cd studio && npx sanity deploy` hosts it at `<projectname>.sanity.studio`. Free as long as you stay within the Sanity quota.
- **Buttondown Worker (optional)** — see `scripts/buttondown-worker.js`. Deploy with `wrangler deploy`; takes ~5 minutes.

## DOKU backend

`/api/orders` posts `{ orderId, orderNumber, customer, items: [{ sku, title, price, qty }], subtotal, total }` to `DOKU_CHECKOUT_ENDPOINT` (server-side env, with `Authorization: Bearer $DOKU_CHECKOUT_SECRET` when set) and expects `{ paymentUrl, paymentRef }` back. Prices in that payload are the server's own. The service talking to DOKU should also patch the Sanity `order` to `status: "paid"` from the DOKU webhook, after verifying the webhook signature.

---

Velvet Collapse Magazine · 2026 · Bandung
