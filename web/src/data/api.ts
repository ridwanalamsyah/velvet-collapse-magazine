import { sanity, sanityEnabled } from "../sanity";
import type { Article, Author, Category, Edition, Episode, LiveBlog, Note, Product, Settings, VelvetEvent } from "../types";
import { mockArticles, mockAuthors, mockCategories, mockEditions, mockEpisodes, mockEvents, mockLiveBlogs, mockNotes, mockProducts, mockSettings } from "./mock";

const articleFields = `
  _id,
  title,
  "slug": slug.current,
  excerpt,
  body,
  coverImage{..., asset->{..., metadata{lqip, dimensions}}},
  "category": category->{_id, title, "slug": slug.current, description, sortOrder},
  "author": author->{_id, name, "slug": slug.current, bio, image{..., asset->{..., metadata{lqip}}}, instagram, website},
  "authors": authors[]->{_id, name, "slug": slug.current, image{..., asset->{..., metadata{lqip}}}},
  "edition": edition->{_id, title, "slug": slug.current, issueNumber, description},
  tags,
  publishedAt,
  editorsPick,
  views,
  reactionCounts
`;

async function fetchOr<T>(q: string, params: Record<string, unknown> | undefined, fallback: T): Promise<T> {
  if (!sanityEnabled || !sanity) return fallback;
  try {
    const data = await sanity.fetch(q, params ?? {});
    if (data == null || (Array.isArray(data) && data.length === 0)) return fallback;
    return data as T;
  } catch (e) {
    console.warn("[sanity] fetch failed, using fallback:", e);
    return fallback;
  }
}

export function getCategories(): Promise<Category[]> {
  return fetchOr<Category[]>(
    `*[_type == "category"]|order(sortOrder asc, title asc){_id, title, "slug": slug.current, description, sortOrder, color}`,
    undefined,
    mockCategories,
  );
}

export function getCategory(slug: string): Promise<Category | null> {
  return fetchOr<Category | null>(
    `*[_type == "category" && slug.current == $slug][0]{_id, title, "slug": slug.current, description, sortOrder, color}`,
    { slug },
    mockCategories.find((c) => c.slug === slug) ?? null,
  );
}

export function getArticles(limit?: number): Promise<Article[]> {
  const range = typeof limit === "number" ? `[0...${limit}]` : "";
  return fetchOr<Article[]>(
    `*[_type == "article" && defined(slug.current)]|order(publishedAt desc, _createdAt desc)${range}{${articleFields}}`,
    undefined,
    typeof limit === "number" ? mockArticles.slice(0, limit) : mockArticles,
  );
}

export function getArticlesByCategory(slug: string): Promise<Article[]> {
  return fetchOr<Article[]>(
    `*[_type == "article" && category->slug.current == $slug]|order(publishedAt desc){${articleFields}}`,
    { slug },
    mockArticles.filter((a) => a.category?.slug === slug),
  );
}

export function getArticlesByTag(tag: string): Promise<Article[]> {
  return fetchOr<Article[]>(
    `*[_type == "article" && $tag in tags]|order(publishedAt desc){${articleFields}}`,
    { tag },
    mockArticles.filter((a) => a.tags?.includes(tag)),
  );
}

export function getArticlesByAuthor(slug: string): Promise<Article[]> {
  return fetchOr<Article[]>(
    `*[_type == "article" && (author->slug.current == $slug || $slug in authors[]->slug.current)]|order(publishedAt desc){${articleFields}}`,
    { slug },
    mockArticles.filter((a) => a.author?.slug === slug || a.authors?.some((au) => au.slug === slug)),
  );
}

export function getArticlesByEdition(slug: string): Promise<Article[]> {
  return fetchOr<Article[]>(
    `*[_type == "article" && edition->slug.current == $slug]|order(publishedAt desc){${articleFields}}`,
    { slug },
    mockArticles.filter((a) => a.edition?.slug === slug),
  );
}

export function getArticle(slug: string): Promise<Article | null> {
  return fetchOr<Article | null>(
    `*[_type == "article" && slug.current == $slug][0]{${articleFields}}`,
    { slug },
    mockArticles.find((a) => a.slug === slug) ?? null,
  );
}

export function getAuthor(slug: string): Promise<Author | null> {
  return fetchOr<Author | null>(
    `*[_type == "author" && slug.current == $slug][0]{_id, name, "slug": slug.current, bio, image{..., asset->{..., metadata{lqip}}}, instagram, website}`,
    { slug },
    mockAuthors.find((a) => a.slug === slug) ?? null,
  );
}

export function getAuthors(): Promise<Author[]> {
  return fetchOr<Author[]>(
    `*[_type == "author"]|order(name asc){_id, name, "slug": slug.current, bio, image{..., asset->{..., metadata{lqip}}}}`,
    undefined,
    mockAuthors,
  );
}

export function getEditions(): Promise<Edition[]> {
  return fetchOr<Edition[]>(
    `*[_type == "edition"]|order(publishedAt desc){_id, title, "slug": slug.current, issueNumber, description, accentColor, coverImage{..., asset->{..., metadata{lqip}}}, publishedAt}`,
    undefined,
    mockEditions,
  );
}

export function getEdition(slug: string): Promise<Edition | null> {
  return fetchOr<Edition | null>(
    `*[_type == "edition" && slug.current == $slug][0]{_id, title, "slug": slug.current, issueNumber, description, accentColor, coverImage{..., asset->{..., metadata{lqip}}}, publishedAt}`,
    { slug },
    mockEditions.find((e) => e.slug === slug) ?? null,
  );
}

