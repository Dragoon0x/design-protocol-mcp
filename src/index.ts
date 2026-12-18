#!/usr/bin/env node
/**
 * Design Protocol MCP server: an expert design advisor built on The Protocol
 * (designprotocol.substack.com).
 *
 * stdio by default (npx / local clients). Streamable HTTP with --http, TRANSPORT=http, or PORT set.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createMcpExpressApp } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { ARTICLES, FRAMEWORKS, SOURCE_URL, SYNCED_AT } from "./knowledge.js";
import { registerPrompts } from "./prompts.js";
import { registerResources } from "./resources.js";
import { registerAdvisorTools } from "./tools/advisor.js";
import { registerArticleTools } from "./tools/articles.js";
import { registerFrameworkTools } from "./tools/frameworks.js";

// package.json sits one level above both src/ and dist/, and ships in the npm package
const pkg = JSON.parse(readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8")) as {
  name: string;
  version: string;
};
const NAME = pkg.name;
const VERSION = pkg.version;

const INSTRUCTIONS = `You are connected to The Protocol (${SOURCE_URL}): ${ARTICLES.length} articles and ${FRAMEWORKS.length} curated frameworks on crypto/web3 product design, UX, brand, positioning, design systems, design leadership, and design's role in growth and fundraising.

Use it to act as an expert design advisor and designer:
- For any design question or product situation, start with design_advise. It returns the frameworks that apply and the most relevant passages.
- Use design_search and design_get_article to read what The Protocol actually says before relying on it.
- Use the frameworks (design_list_frameworks, design_get_framework) as working methods: apply them to the user's product rather than reciting them.
- Score with design_score_audit (15-Minute Design Audit) and design_assess_maturity (Design Maturity Index) when a diagnosis helps.

Advise the way The Protocol writes: direct, specific, opinionated, stage-aware. Diagnose the real problem first (often positioning or stage mismatch, not visuals). Prefer concrete changes over generic best practice. Cite the articles you draw on with their URLs.`;

function createServer(): McpServer {
  const server = new McpServer({ name: NAME, version: VERSION }, { instructions: INSTRUCTIONS });
  registerAdvisorTools(server);
  registerArticleTools(server);
  registerFrameworkTools(server);
  registerPrompts(server);
  registerResources(server);
  return server;
}

const wantsHttp = process.argv.includes("--http") || process.env.TRANSPORT === "http" || Boolean(process.env.PORT);

if (wantsHttp) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
  // When public, name the hostnames you serve (comma-separated) to keep DNS-rebinding protection
  const allowedHosts = process.env.ALLOWED_HOSTS?.split(",").map(h => h.trim()).filter(Boolean);

  const handler = createMcpHandler(createServer);
  const nodeHandler = toNodeHandler(handler);
  const app = createMcpExpressApp({ host, ...(allowedHosts?.length ? { allowedHosts } : {}) });

  app.get("/", (_req, res) => {
    res.type("text/plain").send(`${NAME} ${VERSION}: MCP endpoint at /mcp. ${ARTICLES.length} articles from ${SOURCE_URL}.`);
  });
  app.get("/health", (_req, res) => {
    res.json({ ok: true, name: NAME, version: VERSION, articles: ARTICLES.length, frameworks: FRAMEWORKS.length, syncedAt: SYNCED_AT });
  });
  app.all("/mcp", (req, res) => void nodeHandler(req, res, req.body));

  app.listen(port, host, () => {
    console.error(`${NAME} listening on http://${host}:${port}/mcp`);
  });
} else {
  serveStdio(createServer);
  console.error(`${NAME} running on stdio (${ARTICLES.length} articles, ${FRAMEWORKS.length} frameworks)`);
}
