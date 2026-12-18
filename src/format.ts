import * as z from "zod/v4";
import type { Article, Framework } from "./knowledge.js";

export const CHARACTER_LIMIT = 25_000;

export const STAGES = ["pre-product", "pre-seed", "seed", "pre-series-a", "series-a", "series-b-plus"] as const;
export type Stage = (typeof STAGES)[number];

export enum ResponseFormat {
  MARKDOWN = "markdown",
  JSON = "json"
}

export const responseFormatField = z
  .enum(ResponseFormat)
  .default(ResponseFormat.MARKDOWN)
  .describe("'markdown' for readable text (default), 'json' for structured data");

export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
} as const;

export type TextResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export function text(t: string): TextResult {
  return { content: [{ type: "text", text: t }] };
}

export function json(data: Record<string, unknown>): TextResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }], structuredContent: data };
}

export function errorResult(message: string): TextResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

export function cite(a: Article): string {
  return `[${a.title}](${a.url}) (${a.date})`;
}

export function articleSummary(a: Article) {
  return {
    slug: a.slug,
    title: a.title,
    subtitle: a.subtitle,
    date: a.date,
    url: a.url,
    wordcount: a.wordcount,
    topics: a.topics
  };
}

export function frameworkMarkdown(f: Framework, opts: { full: boolean }): string {
  const lines = [`## ${f.name} (\`${f.id}\`)`, "", f.summary, "", `**When to use:** ${f.whenToUse}`, `**Source:** ${f.url}`];
  if (!opts.full) return lines.join("\n");
  lines.push("", "### Steps");
  for (const s of f.steps) lines.push(`- **${s.title}**: ${s.detail}`);
  if (f.audit) {
    lines.push("", "### Questions", `Scale: ${f.audit.scale}`);
    for (const q of f.audit.questions) lines.push(`${q.n}. [${q.section}] ${q.text} _(${q.hint})_`);
    lines.push("", "### Score bands");
    for (const b of f.audit.bands) lines.push(`- **${b.min}-${b.max}: ${b.label}**: ${b.meaning} Next: ${b.nextStep}`);
    lines.push("", "Score answers with the `design_score_audit` tool.");
  }
  if (f.pitfalls?.length) {
    lines.push("", "### Common mistakes");
    for (const p of f.pitfalls) lines.push(`- ${p}`);
  }
  if (f.extras) {
    lines.push("", "### Notes");
    for (const [k, v] of Object.entries(f.extras)) lines.push(`- **${k}**: ${v}`);
  }
  return lines.join("\n");
}

/**
 * Renders a page with fewer items until it fits CHARACTER_LIMIT, never cutting text.
 * Returns the items actually rendered so next_offset can point at the first one left out.
 */
export function fitPage<T, R extends { text: string }>(items: T[], render: (items: T[]) => R): { items: T[]; result: R } {
  let page = items;
  let result = render(page);
  while (page.length > 1 && result.text.length > CHARACTER_LIMIT) {
    page = page.slice(0, Math.ceil(page.length / 2));
    result = render(page);
  }
  return { items: page, result };
}
