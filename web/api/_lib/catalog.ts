// Server-side product catalog. Prices are ALWAYS taken from here, never from
// the request body, so a shopper can't change what they pay.
//
// Mirrors the frontend's behaviour (src/data/api.ts getProducts): when Sanity
// isn't configured or holds no products yet, the built-in demo catalog is
// what the shop shows, so it is also what we charge for.
import { mockProducts } from "../../src/data/mock.js";
import { getSanityReader } from "./sanityAdmin.js";

export type CatalogProduct = {
  _id?: string;
  slug: string;
  title: string;
  price: number;
  inStock: boolean;
};

export class CatalogUnavailableError extends Error {}

export async function loadCatalog(): Promise<Map<string, CatalogProduct>> {
  const client = getSanityReader();
  let products: CatalogProduct[] | null = null;

  if (client) {
    try {
      const rows = await client.fetch<Array<{ _id: string; slug: string; title: string; price: number; inStock?: boolean }>>(
        `*[_type == "product" && !(_id in path("drafts.**")) && defined(slug.current)]{_id, "slug": slug.current, title, price, inStock}`,
      );
      if (rows.length > 0) {
        products = rows.map((r) => ({ _id: r._id, slug: r.slug, title: r.title, price: r.price, inStock: r.inStock !== false }));
      }
    } catch (err) {
      // Don't silently fall back to demo prices when the real catalog exists
      // but is temporarily unreachable.
      console.error("[catalog] Sanity fetch failed:", err);
      throw new CatalogUnavailableError("Product catalog is temporarily unavailable");
    }
  }

  if (!products) {
    products = mockProducts.map((p) => ({ slug: p.slug, title: p.title, price: p.price, inStock: p.inStock !== false }));
  }

  return new Map(products.filter((p) => typeof p.price === "number" && p.price > 0).map((p) => [p.slug, p]));
}
