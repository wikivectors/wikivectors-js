// LiveKit Agents (@livekit/agents) tools and toolset. npm install wikivectors @livekit/agents
//
//   import { voice } from "@livekit/agents";
//   import { wikivectorsTools } from "wikivectors/livekit";
//
//   const agent = new voice.Agent({
//     instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
//     tools: wikivectorsTools({ limit: 3 }), // search, pages, answer, checks, facts
//   });
//
// Or pass `tools: [wikivectorsToolset({ limit: 3 })]` (a `WikiVectorsToolset` extending
// `llm.Toolset`) to `new voice.Agent(...)` or `new voice.AgentSession(...)`.
//
// Zero extra runtime dependencies (uses OpenAI-strict raw JSON Schema directly,
// compatible with both strict and non-strict LLM providers). Text is CC BY-SA 4.0: cite the url.

import { llm } from "@livekit/agents";
import { WikiVectors, WikiVectorsError, _checkOpts } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

function pick(obj, keys) {
  return Object.fromEntries(
    keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "").map((k) => [k, obj[k]]),
  );
}

function makeClient(opts, fnName, extraKeys = []) {
  const checked = _checkOpts(fnName, opts, ["apiKey", "baseUrl", "timeout", "client", ...extraKeys]);
  const wv = checked.client ?? new WikiVectors({
    apiKey: checked.apiKey,
    baseUrl: checked.baseUrl,
    timeout: checked.timeout,
  });
  return { wv, opts: checked };
}

async function runTool(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof WikiVectorsError) {
      throw new llm.ToolError(err.message);
    }
    throw err;
  }
}

function buildSearchTool(wv, defaultLimit = 5) {
  return llm.tool({
    name: "search_wikipedia",
    description:
      "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
    parameters: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "What to look for, as a question or a few words.",
        },
        limit: {
          type: ["integer", "null"],
          description: `Paragraphs to return (1 to ${MAX_LIMIT}, default ${defaultLimit}).`,
        },
      },
      required: ["query", "limit"],
      additionalProperties: false,
    },
    execute: async ({ query, limit } = {}) => runTool(async () => {
      const k = Math.min(Math.max(1, limit == null ? defaultLimit : Math.trunc(limit)), MAX_LIMIT);
      const results = await wv.search(query, { limit: k });
      return {
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      };
    }),
  });
}

function buildPagesTool(wv) {
  return llm.tool({
    name: "get_wikipedia_pages",
    description:
      "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link, permalink and revision, or found: false.",
    parameters: {
      type: "object",
      properties: {
        titles: {
          type: "array",
          items: { type: "string" },
          description: 'Page titles, e.g. ["Ada Lovelace"] (1 to 20).',
        },
      },
      required: ["titles"],
      additionalProperties: false,
    },
    execute: async ({ titles } = {}) => runTool(async () => {
      const list = Array.isArray(titles) ? titles.slice(0, 20) : [titles];
      const pages = await wv.pages(list);
      return {
        pages: pages.map((p) => pick(p, [
          "query", "found", "title", "redirected_from", "description", "text",
          "url", "permalink", "revision_id", "revised_at", "reason",
        ])),
        license: LICENSE,
      };
    }),
  });
}

