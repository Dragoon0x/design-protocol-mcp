import { completable, type McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { STAGES } from "./format.js";

const PRODUCT_TYPES = [
  "wallet",
  "dex",
  "perp exchange",
  "lending protocol",
  "L1/L2 chain",
  "payments / checkout",
  "NFT marketplace",
  "launchpad",
  "prediction market",
  "social app",
  "AI agent",
  "dev tool / infrastructure",
  "DAO / governance",
  "game"
];

const complete = (values: readonly string[]) => (value: string | undefined) =>
  values.filter(v => v.toLowerCase().startsWith((value ?? "").toLowerCase()));

const user = (t: string) => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: t } }] });

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "critique",
    {
      title: "Design critique (The Protocol)",
      description: "Critique a screen, flow, landing page or brand asset using The Protocol's Critique Framework and Design Review Checklist, ending in concrete, prioritized changes.",
      argsSchema: z.object({
        design: z.string().describe("What to critique: describe it, paste copy or code, or reference an attached screenshot or URL"),
        goal: z.string().optional().describe("What the design is meant to achieve and for whom"),
        product_type: completable(z.string().optional().describe("Kind of product, e.g. wallet, dex"), complete(PRODUCT_TYPES)),
        stage: completable(z.string().optional().describe(`Company stage: ${STAGES.join(", ")}`), complete(STAGES))
      })
    },
    async ({ design, goal, product_type, stage }) =>
      user(`Act as a senior product designer applying The Protocol's design thinking (designprotocol.substack.com).

Critique this design:
${design}
${goal ? `\nGoal / audience: ${goal}` : ""}${product_type ? `\nProduct type: ${product_type}` : ""}${stage ? `\nStage: ${stage}` : ""}

Method:
1. Call design_get_framework with id "design-critique-framework" and id "design-review-checklist".
2. Call design_advise with a one-line description of this design and its goal${product_type ? ` (product_type "${product_type}")` : ""}${stage ? ` (stage "${stage}")` : ""}, to pull the most relevant principles.
3. Write the critique in the framework's phases:
   - **Context**: restate the problem, audience and stage as you understand them. Flag assumptions.
   - **Clarifying questions**: the 3-5 questions you'd ask the designer.
   - **Observations**: factual, value-free notes (hierarchy, consistency, copy, states, accessibility, responsive, brand).
   - **Reactions with reasoning**: each one stated as "X because Y", tied to a Protocol principle and cited with its article URL.
   - **Suggestions as questions**: "What if…?" options.
4. Finish with **Priority changes**: at most 5 concrete changes ordered by impact, each with what to change, why, and how you'd verify it worked. Size them to the stage, and don't recommend polish a pre-PMF team should skip.
Be direct and specific. Avoid generic design advice that doesn't trace back to the design in front of you.`)
  );

  server.registerPrompt(
    "audit",
    {
      title: "15-Minute Design Audit",
      description: "Walk through The Protocol's 15-Minute Design Audit for a product, score it, and get the blocker section with fixes.",
      argsSchema: z.object({
        product: z.string().describe("Product name, URL or description"),
        mode: completable(
          z.string().optional().describe("'interview' to ask the user each question (default), or 'assess' to score from what you can see"),
          complete(["interview", "assess"])
        )
      })
    },
    async ({ product, mode }) =>
      user(`Run The Protocol's 15-Minute Design Audit for: ${product}

1. Call design_get_framework with id "15-minute-design-audit" to get the ten questions, hints and scale (0 = No/Rarely, 1 = Sometimes/Partially, 2 = Yes/Consistently).
2. ${
        mode === "assess"
          ? "Score each question yourself from what you can observe about the product (site, screenshots, description). State the evidence behind each score, and mark any you had to guess."
          : "Ask me the questions one section at a time (A: Positioning, B: Stage Alignment, C: Execution). Include each question's hint. Wait for my answers before moving on."
      }
3. Call design_score_audit with the ten scores.
4. Present the result: total and band, section table, the blocker with its fixes and quick win. Then add 2-3 product-specific actions for the blocker section, citing the source article.`)
  );

  server.registerPrompt(
    "design_brief",
    {
      title: "Design brief / direction",
      description: "Act as the designer: produce a concrete design direction for a feature, screen or page, grounded in The Protocol's frameworks and sized to the company's stage.",
      argsSchema: z.object({
        feature: z.string().describe("The screen, flow, page or feature to design, e.g. 'swap confirmation screen' or 'landing page'"),
        product: z.string().describe("What the product is and who it's for"),
        product_type: completable(z.string().optional().describe("Kind of product, e.g. wallet, dex"), complete(PRODUCT_TYPES)),
        stage: completable(z.string().optional().describe(`Company stage: ${STAGES.join(", ")}`), complete(STAGES)),
        constraints: z.string().optional().describe("Tech stack, brand, existing design system, deadlines")
      })
    },
    async ({ feature, product, product_type, stage, constraints }) =>
      user(`Act as a senior product designer using The Protocol's design thinking (designprotocol.substack.com). Design: **${feature}**
Product: ${product}${product_type ? `\nProduct type: ${product_type}` : ""}${stage ? `\nStage: ${stage}` : ""}${constraints ? `\nConstraints: ${constraints}` : ""}

1. Call design_advise with this feature and product${stage ? ` (stage "${stage}")` : ""} and use the frameworks and passages it returns. Read full articles with design_get_article where a passage matters.
2. Write the brief:
   - **Job and positioning**: who this is for, the one job it does, the one-line message it must land.
   - **Pattern choice**: which Protocol pattern applies (landing page type, onboarding archetype, trust strategy and so on) and why.
   - **Layout and hierarchy**: the order of content, what is biggest, the primary action, information density.
   - **Key states**: default, empty, loading/pending (use the wait well), error (say how to fix it), success (apply the Screenshot Test where it's a shareable moment).
   - **Copy**: headline, CTA labels, key microcopy, written as plain language with outcomes, not technology.
   - **Trust signals**: which ones, where, and how each is verifiable.
   - **Skip for now**: what not to build at this stage.
   - **Success metrics**: how you'll know it works.
3. If the user's environment can produce UI (code, Figma or other design tools), offer to implement the brief as a working first version.
Cite the articles you rely on with their URLs.`)
  );
}
