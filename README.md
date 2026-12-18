# Design Protocol MCP

**An expert product and brand designer for your AI tools, built on [The Protocol](https://designprotocol.substack.com).**

The Protocol publishes design patterns and strategic insight for building better crypto products and brands. This MCP server packages every article (105 so far) and 11 working frameworks so Claude, Cursor or any MCP client can:

- **Advise** on a product situation with frameworks and cited passages ("our DEX landing page gets traffic but nobody connects a wallet")
- **Critique** screens, flows, landing pages and brand assets with the Design Critique Framework and Design Review Checklist
- **Audit and score** products with the 15-Minute Design Audit and the Design Maturity Index
- **Design**: write a concrete design brief for a screen or feature, sized to the company's stage, which an agent can then build
- **Research**: search and read everything The Protocol has written, with links back to the source

No API keys, no accounts. Everything ships with the package.

---

## Install

### Claude Code

```bash
claude mcp add design-protocol -- npx -y design-protocol-mcp
```

### Claude Desktop / Cursor / Windsurf / any stdio client

Add this to the client's MCP config (`claude_desktop_config.json`, `~/.cursor/mcp.json`, and so on):

```json
{
  "mcpServers": {
    "design-protocol": {
      "command": "npx",
      "args": ["-y", "design-protocol-mcp"]
    }
  }
}
```

### Claude.ai, or any client that takes a URL (remote)

Add a custom connector with the hosted URL:

```
https://<your-deployment>/mcp
```

(See [Hosting](#hosting) to run your own.)

---

## What's inside

### Tools (all read-only)

| Tool | Use it to |
|---|---|
| `design_advise` | **Start here.** Describe a situation and get the frameworks that apply plus the most relevant passages, with URLs |
| `design_search` | Full-text search across every article, at section level |
| `design_get_article` | Read an article (or one section) as markdown |
| `design_list_articles` | Browse the catalog by topic, year or title |
| `design_list_frameworks` | See the 11 frameworks and when to use each |
| `design_get_framework` | Get a framework in full: steps, questions, scoring, pitfalls |
| `design_score_audit` | Score the 15-Minute Design Audit (10 answers, 0-2 each) and get your blocker and fixes |
| `design_assess_maturity` | Place a company on the Design Maturity Index and compare it with its stage |

### Prompts (slash commands in clients that support them)

| Prompt | What it does |
|---|---|
| `critique` | A structured critique in five phases, ending in at most five prioritized, stage-appropriate changes |
| `audit` | Walks through the 15-Minute Design Audit (interview or self-assess), then scores it |
| `design_brief` | Acts as the designer: positioning, pattern choice, layout, states, copy, trust signals, what to skip, metrics |

### Frameworks

15-Minute Design Audit · Design Critique Framework · Design Review Checklist · Design Maturity Index · What You Can Skip at 0→1 · Positioning Before Design · Three Landing Page Patterns · Three Onboarding Archetypes · Trust Signals in Web3 · The Screenshot Test · Brand Consistency Audit

### Resources

`protocol://about`, `protocol://articles/{slug}`, `protocol://frameworks/{id}`

---

## Try it

Once it's connected, ask your assistant:

- "Use design-protocol to critique our onboarding: users must back up a 24-word seed phrase before they see the app. We're a consumer wallet at seed stage."
- "Run the 15-minute design audit on https://example.xyz"
- "We just raised a Series A with one contract designer. What should design look like now?"
- "Write a design brief for our perp DEX's order confirmation and pending states, then build it in React."

---

## Development

```bash
npm install
npm run build        # compile to dist/
npm run smoke        # end-to-end self-check over stdio and HTTP
npm run inspect      # open the MCP Inspector UI
npm run dev          # run from source (stdio)
npm run start:http   # serve Streamable HTTP on http://127.0.0.1:3000/mcp
```

### Updating the knowledge base after a new post

```bash
npm run sync         # pulls every public post from Substack into data/articles.json
npm run build && npm run smoke
npm version patch && npm publish
```

The frameworks in `data/frameworks.json` are curated by hand. Add one there when a new post introduces a reusable method.

---

## Hosting

The same build serves Streamable HTTP (stateless) when started with `--http`, or whenever `PORT` is set.

| Env var | Default | Purpose |
|---|---|---|
| `PORT` | `3000` | Port to listen on |
| `HOST` | `0.0.0.0` when `PORT` is set, else `127.0.0.1` | Bind address |
| `ALLOWED_HOSTS` | none | Comma-separated hostnames to accept (DNS-rebinding protection), e.g. `mcp.example.com` |

- **Render:** push this repo to GitHub, then New → Blueprint (uses `render.yaml`).
- **Docker** (Railway, Fly.io, Cloud Run and others): `docker build -t design-protocol-mcp . && docker run -p 3000:3000 design-protocol-mcp`
- Health check: `GET /health`. MCP endpoint: `/mcp`.

The server is read-only and serves public content, so it needs no auth. Put it behind a rate limiter if you expect heavy traffic.

---

## License

Source code: MIT. Article content © The Protocol, all rights reserved; it's bundled so the server can cite it. See [LICENSE](LICENSE).
