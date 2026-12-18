/**
 * Pulls every public post from The Protocol on Substack into data/articles.json.
 * Run with: npm run sync
 */
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import TurndownService from "turndown";

const BASE = process.env.SUBSTACK_URL ?? "https://designprotocol.substack.com";
const OUT = fileURLToPath(new URL("../data/articles.json", import.meta.url));
const MIN_WORDS = 300;
const SKIP = new Set(["coming-soon"]);
const DELAY_MS = 300;
const UA = "design-protocol-mcp-sync/0.1 (+https://designprotocol.substack.com)";

type ArchivePost = { slug: string; audience: string; wordcount?: number; post_date: string };
type FullPost = {
  slug: string;
  title: string;
  subtitle?: string | null;
  post_date: string;
  canonical_url?: string;
  wordcount?: number;
  audience: string;
  body_html?: string | null;
};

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

const TOPIC_RULES: Record<string, RegExp> = {
  wallets: /\bwallets?\b|seed phrase|phantom|rabby|metamask|rainbow\b/i,
  onboarding: /onboard|first[- ]time user|sign[- ]?up|activation|connect wallet/i,
  brand: /\bbrand|rebrand|identity|logo|visual language|aesthetic/i,
  positioning: /position|category creation|differentiat|messaging|narrative/i,
  "design-systems": /design system|component|tokens?\b.*(color|type)|consistency/i,
  "ai-agents": /\bagents?\b|\bAI\b|\bLLM|prompt/i,
  payments: /payment|checkout|stablecoin|merchant/i,
  trading: /\bDEX\b|perp|trading|swap|jupiter|uniswap|terminal|liquidity/i,
  nfts: /\bNFTs?\b|opensea|blur\b|pudgy|zora|mint/i,
  chains: /\bL2s?\b|layer 2|rollup|appchain|chain abstraction|multi-chain|cross-chain|solana|ethereum|base\b|optimism/i,
  "design-leadership": /design hire|hiring|design lead|design team|critique|design review|maturity/i,
  "fundraising-valuation": /fundrais|valuation|investor|series a|diligence|\bVCs?\b|ROI/i,
  governance: /governance|\bDAO\b|voting/i,
  social: /social|farcaster|friend\.tech|community|telegram/i,
  gaming: /\bgam(e|es|ing)\b/i,
  trust: /trust|security|hack|exploit|scam|risk/i,
  "growth-gtm": /go-to-market|\bGTM\b|growth|conversion|landing page|retention/i
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
    if (res.ok) return (await res.json()) as T;
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await sleep(2000 * attempt);
      continue;
    }
    throw new Error(`GET ${url} -> HTTP ${res.status}`);
  }
}

async function listArchive(): Promise<ArchivePost[]> {
  const posts: ArchivePost[] = [];
  let cursor: string | undefined;
  do {
    const url = `${BASE}/api/v1/archive?sort=new${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const page = await getJson<{ posts: ArchivePost[]; nextCursor?: string | null }>(url);
    posts.push(...page.posts);
    cursor = page.nextCursor ?? undefined;
    await sleep(DELAY_MS);
  } while (cursor);
  return posts;
}

const turndown = new TurndownService({ headingStyle: "atx", bulletListMarker: "-", codeBlockStyle: "fenced" });
// Drop Substack chrome: subscribe widgets, buttons, image captions noise, footnote anchors
turndown.remove(["script", "style", "button", "form", "iframe", "svg"]);
turndown.addRule("substackWidgets", {
  filter: node =>
    node.nodeName === "DIV" &&
    /subscription-widget|subscribe-widget|button-wrapper|share-dialog|captioned-button/.test(
      (node as HTMLElement).getAttribute?.("class") ?? ""
    ),
  replacement: () => ""
});
turndown.addRule("images", { filter: "img", replacement: () => "" });
// Keep text readable for models: no backslash-escaping of "1." or "_" in prose
turndown.escape = (text: string) => text;

function toMarkdown(html: string): string {
  return turndown
    .turndown(html)
    // Image wrappers become links with no text: drop them
    .replace(/\[\s*\]\([^)]*\)/g, "")
    // Author sign-off footer ("Thank you :) ... Work with me ...")
    .replace(/(\n\* \* \*\s*)?\n+Thank you :\)[\s\S]*$/, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s*[-*]\s*$/gm, "")
    .replace(/^\* \* \*$/gm, "---")
    .trim();
}

function splitSections(markdown: string): Section[] {
  const sections: Section[] = [];
  let heading = "Introduction";
  let buf: string[] = [];
  const flush = () => {
    const body = buf.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (body) sections.push({ heading, markdown: body });
    buf = [];
  };
  for (const line of markdown.split("\n")) {
    const m = /^#{1,4}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) {
      flush();
      heading = m[1].replace(/\*\*/g, "").trim();
    } else {
      buf.push(line);
    }
  }
  flush();
  // Merge tiny sections into the previous one so search hits carry enough context
  const merged: Section[] = [];
  for (const s of sections) {
    const prev = merged[merged.length - 1];
    if (prev && s.markdown.length < 200) prev.markdown += `\n\n**${s.heading}**\n\n${s.markdown}`;
    else merged.push({ ...s });
  }
  return merged;
}

function tagTopics(title: string, subtitle: string, markdown: string): string[] {
  const head = `${title} ${subtitle}`;
  const topics: string[] = [];
  for (const [topic, re] of Object.entries(TOPIC_RULES)) {
    const global = new RegExp(re.source, "gi");
    const bodyHits = markdown.match(global)?.length ?? 0;
    if (re.test(head) || bodyHits >= 4) topics.push(topic);
  }
  return topics;
}

async function main() {
  console.error(`Listing archive from ${BASE} ...`);
  const archive = await listArchive();
  const candidates = archive.filter(p => p.audience === "everyone" && !SKIP.has(p.slug));
  console.error(`${archive.length} posts found, ${candidates.length} public. Fetching ...`);

  const articles: Article[] = [];
  for (const [i, p] of candidates.entries()) {
    const post = await getJson<FullPost>(`${BASE}/api/v1/posts/${p.slug}`);
    await sleep(DELAY_MS);
    if (!post.body_html) {
      console.error(`  skip ${p.slug}: no body`);
      continue;
    }
    const markdown = toMarkdown(post.body_html);
    const wordcount = post.wordcount ?? markdown.split(/\s+/).length;
    if (wordcount < MIN_WORDS) {
      console.error(`  skip ${p.slug}: ${wordcount} words`);
      continue;
    }
    const subtitle = (post.subtitle ?? "").trim();
    articles.push({
      slug: post.slug,
      title: post.title.trim(),
      subtitle,
      date: post.post_date.slice(0, 10),
      url: post.canonical_url ?? `${BASE}/p/${post.slug}`,
      wordcount,
      topics: tagTopics(post.title, subtitle, markdown),
      sections: splitSections(markdown)
    });
    console.error(`  [${i + 1}/${candidates.length}] ${post.slug}`);
  }

  articles.sort((a, b) => b.date.localeCompare(a.date));
  const out = { source: BASE, syncedAt: new Date().toISOString(), count: articles.length, articles };
  await writeFile(OUT, JSON.stringify(out, null, 1) + "\n");
  console.error(`Wrote ${articles.length} articles to ${OUT}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
