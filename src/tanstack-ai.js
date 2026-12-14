// TanStack AI (@tanstack/ai) server tools and isomorphic tool definitions.
// npm install wikivectors @tanstack/ai
//
//   import { chat } from "@tanstack/ai";
//   import { openaiText } from "@tanstack/ai-openai";
//   import { wikivectorsTools } from "wikivectors/tanstack-ai";
//
//   const result = await chat({
//     adapter: openaiText("gpt-4o-mini"),
//     threadId: "wiki-1",
//     systemPrompts: ["Verify facts using your Wikipedia tools and cite the permalink."],
//     tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
//     messages: [{ role: "user", content: "Who won the 2026 FIFA World Cup?" }],
//     stream: false,
//   });
//
// Zero extra runtime dependencies and zero Zod dependency (uses plain JSON Schema
// validated natively by @tanstack/ai). Text is CC BY-SA 4.0: cite the url.

import { toolDefinition } from "@tanstack/ai";
import { WikiVectors, _checkOpts } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

const TOOL_NAMES = [
  "search_wikipedia",
  "get_wikipedia_pages",
  "answer_wikipedia_question",
  "check_wikipedia_claims",
  "get_wikipedia_page_facts",
];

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

function selectToolNames(only, fnName) {
  if (only == null) return [...TOOL_NAMES];
  const valid = new Set(TOOL_NAMES);
  const selected = [];
  for (const name of only) {
    if (!valid.has(name)) {
      throw new Error(`${fnName}: unknown tool "${name}"; use ${TOOL_NAMES.join(", ")}`);
    }
    selected.push(name);
  }
  return selected;
}

function searchDefinition(defaultLimit = 5) {
  return toolDefinition({
    name: "search_wikipedia",
    description:
      "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
    replay: "safe",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          minLength: 1,
          description: "What to look for, as a question or a few words.",
        },
        limit: {
          type: "integer",
          minimum: 1,
          maximum: MAX_LIMIT,
          description: `Paragraphs to return (1 to ${MAX_LIMIT}, default ${defaultLimit}).`,
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  });
}

function pagesDefinition() {
  return toolDefinition({
    name: "get_wikipedia_pages",
    description:
      "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link, permalink and revision, or found: false.",
    replay: "safe",
    inputSchema: {
      type: "object",
      properties: {
        titles: {
          type: "array",
          items: { type: "string", minLength: 1 },
          minItems: 1,
          maxItems: 20,
          description: 'Page titles, e.g. ["Ada Lovelace"] (1 to 20).',
        },
      },
      required: ["titles"],
      additionalProperties: false,
    },
  });
}

function answerDefinition() {
  return toolDefinition({
    name: "answer_wikipedia_question",
    description:
      "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    replay: "safe",
    inputSchema: {
      type: "object",
      properties: {
        question: {
          type: "string",
          minLength: 1,
          description: "The factual question, in plain English.",
        },
      },
      required: ["question"],
      additionalProperties: false,
    },
  });
}

function checksDefinition() {
  return toolDefinition({
    name: "check_wikipedia_claims",
    description:
      "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    replay: "safe",
    inputSchema: {
      type: "object",
      properties: {
        checks: {
          type: "array",
          minItems: 1,
          maxItems: 10,
          description: "1 to 10 questions or claims to check in parallel.",
          items: {
            type: "object",
            properties: {
              name: {
                type: "string",
                description: 'Optional label echoed back (e.g. "born").',
              },
              question: {
                type: "string",
                minLength: 1,
                description: "The question or claim to check.",
              },
              type: {
                type: "string",
                enum: ["yes_no", "choice", "number", "text"],
                description: "Answer type: yes_no, choice, number, or text.",
              },
              options: {
                type: "array",
                items: { type: "string" },
                minItems: 2,
                maxItems: 10,
                description: 'Choices when type is "choice" (2 to 10 items).',
              },
            },
            required: ["question"],
            additionalProperties: false,
          },
        },
        type: {
          type: "string",
          enum: ["yes_no", "choice", "number", "text"],
          description: "Default type for checks that omit one.",
        },
      },
      required: ["checks"],
      additionalProperties: false,
    },
  });
}

function factsDefinition() {
  return toolDefinition({
    name: "get_wikipedia_page_facts",
    description:
      "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    replay: "safe",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          minLength: 1,
          description: 'Exact Wikipedia page title, e.g. "Ada Lovelace".',
        },
        as_of: {
          type: "string",
          description: "Optional date (YYYY-MM-DD) for a past revision's infobox.",
        },
      },
      required: ["title"],
      additionalProperties: false,
    },
  });
}

function buildSearchTool(wv, defaultLimit = 5) {
  return searchDefinition(defaultLimit).server(async ({ query, limit } = {}) => {
    const k = Math.min(Math.max(1, limit == null ? defaultLimit : Math.trunc(limit)), MAX_LIMIT);
    const results = await wv.search(query, { limit: k });
    return {
      results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
      license: LICENSE,
    };
  });
}

function buildPagesTool(wv) {
  return pagesDefinition().server(async ({ titles } = {}) => {
    const list = Array.isArray(titles) ? titles.slice(0, 20) : [titles];
    const pages = await wv.pages(list);
    return {
      pages: pages.map((p) => pick(p, [
        "query", "found", "title", "redirected_from", "description", "text",
        "url", "permalink", "revision_id", "revised_at", "reason",
      ])),
      license: LICENSE,
    };
  });
}

function buildAnswerTool(wv) {
  return answerDefinition().server(async ({ question } = {}) => {
    const r = await wv.answer(question);
    return {
      answered: r.answered,
      answer: r.answer,
      ...(r.detail ? { detail: r.detail } : {}),
      sources: (r.sources || []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
      license: LICENSE,
    };
  });
}

function buildChecksTool(wv) {
  return checksDefinition().server(async ({ checks, type } = {}) => {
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
  });
}

function buildFactsTool(wv) {
  return factsDefinition().server(async ({ title, as_of } = {}) => {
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
  });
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
 * TanStack AI `ServerTool` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  const all = {
    search_wikipedia: buildSearchTool(wv, o.limit ?? 5),
    get_wikipedia_pages: buildPagesTool(wv),
    answer_wikipedia_question: buildAnswerTool(wv),
    check_wikipedia_claims: buildChecksTool(wv),
    get_wikipedia_page_facts: buildFactsTool(wv),
  };
  return selectToolNames(o.only, "wikivectorsTools").map((name) => all[name]);
}

/**
 * Isomorphic TanStack AI `ToolDefinition` objects (no API key needed) for
 * sharing schemas between server and client or attaching custom `.server()` / `.client()` handlers.
 */
export function wikivectorsToolDefinitions(opts = {}) {
  const o = _checkOpts("wikivectorsToolDefinitions", opts, ["limit", "only"]);
  const all = {
    search_wikipedia: searchDefinition(o.limit ?? 5),
    get_wikipedia_pages: pagesDefinition(),
    answer_wikipedia_question: answerDefinition(),
    check_wikipedia_claims: checksDefinition(),
    get_wikipedia_page_facts: factsDefinition(),
  };
  return selectToolNames(o.only, "wikivectorsToolDefinitions").map((name) => all[name]);
}