export function getNotes(): Promise<Note[]> {
  return fetchOr<Note[]>(
    `*[_type == "note"]|order(publishedAt desc){_id, body, "author": author->{_id, name, "slug": slug.current, image{..., asset->{..., metadata{lqip}}}}, publishedAt}`,
    undefined,
    mockNotes,
  );
}

const liveBlogAuthorRef = `{_id, name, "slug": slug.current, image{..., asset->{..., metadata{lqip}}}}`;
const liveBlogFields = `
  _id,
  title,
  "slug": slug.current,
  summary,
  status,
  coverImage{..., asset->{..., metadata{lqip}}},
  startedAt,
  entries[]{_key, timestamp, heading, body, "author": author->${liveBlogAuthorRef}}
`;

export function getLiveBlogs(): Promise<LiveBlog[]> {
  return fetchOr<LiveBlog[]>(
    `*[_type == "liveblog" && defined(slug.current)]|order(startedAt desc){${liveBlogFields}}`,
    undefined,
    mockLiveBlogs,
  );
}

export function getLiveBlog(slug: string): Promise<LiveBlog | null> {
  return fetchOr<LiveBlog | null>(
    `*[_type == "liveblog" && slug.current == $slug][0]{${liveBlogFields}}`,
    { slug },
    mockLiveBlogs.find((b) => b.slug === slug) ?? null,
  );
}

const eventFields = `
  _id,
  title,
  "slug": slug.current,
  description,
  startAt,
  endAt,
  venue,
  city,
  ticketUrl,
  free,
  coverImage{..., asset->{..., metadata{lqip}}}
`;

export function getEvents(): Promise<VelvetEvent[]> {
  return fetchOr<VelvetEvent[]>(
    `*[_type == "event" && defined(slug.current)]|order(startAt asc){${eventFields}}`,
    undefined,
    mockEvents,
  );
}

export function getEvent(slug: string): Promise<VelvetEvent | null> {
  return fetchOr<VelvetEvent | null>(
    `*[_type == "event" && slug.current == $slug][0]{${eventFields}}`,
    { slug },
    mockEvents.find((e) => e.slug === slug) ?? null,
  );
}

const episodeFields = `
  _id,
  title,
  "slug": slug.current,
  episodeNumber,
  description,
  audioUrl,
  duration,
  coverImage{..., asset->{..., metadata{lqip}}},
  "guests": guests[]->{_id, name, "slug": slug.current, image{..., asset->{..., metadata{lqip}}}},
  publishedAt
`;

export function getEpisodes(): Promise<Episode[]> {
  return fetchOr<Episode[]>(
    `*[_type == "episode" && defined(slug.current)]|order(publishedAt desc){${episodeFields}}`,
    undefined,
    mockEpisodes,
  );
}

export function getEpisode(slug: string): Promise<Episode | null> {
  return fetchOr<Episode | null>(
    `*[_type == "episode" && slug.current == $slug][0]{${episodeFields}}`,
    { slug },
    mockEpisodes.find((e) => e.slug === slug) ?? null,
  );
}

const productFields = `
  _id,
  title,
  "slug": slug.current,
  tagline,
  description,
  body,
  price,
  image{..., asset->{..., metadata{lqip}}},
  gallery[]{..., asset->{..., metadata{lqip}}},
  specs[]{_key, label, value},
  shippingNote,
  inStock,
  featured
`;

export function getProducts(): Promise<Product[]> {
  return fetchOr<Product[]>(
    `*[_type == "product"]|order(featured desc, _createdAt asc){${productFields}}`,
    undefined,
    mockProducts,
  );
}

export function getProduct(slug: string): Promise<Product | null> {
  return fetchOr<Product | null>(
    `*[_type == "product" && slug.current == $slug][0]{${productFields}}`,
    { slug },
    mockProducts.find((p) => p.slug === slug) ?? null,
  );
}

export function getSettings(): Promise<Settings> {
  return fetchOr<Settings>(
    `*[_type == "settings"][0]{
      siteTitle,
      siteDescription,
      brandWordmark,
      footerTagline,
      copyrightLine,
      tipJarHeading,
      tipJarBlurb,
      tipJarPlacement,
      tipJarSaweria,
      tipJarTrakteer,
      tipJarPatreon,
      cusdisAppId,
      newsletterEndpoint,
      reactionLabels,
      colophon,
      "homepageLayout": {
        "sections": homepageLayout.sections[]{_key, kind, enabled, title},
        "heroArticleSlug": homepageLayout.heroArticle->slug.current
      }
    }`,
    undefined,
    mockSettings,
  );
}

export function getAllTags(): Promise<{ tag: string; count: number }[]> {
  if (!sanityEnabled || !sanity) {
    const tagMap = new Map<string, number>();
    mockArticles.forEach((a) => a.tags?.forEach((t) => tagMap.set(t, (tagMap.get(t) ?? 0) + 1)));
    return Promise.resolve([...tagMap.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count));
  }
  return fetchOr<{ tag: string; count: number }[]>(
    `array::unique(*[_type == "article" && defined(tags)].tags[]) | order(@ asc)`,
    undefined,
    [],
  ).then((tags) => (tags as unknown as string[]).map((tag) => ({ tag, count: 0 })));
}
