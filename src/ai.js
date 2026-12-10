// Vercel AI SDK tools. npm install wikivectors ai
//
//   import { generateText, stepCountIs } from "ai";
//   import { wikipediaTools } from "wikivectors/ai";
//   const { text } = await generateText({
//     model, tools: wikipediaTools(), stopWhen: stepCountIs(5),
//     prompt: "Who won the most recent Tour de France?",
//   });
//
// Each searchWikipedia or getPages call is one call on your key; answerQuestion is charged
// like /v1/answer. Text is CC BY-SA 4.0: cite the url.

import { tool, jsonSchema } from "ai";
import { WikiVectors, _checkOpts } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

function pick(obj, keys) {
  return Object.fromEntries(keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "").map((k) => [k, obj[k]]));
}

/**
 * Tools for generateText / streamText: searchWikipedia, getPages and answerQuestion.
 * Options: apiKey (default WIKIVECTORS_KEY), baseUrl, timeout, limit (paragraphs per search, default 5),
 * only (tool names to keep), client (your own WikiVectors).
 */
export function wikipediaTools(opts = {}) {
  // A guessed name (topK, api_key) would be dropped without a word: name the right one.
  const { apiKey, baseUrl, timeout, limit = 5, only, client } = _checkOpts("wikipediaTools", opts, ["apiKey", "baseUrl", "timeout", "limit", "only", "client"]);
  const wv = client ?? new WikiVectors({ apiKey, baseUrl, timeout });

  const tools = {
    searchWikipedia: tool({
      description: "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
        + "each with its page title, section, link and revision. Use it for facts, people, places, events and "
        + "anything that may have changed recently. Cite the url of each paragraph you use.",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          query: { type: "string", description: "What to look for, as a question or a few words." },
          limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `Paragraphs to return (default ${limit}).` },
        },
        required: ["query"],
        additionalProperties: false,
      }),
      execute: async ({ query, limit: n }) => {
        const k = Math.min(Math.max(1, n ?? limit), MAX_LIMIT);
        const results = await wv.search(query, { limit: k });
        return { results: results.map((p) => pick(p, ["title", "section", "text", "url", "revision_id"])), license: LICENSE };
      },
    }),

    getPages: tool({
      description: "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
        + "short description and opening text with its link and revision, or found: false.",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          titles: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20, description: "Page titles, e.g. [\"Ada Lovelace\"]." },
        },
        required: ["titles"],
        additionalProperties: false,
      }),
      execute: async ({ titles }) => {
        const pages = await wv.pages(titles);
        return { pages: pages.map((p) => pick(p, ["query", "found", "title", "redirected_from", "description", "text", "url", "revision_id", "revised_at"])), license: LICENSE };
      },
    }),

    answerQuestion: tool({
      description: "Get a short answer to a factual question from current English Wikipedia, with the paragraphs "
        + "it cites. Says answered: false rather than guess.",
      inputSchema: jsonSchema({
        type: "object",
        properties: {
          question: { type: "string", description: "The question, in plain English." },
        },
        required: ["question"],
        additionalProperties: false,
      }),
      execute: async ({ question }) => {
        const r = await wv.answer(question);
        return {
          answered: r.answered,
          answer: r.answer,
          sources: (r.sources ?? []).map((s) => pick(s, ["title", "section", "url", "revision_id", "text"])),
        };
      },
    }),
  };

  if (!only) return tools;
  return Object.fromEntries(only.map((name) => {
    if (!tools[name]) throw new Error(`wikipediaTools: unknown tool ${name}; use ${Object.keys(tools).join(", ")}`);
    return [name, tools[name]];
  }));
}
