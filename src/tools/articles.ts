import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { ARTICLE_BY_SLUG, ARTICLES, TOPICS, searchSections, snippet, type Article } from "../knowledge.js";
import {
  CHARACTER_LIMIT,
  READ_ONLY,
  ResponseFormat,
  articleSummary,
  cite,
  errorResult,
  fitPage,
  json,
  responseFormatField,
  text
} from "../format.js";

const topicField = z
  .string()
  .optional()
  .describe(`Only return articles tagged with this topic. One of: ${TOPICS.join(", ")}`);

export function unknownSlugMessage(slug: string): string {
  const guesses = searchSections(slug.replace(/[-_]/g, " "), { perArticle: 1 })
    .slice(0, 3)
    .map(h => `'${h.article.slug}'`);
  return `Unknown article slug '${slug}'.${guesses.length ? ` Did you mean ${guesses.join(", ")}?` : ""} Use design_search or design_list_articles to find valid slugs.`;
}

function checkTopic(topic: string | undefined): string | null {
  if (topic && !TOPICS.includes(topic)) return `Unknown topic '${topic}'. Valid topics: ${TOPICS.join(", ")}.`;
  return null;
}

export function registerArticleTools(server: McpServer): void {
  server.registerTool(
    "design_search",
    {
      title: "Search The Protocol",
      description: `Full-text search across every article of The Protocol (designprotocol.substack.com), a publication on crypto/web3 product design, brand, UX and design strategy. Searches at section level and returns the best-matching passages with article title, section heading, snippet and URL.

Use this to find what The Protocol says about a specific subject, then call design_get_article for the full text. For broad advice on a situation, prefer design_advise, which also picks the relevant frameworks.

Examples:
  - "How should a wallet handle seed phrase backup?" -> query="seed phrase backup onboarding"
  - "Loading states while a transaction confirms" -> query="loading state transaction pending"
  - "Perp DEX interface density" -> query="perp interface information density", topic="trading"`,
      inputSchema: z.strictObject({
        query: z.string().min(2).max(300).describe("Words to search for, e.g. 'trust signals landing page'"),
        topic: topicField,
        limit: z.number().int().min(1).max(25).default(8).describe("Maximum passages to return"),
        offset: z.number().int().min(0).default(0).describe("Number of passages to skip, for pagination"),
        max_per_article: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(2)
          .describe("Cap on passages from one article, so results span several articles"),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ query, topic, limit, offset, max_per_article, response_format }) => {
      const bad = checkTopic(topic);
      if (bad) return errorResult(bad);
      const all = searchSections(query, { topic, perArticle: max_per_article });
      const slice = all.slice(offset, offset + limit).map(h => ({
        slug: h.article.slug,
        title: h.article.title,
        date: h.article.date,
        url: h.article.url,
        section_index: h.sectionIndex,
        section: h.section.heading,
        snippet: snippet(h.section.markdown, h.terms),
        score: Math.round(h.score * 100) / 100
      }));
      if (slice.length === 0) {
        return text(
          `No passages match '${query}'${topic ? ` in topic '${topic}'` : ""}. Try broader or different words, drop the topic filter, or browse with design_list_articles.`
        );
      }
      const { result } = fitPage(slice, page => {
        const nextOffset = offset + page.length;
        const hasMore = all.length > nextOffset;
        const data = {
          query,
          total: all.length,
          count: page.length,
          offset,
          results: page,
          has_more: hasMore,
          ...(hasMore ? { next_offset: nextOffset } : {})
        };
        if (response_format === ResponseFormat.JSON) return { data, text: JSON.stringify(data, null, 2) };
        const lines = [`# The Protocol: results for "${query}"`, `Showing ${page.length} of ${all.length} passages.`, ""];
        for (const r of page) {
          lines.push(`### ${r.title}: ${r.section}`, `slug: \`${r.slug}\` · section ${r.section_index} · ${r.date} · ${r.url}`, `> ${r.snippet}`, "");
        }
        if (hasMore) lines.push(`More results: call again with offset=${nextOffset}.`);
        lines.push("Read a full article with design_get_article(slug).");
        return { data, text: lines.join("\n") };
      });
      return response_format === ResponseFormat.JSON ? json(result.data) : text(result.text);
    }
  );

  server.registerTool(
    "design_list_articles",
    {
      title: "List The Protocol Articles",
      description: `Browse the catalog of The Protocol's articles, newest first, with title, subtitle, date, topics and URL. Filter by topic, year or a title keyword.

Use this to see what has been written on a theme (e.g. all wallet UX pieces) or to find a slug. Use design_search instead to search inside article text.`,
      inputSchema: z.strictObject({
        topic: topicField,
        year: z.number().int().min(2024).max(2100).optional().describe("Only articles published in this year, e.g. 2025"),
        title_contains: z.string().min(1).max(100).optional().describe("Case-insensitive match on title or subtitle"),
        limit: z.number().int().min(1).max(100).default(30).describe("Maximum articles to return"),
        offset: z.number().int().min(0).default(0).describe("Number of articles to skip, for pagination"),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ topic, year, title_contains, limit, offset, response_format }) => {
      const bad = checkTopic(topic);
      if (bad) return errorResult(bad);
      const needle = title_contains?.toLowerCase();
      const all = ARTICLES.filter(
        a =>
          (!topic || a.topics.includes(topic)) &&
          (!year || a.date.startsWith(String(year))) &&
          (!needle || `${a.title} ${a.subtitle}`.toLowerCase().includes(needle))
      );
      if (all.length === 0) return text("No articles match those filters. Loosen the filters, or try design_search.");
      const { result } = fitPage(all.slice(offset, offset + limit), page => {
        const nextOffset = offset + page.length;
        const hasMore = all.length > nextOffset;
        const data = {
          total: all.length,
          count: page.length,
          offset,
          articles: page.map(articleSummary),
          has_more: hasMore,
          ...(hasMore ? { next_offset: nextOffset } : {})
        };
        if (response_format === ResponseFormat.JSON) return { data, text: JSON.stringify(data, null, 2) };
        const lines = [`# The Protocol: ${all.length} articles`, `Showing ${page.length} from offset ${offset}.`, ""];
        for (const a of page) {
          lines.push(`- **${a.title}** (\`${a.slug}\`, ${a.date})${a.subtitle ? `: ${a.subtitle}` : ""}  \n  topics: ${a.topics.join(", ") || "none"}`);
        }
        if (hasMore) lines.push("", `More: call again with offset=${nextOffset}.`);
        return { data, text: lines.join("\n") };
      });
      return response_format === ResponseFormat.JSON ? json(result.data) : text(result.text);
    }
  );

  server.registerTool(
    "design_get_article",
    {
      title: "Read a Protocol Article",
      description: `Read the full text of one article of The Protocol as markdown, by slug. Long articles come back in parts: the result names the next start_section to request. Pass section to read only one section (indexes appear in design_search results and in the article's table of contents).

Use after design_search or design_list_articles to read the source before quoting or applying its advice.`,
      inputSchema: z.strictObject({
        slug: z.string().min(1).max(200).describe("Article slug, e.g. 'the-15-minute-design-audit'"),
        section: z.number().int().min(0).optional().describe("Return only this section index"),
        start_section: z.number().int().min(0).default(0).describe("First section to return when reading the whole article"),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ slug, section, start_section, response_format }) => {
      const article = ARTICLE_BY_SLUG.get(slug);
      if (!article) return errorResult(unknownSlugMessage(slug));
      const n = article.sections.length;
      const first = section ?? start_section;
      if (first >= n) return errorResult(`'${slug}' has ${n} sections (0-${n - 1}); section ${first} does not exist.`);

      const header = (a: Article) => {
        const toc = a.sections.map((s, i) => `${i}. ${s.heading}`).join("\n");
        return `# ${a.title}\n${a.subtitle ? `_${a.subtitle}_\n` : ""}\n${cite(a)} · topics: ${a.topics.join(", ")}\n\n**Sections**\n${toc}\n`;
      };

      // Take sections until the next one would push past the limit
      const picked: number[] = [];
      let size = header(article).length;
      for (let i = first; i < (section !== undefined ? first + 1 : n); i++) {
        const len = article.sections[i].markdown.length + article.sections[i].heading.length + 10;
        if (picked.length > 0 && size + len > CHARACTER_LIMIT - 500) break;
        picked.push(i);
        size += len;
      }
      const last = picked[picked.length - 1];
      const hasMore = section === undefined && last < n - 1;
      const sections = picked.map(i => ({ index: i, heading: article.sections[i].heading, markdown: article.sections[i].markdown }));

      if (response_format === ResponseFormat.JSON) {
        return json({
          ...articleSummary(article),
          section_count: n,
          sections,
          has_more: hasMore,
          ...(hasMore ? { next_start_section: last + 1 } : {})
        });
      }
      const body = sections.map(s => `## ${s.index}. ${s.heading}\n\n${s.markdown}`).join("\n\n");
      const tail = hasMore ? `\n\n---\nContinued: call design_get_article with slug='${slug}', start_section=${last + 1}.` : "";
      return text(`${header(article)}\n${body}${tail}`);
    }
  );
}
