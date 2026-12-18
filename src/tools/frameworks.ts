import type { McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { FRAMEWORK_BY_ID, FRAMEWORKS } from "../knowledge.js";
import { READ_ONLY, ResponseFormat, STAGES, errorResult, frameworkMarkdown, json, responseFormatField, text, type Stage } from "../format.js";

const AUDIT_ID = "15-minute-design-audit";
const MATURITY_ID = "design-maturity-index";

const FRAMEWORK_IDS = FRAMEWORKS.map(f => f.id);

// ---- Audit scoring ----

const AuditResultSchema = z.object({
  total: z.number(),
  max: z.number(),
  band: z.object({ label: z.string(), meaning: z.string(), next_step: z.string() }),
  sections: z.array(
    z.object({ id: z.string(), name: z.string(), score: z.number(), max: z.number(), is_low: z.boolean() })
  ),
  blocker: z.object({
    id: z.string(),
    name: z.string(),
    problem: z.string(),
    why_it_hurts: z.string(),
    fixes: z.array(z.string()),
    quick_win: z.string()
  }),
  reality_check: z.string().optional(),
  source: z.string()
});
type AuditResult = z.infer<typeof AuditResultSchema>;

export function scoreAudit(answers: number[]): AuditResult {
  const fw = FRAMEWORK_BY_ID.get(AUDIT_ID)!;
  const audit = fw.audit!;
  const total = answers.reduce((a, b) => a + b, 0);
  const sections = audit.sections.map(s => {
    const score = s.questions.reduce((acc, q) => acc + answers[q - 1], 0);
    return { id: s.id, name: s.name, score, max: s.max, is_low: score <= s.lowThreshold };
  });
  // Blocker = lowest share of its section's maximum; ties go to the earlier section (positioning first)
  const weakest = sections.reduce((w, s) => (s.score / s.max < w.score / w.max ? s : w), sections[0]);
  const ws = audit.sections.find(s => s.id === weakest.id)!;
  const band = audit.bands.find(b => total >= b.min && total <= b.max)!;
  return {
    total,
    max: 20,
    band: { label: band.label, meaning: band.meaning, next_step: band.nextStep },
    sections,
    blocker: {
      id: ws.id,
      name: ws.name,
      problem: ws.problem,
      why_it_hurts: ws.whyItHurts,
      fixes: ws.fixes,
      quick_win: ws.quickWin
    },
    ...(total < 10 ? { reality_check: audit.realityCheck } : {}),
    source: fw.url
  };
}

function auditMarkdown(r: AuditResult): string {
  const lines = [
    `# 15-Minute Design Audit: ${r.total}/${r.max}, ${r.band.label}`,
    "",
    r.band.meaning,
    `**Next step:** ${r.band.next_step}`,
    "",
    "| Section | Score | |",
    "|---|---|---|",
    ...r.sections.map(s => `| ${s.id}. ${s.name} | ${s.score}/${s.max} | ${s.is_low ? "⚠️ low" : ""} |`),
    "",
    `## Your blocker: ${r.blocker.name}`,
    `**Problem:** ${r.blocker.problem}`,
    `**Why it's killing you:** ${r.blocker.why_it_hurts}`,
    "**Fix this first:**",
    ...r.blocker.fixes.map(f => `- ${f}`),
    `**Quick win:** ${r.blocker.quick_win}`
  ];
  if (r.reality_check) lines.push("", `**Reality check:** ${r.reality_check}`);
  lines.push("", `Source: ${r.source}`);
  return lines.join("\n");
}

// ---- Design Maturity Index ----

// From the article's "Ideal Match" table
const IDEAL_LEVEL: Record<Stage, [number, number]> = {
  "pre-product": [0, 0],
  "pre-seed": [0, 1],
  seed: [1, 1],
  "pre-series-a": [2, 2],
  "series-a": [2, 3],
  "series-b-plus": [3, 4]
};
const WEIGHTS = {
  positioning: 2,
  design_team: 1,
  design_quality: 1.5,
  design_system: 1,
  conversion: 2,
  brand: 1.5
} as const;

const MaturityResultSchema = z.object({
  weighted_score: z.number(),
  level: z.number(),
  level_name: z.string(),
  level_detail: z.string(),
  stage: z.string().optional(),
  ideal_levels: z.array(z.number()).optional(),
  verdict: z.enum(["matched", "behind", "ahead", "unknown"]),
  weakest_areas: z.array(z.string()),
  next_level_plan: z.string().optional(),
  source: z.string()
});
type MaturityResult = z.infer<typeof MaturityResultSchema>;

export function assessMaturity(scores: Record<keyof typeof WEIGHTS, number>, stage?: Stage): MaturityResult {
  const fw = FRAMEWORK_BY_ID.get(MATURITY_ID)!;
  const totalWeight = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  const weighted =
    (Object.keys(WEIGHTS) as (keyof typeof WEIGHTS)[]).reduce((acc, k) => acc + scores[k] * WEIGHTS[k], 0) / totalWeight;
  // You are at a level once you mostly meet it: 1.8 counts as Level 2, 1.56 is still Level 1
  const level = Math.min(4, Math.max(0, Math.floor(weighted + 0.2)));
  const levelStep = fw.steps[level];
  const closeGap = fw.steps.find(s => s.title === "Close the gap")?.detail ?? "";
  const plan = level < 4 ? closeGap.split(/(?=\d→\d|Level \d→\d)/).find(p => p.includes(`${level}→${level + 1}`)) : undefined;
  const min = Math.min(...Object.values(scores));
  const weakest = (Object.keys(scores) as (keyof typeof WEIGHTS)[]).filter(k => scores[k] === min);
  let verdict: MaturityResult["verdict"] = "unknown";
  let ideal: [number, number] | undefined;
  if (stage) {
    ideal = IDEAL_LEVEL[stage];
    verdict = level < ideal[0] ? "behind" : level > ideal[1] ? "ahead" : "matched";
  }
  return {
    weighted_score: Math.round(weighted * 100) / 100,
    level,
    level_name: levelStep.title,
    level_detail: levelStep.detail,
    ...(stage ? { stage, ideal_levels: ideal } : {}),
    verdict,
    weakest_areas: weakest,
    ...(plan ? { next_level_plan: plan.trim() } : {}),
    source: fw.url
  };
}

function maturityMarkdown(r: MaturityResult): string {
  const verdictText: Record<MaturityResult["verdict"], string> = {
    matched: "✅ Design maturity matches your stage.",
    behind:
      "🚩 Under-designed for your stage. Expect conversion below market, looking amateur next to competitors, and trouble hiring senior talent. Level up deliberately.",
    ahead:
      "🚩 Over-designed for your stage. Expect slow iteration, high burn and design debt when you pivot. Reduce design investment and focus on business metrics.",
    unknown: "Pass a stage to compare against the ideal level for your business stage."
  };
  const lines = [
    `# Design Maturity Index: ${r.level_name}`,
    `Weighted score: ${r.weighted_score} / 4`,
    "",
    r.level_detail,
    "",
    r.stage ? `**Stage:** ${r.stage} (ideal Level ${[...new Set(r.ideal_levels)].join("-")})` : "",
    verdictText[r.verdict],
    "",
    `**Weakest areas:** ${r.weakest_areas.join(", ")}`
  ];
  if (r.next_level_plan) lines.push(`**Path to the next level:** ${r.next_level_plan}`);
  lines.push("", `Source: ${r.source}`);
  return lines.filter(l => l !== "").join("\n");
}

// ---- Registration ----

export function registerFrameworkTools(server: McpServer): void {
  server.registerTool(
    "design_list_frameworks",
    {
      title: "List Design Frameworks",
      description: `List The Protocol's curated, reusable design frameworks: audits, critique, maturity, positioning, landing pages, onboarding, trust signals, brand consistency and more. Each comes with a summary and when to use it.

Call this to choose a framework for the user's problem, then design_get_framework for the full method.`,
      inputSchema: z.strictObject({
        category: z
          .enum(["audit", "critique", "strategy", "positioning", "ux", "brand"])
          .optional()
          .describe("Only frameworks in this category"),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ category, response_format }) => {
      const list = FRAMEWORKS.filter(f => !category || f.category === category);
      if (response_format === ResponseFormat.JSON) {
        return json({
          count: list.length,
          frameworks: list.map(f => ({ id: f.id, name: f.name, category: f.category, summary: f.summary, when_to_use: f.whenToUse, url: f.url }))
        });
      }
      return text(
        [`# The Protocol: ${list.length} design frameworks`, "", ...list.map(f => frameworkMarkdown(f, { full: false }) + "\n")].join("\n")
      );
    }
  );

  server.registerTool(
    "design_get_framework",
    {
      title: "Get a Design Framework",
      description: `Get one of The Protocol's design frameworks in full: every step, questions and scoring where they exist, common mistakes, and the source article.

Apply the steps to the user's product rather than quoting them wholesale. Valid ids: ${FRAMEWORK_IDS.join(", ")}.`,
      inputSchema: z.strictObject({
        id: z.string().min(1).describe(`Framework id, e.g. 'design-critique-framework'. One of: ${FRAMEWORK_IDS.join(", ")}`),
        response_format: responseFormatField
      }),
      annotations: READ_ONLY
    },
    async ({ id, response_format }) => {
      const f = FRAMEWORK_BY_ID.get(id);
      if (!f) return errorResult(`Unknown framework '${id}'. Valid ids: ${FRAMEWORK_IDS.join(", ")}. Use design_list_frameworks to see what each one is for.`);
      if (response_format === ResponseFormat.JSON) return json({ ...f });
      return text(frameworkMarkdown(f, { full: true }));
    }
  );

  server.registerTool(
    "design_score_audit",
    {
      title: "Score the 15-Minute Design Audit",
      description: `Score The Protocol's 15-Minute Design Audit from the user's ten answers (each 0, 1 or 2). Returns the total out of 20, the score band, per-section scores, the blocker section with its fixes and quick win, and a reality check for low scores.

Get the questions first with design_get_framework(id='15-minute-design-audit'), ask the user (or assess their product honestly), then call this.
Scale: 0 = No/Rarely, 1 = Sometimes/Partially, 2 = Yes/Consistently.`,
      inputSchema: z.strictObject({
        answers: z
          .array(z.number().int().min(0).max(2))
          .length(10)
          .describe("Scores for questions 1-10 in order, each 0, 1 or 2, e.g. [2,1,0,1,1,0,2,1,0,1]")
      }),
      outputSchema: AuditResultSchema,
      annotations: READ_ONLY
    },
    async ({ answers }) => {
      const result = scoreAudit(answers);
      return {
        content: [
          { type: "text", text: auditMarkdown(result) },
          { type: "text", text: JSON.stringify(result) }
        ],
        structuredContent: result
      };
    }
  );

  const score = (label: string) => z.number().int().min(0).max(4).describe(label);
  server.registerTool(
    "design_assess_maturity",
    {
      title: "Assess Design Maturity",
      description: `Place a company on The Protocol's Design Maturity Index (Level 0 Proof of Concept to Level 4 Category Defining) from six weighted area scores (0-4 each). With a business stage, it says whether design is matched, behind (under-designed) or ahead (over-designed), and gives the path to the next level.

Useful for founders deciding what design to invest in, and for investors in diligence. Read the rubric with design_get_framework(id='design-maturity-index') if you need to score areas from evidence.`,
      inputSchema: z.strictObject({
        positioning: score("Positioning & strategy (2x weight). 0 none, 1 unclear, 2 clear but needs design refresh, 3 aligned with design, 4 category-defining"),
        design_team: score("Design team (1x). 0 founder only, 1 contractor/part-time, 2 one full-time designer, 3 2-4 designers, 4 design org of 5+"),
        design_quality: score("Design quality (1.5x). 0 functional only, 1 professional basics, 2 consistently good, 3 market competitive, 4 category defining"),
        design_system: score("Design system (1x). 0 none, 1 ad hoc patterns, 2 basic component library, 3 documented system, 4 published and maintained"),
        conversion: score("Conversion optimization (2x). 0 not tracked, 1 tracked not optimized, 2 active optimization, 3 data-driven and tested, 4 systematic program"),
        brand: score("Brand differentiation (1.5x). 0 generic, 1 basic identity, 2 clear differentiation, 3 strong brand, 4 category-defining"),
        stage: z.enum(STAGES).optional().describe("Business stage, to compare against the ideal maturity level")
      }),
      outputSchema: MaturityResultSchema,
      annotations: READ_ONLY
    },
    async ({ stage, ...scores }) => {
      const result = assessMaturity(scores, stage);
      return {
        content: [
          { type: "text", text: maturityMarkdown(result) },
          { type: "text", text: JSON.stringify(result) }
        ],
        structuredContent: result
      };
    }
  );
}
