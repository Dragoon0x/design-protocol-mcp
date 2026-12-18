/**
 * Self-check: starts the built server over stdio and over HTTP, exercises every tool,
 * prompt and resource, and exits non-zero on any failure.
 * Run with: npm run build && npm run smoke
 */
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const EXPECTED_TOOLS = [
  "design_advise",
  "design_assess_maturity",
  "design_get_article",
  "design_get_framework",
  "design_list_articles",
  "design_list_frameworks",
  "design_score_audit",
  "design_search"
];

type Content = { type: string; text?: string }[];
const textOf = (r: { content?: unknown }) => ((r.content as Content) ?? []).map(c => c.text ?? "").join("\n");

const PKG_VERSION = (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;

async function exercise(client: Client, label: string) {
  assert.equal(client.getServerVersion()?.version, PKG_VERSION, `${label}: server version should match package.json`);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(t => t.name).sort(), EXPECTED_TOOLS, `${label}: tool list`);

  const search = await client.callTool({ name: "design_search", arguments: { query: "wallet onboarding seed phrase", response_format: "json" } });
  assert.ok(!search.isError, `${label}: search failed ${textOf(search)}`);
  const page = search.structuredContent as { results: { slug: string; section_index: number }[]; total: number };
  assert.ok(page.results.length > 0, `${label}: search returned nothing`);

  const article = await client.callTool({ name: "design_get_article", arguments: { slug: "the-15-minute-design-audit" } });
  assert.ok(!article.isError && textOf(article).includes("15-Minute Design Audit"), `${label}: get_article`);

  const section = await client.callTool({ name: "design_get_article", arguments: { slug: page.results[0].slug, section: page.results[0].section_index, response_format: "json" } });
  assert.ok(!section.isError, `${label}: get_article section`);

  const long = await client.callTool({ name: "design_get_article", arguments: { slug: "the-design-maturity-index" } });
  assert.ok(textOf(long).length <= 25_000, `${label}: article page over CHARACTER_LIMIT`);

  const list = await client.callTool({ name: "design_list_articles", arguments: { topic: "wallets", limit: 5, response_format: "json" } });
  const listData = list.structuredContent as { total: number; articles: unknown[]; next_offset?: number };
  assert.ok(listData.articles.length === 5 && listData.next_offset === 5, `${label}: list pagination`);

  const fws = await client.callTool({ name: "design_list_frameworks", arguments: {} });
  assert.ok(textOf(fws).includes("Design Critique Framework"), `${label}: list_frameworks`);

  const fw = await client.callTool({ name: "design_get_framework", arguments: { id: "three-onboarding-archetypes" } });
  assert.ok(textOf(fw).includes("Educational"), `${label}: get_framework`);

  const audit = await client.callTool({ name: "design_score_audit", arguments: { answers: [1, 0, 0, 2, 1, 0, 2, 2, 1, 2] } });
  const ar = audit.structuredContent as { total: number; band: { label: string }; blocker: { id: string } };
  assert.equal(ar.total, 11, `${label}: audit total`);
  assert.equal(ar.band.label, "You Have Specific Gaps", `${label}: audit band`);
  assert.equal(ar.blocker.id, "A", `${label}: audit blocker`);

  const maturity = await client.callTool({
    name: "design_assess_maturity",
    arguments: { positioning: 1, design_team: 1, design_quality: 1, design_system: 1, conversion: 1, brand: 1, stage: "series-a" }
  });
  const mr = maturity.structuredContent as { level: number; verdict: string };
  assert.equal(mr.level, 1, `${label}: maturity level`);
  assert.equal(mr.verdict, "behind", `${label}: maturity verdict`);

  const advise = await client.callTool({
    name: "design_advise",
    arguments: { situation: "Launching a perp DEX at seed stage; landing page gets traffic but few people connect a wallet", product_type: "perp exchange", stage: "seed" }
  });
  const adviseText = textOf(advise);
  assert.ok(!advise.isError && adviseText.includes("Frameworks that apply") && adviseText.includes("https://"), `${label}: advise`);

  // Errors the model can recover from
  const badSlug = await client.callTool({ name: "design_get_article", arguments: { slug: "wallet-ux" } });
  assert.equal(badSlug.isError, true, `${label}: unknown slug should error`);
  const badAudit = await client.callTool({ name: "design_score_audit", arguments: { answers: [1, 2, 3] } });
  assert.equal(badAudit.isError, true, `${label}: bad audit input should error`);

  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map(p => p.name).sort(), ["audit", "critique", "design_brief"], `${label}: prompts`);
  const prompt = await client.getPrompt({ name: "critique", arguments: { design: "A swap screen with a tiny confirm toast", stage: "seed" } });
  assert.ok(prompt.messages.length === 1, `${label}: getPrompt`);

  const { resources } = await client.listResources();
  assert.ok(resources.length > 100, `${label}: resources listed (${resources.length})`);
  const res = await client.readResource({ uri: "protocol://frameworks/screenshot-test" });
  assert.ok(String((res.contents[0] as { text?: string }).text).includes("Screenshot Test"), `${label}: readResource`);

  console.error(`  ${label}: ok (${tools.length} tools, ${prompts.length} prompts, ${resources.length} resources)`);
}

// ---- stdio ----
const stdio = new Client({ name: "smoke-stdio", version: "1.0.0" });
await stdio.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: getDefaultEnvironment() }));
await exercise(stdio, "stdio");
await stdio.close();

// ---- HTTP ----
const port = 3917;
const child = spawn("node", ["dist/index.js", "--http"], { env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" }, stdio: ["ignore", "ignore", "pipe"] });
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("HTTP server did not start")), 10_000);
  child.stderr.on("data", d => {
    if (String(d).includes("listening")) {
      clearTimeout(timer);
      resolve();
    }
  });
});
try {
  const health = await fetch(`http://127.0.0.1:${port}/health`).then(r => r.json() as Promise<{ ok: boolean }>);
  assert.ok(health.ok, "health");
  const http = new Client({ name: "smoke-http", version: "1.0.0" });
  await http.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
  await exercise(http, "http");
  // Concurrent requests must not share server state
  await Promise.all([1, 2, 3, 4].map(() => http.callTool({ name: "design_search", arguments: { query: "brand" } })));
  await http.close();
} finally {
  child.kill();
}

console.error("Smoke test passed");