function buildAnswerTool(wv) {
  return llm.tool({
    name: "answer_wikipedia_question",
    description:
      "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    parameters: {
      type: "object",
      properties: {
        question: {
          type: "string",
          description: "The factual question, in plain English.",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
    execute: async ({ question } = {}) => runTool(async () => {
      const r = await wv.answer(question);
      return {
        answered: r.answered,
        answer: r.answer,
        ...(r.detail ? { detail: r.detail } : {}),
        sources: (r.sources || []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      };
    }),
  });
}

function buildChecksTool(wv) {
  return llm.tool({
    name: "check_wikipedia_claims",
    description:
      "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    parameters: {
      type: "object",
      properties: {
        checks: {
          type: "array",
          description: "1 to 10 questions or claims to check in parallel.",
          items: {
            type: "object",
            properties: {
              name: {
                type: ["string", "null"],
                description: 'Optional label echoed back (e.g. "born").',
              },
              question: {
                type: "string",
                description: "The question or claim to check.",
              },
              type: {
                anyOf: [
                  { type: "string", enum: ["yes_no", "choice", "number", "text"] },
                  { type: "null" },
                ],
                description: "Answer type: yes_no, choice, number, or text.",
              },
              options: {
                anyOf: [
                  { type: "array", items: { type: "string" } },
                  { type: "null" },
                ],
                description: 'Choices when type is "choice" (2 to 10 items).',
              },
            },
            required: ["name", "question", "type", "options"],
            additionalProperties: false,
          },
        },
        type: {
          anyOf: [
            { type: "string", enum: ["yes_no", "choice", "number", "text"] },
            { type: "null" },
          ],
          description: "Default type for checks that omit one.",
        },
      },
      required: ["checks", "type"],
      additionalProperties: false,
    },
    execute: async ({ checks, type } = {}) => runTool(async () => {
      const items = Array.isArray(checks) ? checks.slice(0, 10) : checks;
      const r = await wv.checks(items, type ? { type } : {});
      return {
        answered: r.answered,
        checks: (r.checks || []).map((c) => ({
          ...pick(c, ["name", "question", "type", "answered", "answer", "detail", "no_answer_reason"]),
          value: c.value ?? null,
          sources: (c.sources || []).map((s) => pick(s, ["ref", "title", "section", "url", "permalink", "revision_id", "text"])),
        })),
        license: LICENSE,
      };
    }),
  });
}

function buildFactsTool(wv) {
  return llm.tool({
    name: "get_wikipedia_page_facts",
    description:
      "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    parameters: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: 'Exact Wikipedia page title, e.g. "Ada Lovelace".',
        },
        as_of: {
          type: ["string", "null"],
          description: "Optional date (YYYY-MM-DD) for a past revision's infobox.",
        },
      },
      required: ["title", "as_of"],
      additionalProperties: false,
    },
    execute: async ({ title, as_of } = {}) => runTool(async () => {
      const r = await wv.facts(title, as_of ? { asOf: as_of } : {});
      const out = {
        ...pick(r, ["found", "title", "redirected_from", "description", "status", "url", "permalink", "revision_id", "revised_at", "reason"]),
        license: LICENSE,
      };
      if (r.infobox && typeof r.infobox === "object") {
        out.infobox = Array.isArray(r.infobox.facts)
          ? {
            ...pick(r.infobox, ["type", "name"]),
            facts: r.infobox.facts.map((f) => pick(f, ["section", "label", "value", "date"])),
          }
          : r.infobox;
      }
      return out;
    }),
  });
}

function buildToolList(wv, { limit = 5, only } = {}, fnName = "wikivectorsTools") {
  const all = {
    search_wikipedia: buildSearchTool(wv, limit),
    get_wikipedia_pages: buildPagesTool(wv),
    answer_wikipedia_question: buildAnswerTool(wv),
    check_wikipedia_claims: buildChecksTool(wv),
    get_wikipedia_page_facts: buildFactsTool(wv),
  };
  if (only == null) return Object.values(all);
  const out = [];
  for (const name of only) {
    if (!(name in all)) {
      throw new Error(`${fnName}: unknown tool "${name}"; use ${Object.keys(all).join(", ")}`);
    }
    out.push(all[name]);
  }
  return out;
}

export function searchWikipediaTool(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "searchWikipediaTool", ["limit"]);
  return buildSearchTool(wv, o.limit ?? 5);
}

export function getWikipediaPagesTool(opts = {}) {
  const { wv } = makeClient(opts, "getWikipediaPagesTool");
  return buildPagesTool(wv);
}

export function answerWikipediaQuestionTool(opts = {}) {
  const { wv } = makeClient(opts, "answerWikipediaQuestionTool");
  return buildAnswerTool(wv);
}

export function checkWikipediaClaimsTool(opts = {}) {
  const { wv } = makeClient(opts, "checkWikipediaClaimsTool");
  return buildChecksTool(wv);
}

export function getWikipediaPageFactsTool(opts = {}) {
  const { wv } = makeClient(opts, "getWikipediaPageFactsTool");
  return buildFactsTool(wv);
}

/**
 * LiveKit Agents FunctionTool array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  return buildToolList(wv, o, "wikivectorsTools");
}

/**
 * LiveKit Agents Toolset bundling WikiVectors' five Wikipedia agent tools.
 * Pass `tools: [new WikiVectorsToolset({ limit: 3 })]` to `new voice.Agent(...)`
 * or `new voice.AgentSession(...)`.
 */
export class WikiVectorsToolset extends llm.Toolset {
  constructor(opts = {}) {
    const { wv, opts: o } = makeClient(opts, "WikiVectorsToolset", ["id", "limit", "only"]);
    const tools = buildToolList(wv, o, "WikiVectorsToolset");
    super({ id: o.id ?? "wikivectors", tools });
  }
}

/**
 * Build a LiveKit Agents Toolset holding WikiVectors' Wikipedia tools.
 */
export function wikivectorsToolset(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsToolset", ["id", "limit", "only"]);
  return new WikiVectorsToolset({
    id: o.id,
    limit: o.limit,
    only: o.only,
    client: wv,
  });
}
