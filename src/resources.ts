import { ResourceNotFoundError, ResourceTemplate, type McpServer } from "@modelcontextprotocol/server";
import { ARTICLE_BY_SLUG, ARTICLES, FRAMEWORK_BY_ID, FRAMEWORKS, SOURCE_URL, SYNCED_AT, TOPICS } from "./knowledge.js";
import { frameworkMarkdown } from "./format.js";

export function registerResources(server: McpServer): void {
  server.registerResource(
    "about",
    "protocol://about",
    { title: "About The Protocol", description: "What this knowledge base covers and how fresh it is", mimeType: "text/markdown" },
    async uri => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: [
            "# The Protocol",
            "Design patterns and strategic insights for building better crypto products and brands.",
            "",
            `- Source: ${SOURCE_URL}`,
            `- Articles: ${ARTICLES.length} (${ARTICLES[ARTICLES.length - 1]?.date} to ${ARTICLES[0]?.date})`,
            `- Frameworks: ${FRAMEWORKS.map(f => f.name).join(", ")}`,
            `- Topics: ${TOPICS.join(", ")}`,
            `- Snapshot taken: ${SYNCED_AT}`
          ].join("\n")
        }
      ]
    })
  );

  server.registerResource(
    "article",
    new ResourceTemplate("protocol://articles/{slug}", {
      list: async () => ({
        resources: ARTICLES.map(a => ({
          uri: `protocol://articles/${a.slug}`,
          name: a.slug,
          title: a.title,
          description: a.subtitle || undefined,
          mimeType: "text/markdown"
        }))
      })
    }),
    { title: "Protocol article", description: "One article of The Protocol as markdown", mimeType: "text/markdown" },
    async (uri, { slug }) => {
      const a = ARTICLE_BY_SLUG.get(String(slug));
      if (!a) throw new ResourceNotFoundError(uri.href);
      const body = a.sections.map(s => `## ${s.heading}\n\n${s.markdown}`).join("\n\n");
      return {
        contents: [
          { uri: uri.href, mimeType: "text/markdown", text: `# ${a.title}\n${a.subtitle ? `_${a.subtitle}_\n` : ""}\n${a.url} · ${a.date}\n\n${body}` }
        ]
      };
    }
  );

  server.registerResource(
    "framework",
    new ResourceTemplate("protocol://frameworks/{id}", {
      list: async () => ({
        resources: FRAMEWORKS.map(f => ({
          uri: `protocol://frameworks/${f.id}`,
          name: f.id,
          title: f.name,
          description: f.summary,
          mimeType: "text/markdown"
        }))
      })
    }),
    { title: "Design framework", description: "One of The Protocol's curated design frameworks", mimeType: "text/markdown" },
    async (uri, { id }) => {
      const f = FRAMEWORK_BY_ID.get(String(id));
      if (!f) throw new ResourceNotFoundError(uri.href);
      return { contents: [{ uri: uri.href, mimeType: "text/markdown", text: frameworkMarkdown(f, { full: true }) }] };
    }
  );
}
