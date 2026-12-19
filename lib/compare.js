import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { CompareSchema } from "./schema.js";
import { runClaudeCli } from "./cli.js";
import { BACKEND, isDemo } from "./analyze.js";
import { slimForCompare as slim } from "../public/compare-data.js";
import { COMPARE_SYSTEM as SYSTEM, LANG_NAMES } from "../public/prompts.js";

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

let client;

export async function compare(items, goal, lang) {
  if (isDemo()) return demoCompare(items, lang);

  const outLang = LANG_NAMES[lang] ?? "Japanese";
  const text = `Products:\n${JSON.stringify(items.map(slim), null, 1)}\n\nUser's goal: ${goal || "(not given)"}\nOutput language: ${outLang}.`;
  const content = [{ type: "text", text }];

  if (BACKEND === "cli") {
    return runClaudeCli({ system: SYSTEM, content, schema: CompareSchema });
  }

  client ??= new Anthropic();
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    output_config: { effort: "medium", format: betaZodOutputFormat(CompareSchema) },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") throw Object.assign(new Error("refusal"), { code: "refusal" });
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw Object.assign(new Error("incomplete"), { code: "incomplete" });
  }
  return response.parsed_output;
}

function demoCompare(items, lang) {
  const names = items.map((i) => i.result?.product?.name ?? "?");
  const ja = lang === "ja";
  return {
    summary: ja
      ? `（デモ）${names.join("、")} を比較したサンプルです。実際の比較はデモモードを外すと表示されます。`
      : `(demo) Sample comparison of ${names.join(", ")}. Start without DEMO_MODE for a real comparison.`,
    best_for: [{ situation: ja ? "（デモ）" : "(demo)", choice: names[0], reason: ja ? "サンプルです" : "Sample only" }],
    differences: [],
    overlap: "",
    cautions: [],
  };
}
