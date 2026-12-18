import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { FRAMEWORK_BY_ID, searchFrameworks, searchSections, type Framework } from "../knowledge.js";
import { READ_ONLY, ResponseFormat, STAGES, fitPage, json, responseFormatField, text } from "../format.js";

function excerpt(markdown: string, max = 1200): string {
  if (markdown.length <= max) return markdown;
  const cut = markdown.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("\n"));
  return `${cut.slice(0, end > max * 0.6 ? end + 1 : max).trim()} …`;
}

/** Frameworks matched by text, plus ones the stage or wording make relevant. */
export function pickFrameworks(query: string, stage?: string, limit = 4): Framework[] {
  const picked = new Map<string, Framework>();
  const add = (id: string) => {
    const f = FRAMEWORK_BY_ID.get(id);
    if (f) picked.set(id, f);
  };
  const q = query.toLowerCase();
  if (stage === "pre-product" || stage === "pre-seed" || /\b(mvp|0\s*(→|->|to)\s*1|launch|first version|prototype)\b/.test(q)) add("what-you-can-skip-at-0-to-1");
  if (/\b(hire|hiring|designer|design team|budget|invest|series|diligence|vc)\b/.test(q)) add("design-maturity-index");
  if (/\b(landing|homepage|hero|website)\b/.test(q)) add("three-landing-page-patterns");
  if (/\b(onboard|sign ?up|first[- ]run|wallet creation|seed phrase)\b/.test(q)) add("three-onboarding-archetypes");
  if (/\b(critique|feedback|review)\b/.test(q)) add("design-critique-framework");
  if (/\b(trust|scam|security|safe)\b/.test(q)) add("trust-signals-web3");
  if (/\b(convert|conversion|converting|traffic|bounce|growth|churn|drop[- ]off|nobody (uses|connects|signs))\b/.test(q)) add("positioning-before-design");
  for (const f of searchFrameworks(query, limit)) picked.set(f.id, f);
  return [...picked.values()].slice(0, limit);
}

export function registerAdvisorTools(server: McpServer): void {
  server.registerTool(
    "design_advise",
    {
      title: "Get Expert Design Advice",
      description: `The main entry point for design advice from The Protocol. Describe a product situation or design question and get a briefing: the frameworks that apply (with their steps) and the most relevant passages from across The Protocol's articles, each with its source URL. Use the briefing to answer as an expert design advisor with citations.

Covers crypto/web3 product UX (wallets, DEXs, perps, payments, onboarding, signing and loading states, AI agents), brand and positioning, landing pages, trust signals, design systems, design leadership and hiring, and design's role in fundraising and growth.

Examples:
  - situation="Our DEX landing page gets traffic but nobody connects a wallet", product_type="dex", stage="seed"
  - situation="Should we hire a full-time designer or keep a contractor?", stage="series-a"
  - situation="Designing the pending state while a cross-chain swap confirms", focus="loading states"`,
      inputSchema: z.strictObject({
        situation: z.string().min(10).max(3000).describe("The product situation, problem or design question, in the user's words plus any context"),
        product_type: z
          .string()
          .max(60)
          .optional()
          .describe("Kind of product, e.g. 'wallet', 'dex', 'perp exchange', 'L2', 'payments', 'NFT marketplace', 'AI agent', 'social app', 'dev tool'"),
        stage: z.enum(STAGES).optional().describe("Company stage, which changes what design work is worth doing"),
        focus: z
          .string()
          .max(100)
          .optional()
          .describe("Area to focus on, e.g. 'landing page', 'onboarding', 'brand', 'trust', 'checkout', 'information density'"),
        max_passages: z.number().int().min(1).max(15).default(6).describe("How many article passages to include"),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ situation, product_type, stage, focus, max_passages, response_format }) => {
      const query = [situation, product_type, focus].filter(Boolean).join(" ");
      const frameworks = pickFrameworks(query, stage);
      // Half the passages come from a search on the product type / focus alone, so the long
      // situation text doesn't drown out the most specific articles; the rest from the full query.
      const targeted = [product_type, focus].filter(Boolean).join(" ");
      const seen = new Set<string>();
      const hits = [
        ...(targeted ? searchSections(targeted, { perArticle: 1 }).slice(0, Math.ceil(max_passages / 2)) : []),
        ...searchSections(query, { perArticle: 1 })
      ]
        .filter(h => !seen.has(h.article.slug) && seen.add(h.article.slug))
        .slice(0, max_passages);

      const passages = hits.map(h => ({
        title: h.article.title,
        section: h.section.heading,
        slug: h.article.slug,
        section_index: h.sectionIndex,
        date: h.article.date,
        url: h.article.url,
        passage: excerpt(h.section.markdown)
      }));
      const fws = frameworks.map(f => ({
        id: f.id,
        name: f.name,
        summary: f.summary,
        when_to_use: f.whenToUse,
        steps: f.steps.map(s => `${s.title}: ${s.detail}`),
        url: f.url
      }));

      const { result } = fitPage(passages, page => {
        const data = {
          situation,
          ...(product_type ? { product_type } : {}),
          ...(stage ? { stage } : {}),
          ...(focus ? { focus } : {}),
          frameworks: fws,
          passages: page
        };
        if (response_format === ResponseFormat.JSON) return { data, text: JSON.stringify(data, null, 2) };
        const lines = [
          "# Design Protocol briefing",
          `**Situation:** ${situation}`,
          [product_type && `**Product:** ${product_type}`, stage && `**Stage:** ${stage}`, focus && `**Focus:** ${focus}`].filter(Boolean).join(" · "),
          "",
          "## Frameworks that apply"
        ];
        if (fws.length === 0) lines.push("_No framework matched directly. Lean on the passages below._");
        for (const f of fws) {
          lines.push(`### ${f.name} (\`${f.id}\`)`, f.summary, `_When to use:_ ${f.when_to_use}`, ...f.steps.map(s => `- ${s}`), `Source: ${f.url}`, "");
        }
        lines.push("## What The Protocol has written on this");
        if (page.length === 0) lines.push("_No closely matching passages. Try design_search with different wording._");
        for (const p of page) {
          lines.push(`### ${p.title}: ${p.section}`, `${p.url} · ${p.date} · slug \`${p.slug}\` §${p.section_index}`, "", p.passage, "");
        }
        lines.push(
          "## How to answer",
          "- Diagnose first: name the underlying problem (often positioning or stage mismatch, not visuals) before prescribing fixes.",
          "- Apply the frameworks above to this specific product: concrete changes, in priority order, sized to the stage.",
          "- Cite the articles you draw on with their URLs. Read more with design_get_article when a passage is cut short.",
          "- Where scoring helps, offer design_score_audit or design_assess_maturity."
        );
        return { data, text: lines.join("\n") };
      });
      return response_format === ResponseFormat.JSON ? json(result.data) : text(result.text);
    }
  );
}
