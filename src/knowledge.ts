/**
 * Loads the bundled knowledge base (articles + curated frameworks) once at module scope
 * and builds the full-text index every server instance shares.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import MiniSearch from "minisearch";

export type Section = { heading: string; markdown: string };
export type Article = {
  slug: string;
  title: string;
  subtitle: string;
  date: string;
  url: string;
  wordcount: number;
  topics: string[];
  sections: Section[];
};

export type FrameworkStep = { title: string; detail: string };
export type AuditSection = {
  id: string;
  name: string;
  questions: number[];
  max: number;
  lowThreshold: number;
  problem: string;
  whyItHurts: string;
  fixes: string[];
  quickWin: string;
};
export type AuditQuestion = { n: number; section: string; text: string; hint: string };
export type AuditBand = { min: number; max: number; label: string; meaning: string; nextStep: string };
export type Audit = {
  scale: string;
  sections: AuditSection[];
  questions: AuditQuestion[];
  bands: AuditBand[];
  realityCheck: string;
};
export type Framework = {
  id: string;
  name: string;
  sourceSlug: string;
  category: string;
  summary: string;
  whenToUse: string;
  steps: FrameworkStep[];
  pitfalls?: string[];
  extras?: Record<string, string>;
  audit?: Audit;
  url: string;
};

function loadJson<T>(rel: string): T {
  // Works from both src/ (tsx) and dist/ (node): data/ sits next to either
  return JSON.parse(readFileSync(fileURLToPath(new URL(`../data/${rel}`, import.meta.url)), "utf8")) as T;
}

const articleData = loadJson<{ source: string; syncedAt: string; articles: Article[] }>("articles.json");
export const SOURCE_URL = articleData.source;
export const SYNCED_AT = articleData.syncedAt;
export const ARTICLES: Article[] = articleData.articles;
export const ARTICLE_BY_SLUG = new Map(ARTICLES.map(a => [a.slug, a]));

const rawFrameworks = loadJson<{ frameworks: Omit<Framework, "url">[] }>("frameworks.json").frameworks;
export const FRAMEWORKS: Framework[] = rawFrameworks.map(f => ({
  ...f,
  url: ARTICLE_BY_SLUG.get(f.sourceSlug)?.url ?? `${SOURCE_URL}/p/${f.sourceSlug}`
}));
export const FRAMEWORK_BY_ID = new Map(FRAMEWORKS.map(f => [f.id, f]));

export const TOPICS: string[] = [...new Set(ARTICLES.flatMap(a => a.topics))].sort();

// ---- Section-level index ----

const STOPWORDS = new Set(
  ("a an and are as at be but by can do does for from get gets got has have how i if in into is it its just me my no not of on or our " +
    "out so some than that the their them then there these they this to too us very was we were what when where which who why will " +
    "with would you your few many much people should could make makes made want need")
    .split(" ")
);
// Lowercase, drop stopwords and punctuation-only tokens; shared by index and queries
const processTerm = (term: string): string | null => {
  const t = term.toLowerCase();
  return t.length < 2 || STOPWORDS.has(t) ? null : t;
};

type SectionDoc = {
  id: string;
  slug: string;
  sectionIndex: number;
  title: string;
  heading: string;
  text: string;
  topics: string;
};

const sectionDocs: SectionDoc[] = ARTICLES.flatMap(a =>
  a.sections.map((s, i) => ({
    id: `${a.slug}#${i}`,
    slug: a.slug,
    sectionIndex: i,
    title: `${a.title} ${a.subtitle}`,
    heading: s.heading,
    text: s.markdown,
    topics: a.topics.join(" ")
  }))
);

const sectionIndex = new MiniSearch<SectionDoc>({
  fields: ["title", "heading", "text", "topics"],
  storeFields: ["slug", "sectionIndex"],
  processTerm,
  searchOptions: { boost: { title: 3, heading: 2, topics: 1.5 }, fuzzy: 0.15, prefix: true, combineWith: "OR", processTerm }
});
sectionIndex.addAll(sectionDocs);

const frameworkIndex = new MiniSearch<{ id: string; name: string; summary: string; whenToUse: string; body: string }>({
  fields: ["name", "summary", "whenToUse", "body"],
  storeFields: ["id"],
  processTerm,
  searchOptions: { boost: { name: 3, whenToUse: 2, summary: 1.5 }, fuzzy: 0.15, prefix: true, processTerm }
});
frameworkIndex.addAll(
  FRAMEWORKS.map(f => ({
    id: f.id,
    name: f.name,
    summary: f.summary,
    whenToUse: f.whenToUse,
    body: f.steps.map(s => `${s.title} ${s.detail}`).join(" ")
  }))
);

export type SectionHit = {
  article: Article;
  sectionIndex: number;
  section: Section;
  score: number;
  terms: string[];
};

export function searchSections(query: string, opts: { topic?: string; perArticle?: number } = {}): SectionHit[] {
  const results = sectionIndex.search(query, {
    filter: opts.topic ? r => (ARTICLE_BY_SLUG.get(r.slug as string)?.topics ?? []).includes(opts.topic!) : undefined
  });
  const perArticle = opts.perArticle ?? Infinity;
  const counts = new Map<string, number>();
  const hits: SectionHit[] = [];
  for (const r of results) {
    const slug = r.slug as string;
    const n = counts.get(slug) ?? 0;
    if (n >= perArticle) continue;
    counts.set(slug, n + 1);
    const article = ARTICLE_BY_SLUG.get(slug)!;
    const idx = r.sectionIndex as number;
    hits.push({ article, sectionIndex: idx, section: article.sections[idx], score: r.score, terms: r.terms });
  }
  return hits;
}

export function searchFrameworks(query: string, limit = 3): Framework[] {
  return frameworkIndex
    .search(query)
    .slice(0, limit)
    .map(r => FRAMEWORK_BY_ID.get(r.id as string)!)
    .filter(Boolean);
}

/** A short passage around the densest cluster of query terms. */
export function snippet(text: string, terms: string[], maxLen = 320): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  const lower = clean.toLowerCase();
  let best = 0;
  let bestScore = -1;
  for (let start = 0; start < lower.length; start += 80) {
    const window = lower.slice(start, start + maxLen);
    const score = terms.reduce((acc, t) => acc + (window.includes(t.toLowerCase()) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = start;
    }
  }
  // Snap to a sentence or word boundary
  let from = best === 0 ? 0 : clean.lastIndexOf(". ", best) + 2;
  if (from < 0 || best - from > 120) from = clean.indexOf(" ", best) + 1;
  const out = clean.slice(from, from + maxLen);
  const cut = out.lastIndexOf(" ");
  return `${from > 0 ? "…" : ""}${out.slice(0, cut > 0 ? cut : out.length)}…`;
}
