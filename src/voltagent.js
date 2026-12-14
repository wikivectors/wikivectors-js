// VoltAgent (@voltagent/core) RAG retriever, toolkit, and agent tools.
// npm install wikivectors @voltagent/core zod
//
//   import { Agent } from "@voltagent/core";
//   import { WikiVectorsRetriever, wikivectorsToolkit, wikivectorsTools } from "wikivectors/voltagent";
//
//   // Always-on RAG retriever (or pass retriever.tool in tools: [...]):
//   const retriever = new WikiVectorsRetriever({ limit: 3 }); // reads WIKIVECTORS_KEY
//
//   // Agent with all five Wikipedia tools + shared citation instructions:
//   const agent = new Agent({
//     name: "wiki-researcher",
//     instructions: "Verify facts using Wikipedia and cite exact permalinks.",
//     model: "openai/gpt-4o-mini",
//     tools: [wikivectorsToolkit({ limit: 3 })],
//   });
//
// Zero extra runtime dependencies (`@voltagent/core` and its `zod` peer dependency
// are only needed for this import). Text is CC BY-SA 4.0: cite the url or permalink.

import { BaseRetriever, createTool, createToolkit } from "@voltagent/core";
import { z } from "zod";
import { WikiVectors, DEFAULT_BASE_URL, _checkOpts, _LIMIT_GUESSES } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;
const MAX_RETRIEVER_LIMIT = 20;

const TOOL_NAMES = [
  "search_wikipedia",
  "get_wikipedia_pages",
  "answer_wikipedia_question",
  "check_wikipedia_claims",
  "get_wikipedia_page_facts",
];

const READONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const DEFAULT_TOOLKIT_DESCRIPTION =
  "Search current English Wikipedia, read pages, get cited answers, fact-check claims, and inspect infobox facts.";

const DEFAULT_TOOLKIT_INSTRUCTIONS =
  "Use these WikiVectors tools to verify factual questions against current English Wikipedia "
  + "(kept fresh within the hour). Include the exact Wikipedia permalink (or url) returned by the tools, "
  + "credit Wikipedia (CC BY-SA 4.0), and say so instead of guessing when a fact is not found.";

const RETRIEVER_LIMIT_GUESSES = [
  ..._LIMIT_GUESSES,
  "topKResults",
  "top_k_results",
  "similarityTopK",
  "similarity_top_k",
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

function extractTextFromMessageContent(content) {
  if (!content) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && part.type === "text" && typeof part.text === "string") {
          return part.text;
        }
        return "";
      })
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

function extractQuery(input) {
  if (typeof input === "string") return input.trim();
  if (!Array.isArray(input) || input.length === 0) return "";
  const lastUser = [...input].reverse().find((m) => m && m.role === "user");
  const target = lastUser ?? input[input.length - 1];
  return extractTextFromMessageContent(target?.content).trim();
}

function formatPassage(p) {
  const heading = p.section ? `### ${p.title} — ${p.section}` : `### ${p.title}`;
  const link = p.permalink || p.url || "";
  const rev = p.revision_id != null ? ` (revision ${p.revision_id})` : "";
  const sourceLine = link ? `Source: ${link}${rev}` : "";
  return [heading, sourceLine, p.text ?? ""].filter(Boolean).join("\n");
}

/**
 * VoltAgent `BaseRetriever` backed by WikiVectors' current English Wikipedia index.
 * Pass directly as `new Agent({ retriever })` for always-on RAG, or pass `retriever.tool`
 * inside `tools: [retriever.tool]` so the agent searches Wikipedia when needed.
 */
export class WikiVectorsRetriever extends BaseRetriever {
  constructor(opts = {}) {
    if (opts != null && (typeof opts !== "object" || Array.isArray(opts))) {
      throw new TypeError("WikiVectorsRetriever() options must be an object, like { limit: 3 }.");
    }
    const {
      apiKey,
      baseUrl = DEFAULT_BASE_URL,
      limit = 5,
      maxAgeDays,
      minMatch,
      timeout,
      client,
      toolName,
      toolDescription,
      logger,
      ...rest
    } = opts || {};

    for (const [optName, v] of Object.entries(rest)) {
      if (RETRIEVER_LIMIT_GUESSES.includes(optName)) {
        const n = Number.isInteger(v) ? v : 5;
        throw new TypeError(
          `WikiVectorsRetriever() has no option "${optName}". Use limit: ${n} for how many paragraphs to return `
          + "(default 5, up to 20). Docs: https://www.npmjs.com/package/wikivectors",
        );
      }
    }
    _checkOpts("WikiVectorsRetriever", rest, [
      "apiKey", "baseUrl", "limit", "maxAgeDays", "minMatch", "timeout", "client",
      "toolName", "toolDescription", "logger",
    ]);

    super({
      toolName: toolName ?? "search_wikipedia",
      toolDescription:
        toolDescription ??
        "Search current English Wikipedia in plain English and return cited paragraphs with exact revision permalinks.",
      ...(logger ? { logger } : {}),
    });

    this._wv = client ?? new WikiVectors({ apiKey, baseUrl, timeout });
    this.limit = Math.min(Math.max(1, Math.trunc(limit)), MAX_RETRIEVER_LIMIT);
    this.maxAgeDays = maxAgeDays;
    this.minMatch = minMatch;
  }

  getObservabilityAttributes() {
    const attrs = {
      "wikivectors.source": "wikipedia",
      "wikivectors.limit": this.limit,
    };
    if (this.maxAgeDays !== undefined) attrs["wikivectors.max_age_days"] = this.maxAgeDays;
    if (this.minMatch !== undefined) attrs["wikivectors.min_match"] = this.minMatch;
    return attrs;
  }

  async retrieve(input, options = {}) {
    const query = extractQuery(input);
    if (!query) return "";

    const searchOpts = { limit: this.limit };
    if (this.maxAgeDays !== undefined) searchOpts.maxAgeDays = this.maxAgeDays;
    if (this.minMatch !== undefined) searchOpts.minMatch = this.minMatch;

    const results = await this._wv.search(query, searchOpts);
    const references = results.map((p) =>
      pick(p, ["title", "section", "url", "permalink", "revision_id", "attribution", "score", "text"]),
    );

    if (options?.context && typeof options.context.set === "function") {
      options.context.set("wikivectors.references", references);
    }

    if (results.length === 0) return "";
    return `${results.map(formatPassage).join("\n\n")}\n\nSource license: ${LICENSE}`;
  }
}

/**
 * Create a VoltAgent `WikiVectorsRetriever` (`BaseRetriever`) backed by WikiVectors.
 */
export function wikivectorsRetriever(opts = {}) {
  return new WikiVectorsRetriever(opts);
}

function buildSearchTool(wv, defaultLimit = 5) {
  return createTool({
    name: "search_wikipedia",
    description:
      "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
    parameters: z.object({
      query: z.string().min(1).describe("What to look for, as a question or a few words."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_LIMIT)
        .optional()
        .describe(`Paragraphs to return (1 to ${MAX_LIMIT}, default ${defaultLimit}).`),
    }),
    mcp: { annotations: READONLY_ANNOTATIONS },
    execute: async ({ query, limit } = {}) => {
      const k = Math.min(Math.max(1, limit == null ? defaultLimit : Math.trunc(limit)), MAX_LIMIT);
      const results = await wv.search(query, { limit: k });
      return {
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      };
    },
  });
}

function buildPagesTool(wv) {
  return createTool({
    name: "get_wikipedia_pages",
    description:
      "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link, permalink and revision, or found: false.",
    parameters: z.object({
      titles: z
        .array(z.string().min(1))
        .min(1)
        .max(20)
        .describe('Page titles, e.g. ["Ada Lovelace"] (1 to 20).'),
    }),
    mcp: { annotations: READONLY_ANNOTATIONS },
    execute: async ({ titles } = {}) => {
      const list = Array.isArray(titles) ? titles.slice(0, 20) : [titles];
      const pages = await wv.pages(list);
      return {
        pages: pages.map((p) => pick(p, [
          "query", "found", "title", "redirected_from", "description", "text",
          "url", "permalink", "revision_id", "revised_at", "reason",
        ])),
        license: LICENSE,
      };
    },
  });
}

function buildAnswerTool(wv) {
  return createTool({
    name: "answer_wikipedia_question",
    description:
      "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    parameters: z.object({
      question: z.string().min(1).describe("The factual question, in plain English."),
    }),
    mcp: { annotations: READONLY_ANNOTATIONS },
    execute: async ({ question } = {}) => {
      const r = await wv.answer(question);
      return {
        answered: r.answered,
        answer: r.answer,
        ...(r.detail ? { detail: r.detail } : {}),
        sources: (r.sources || []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      };
    },
  });
}

function buildChecksTool(wv) {
  const checkType = z.enum(["yes_no", "choice", "number", "text"]);
  const checkItem = z.object({
    name: z.string().optional().describe('Optional label echoed back (e.g. "born").'),
    question: z.string().min(1).describe("The question or claim to check."),
    type: checkType.optional().describe("Answer type: yes_no, choice, number, or text."),
    options: z.array(z.string()).min(2).max(10).optional().describe('Choices when type is "choice" (2 to 10 items).'),
  });

  return createTool({
    name: "check_wikipedia_claims",
    description:
      "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    parameters: z.object({
      checks: z
        .array(checkItem)
        .min(1)
        .max(10)
        .describe("1 to 10 questions or claims to check in parallel."),
      type: checkType.optional().describe("Default type for checks that omit one."),
    }),
    mcp: { annotations: READONLY_ANNOTATIONS },
    execute: async ({ checks, type } = {}) => {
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
    },
  });
}

function buildFactsTool(wv) {
  return createTool({
    name: "get_wikipedia_page_facts",
    description:
      "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    parameters: z.object({
      title: z.string().min(1).describe('Exact Wikipedia page title, e.g. "Ada Lovelace".'),
      as_of: z.string().optional().describe("Optional date (YYYY-MM-DD) for a past revision's infobox."),
    }),
    mcp: { annotations: READONLY_ANNOTATIONS },
    execute: async ({ title, as_of } = {}) => {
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
    },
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
  return selectToolNames(only, fnName).map((name) => all[name]);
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
 * VoltAgent `Tool` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  return buildToolList(wv, o, "wikivectorsTools");
}

/**
 * VoltAgent `Toolkit` bundling WikiVectors' five read-only Wikipedia agent tools
 * with optional shared grounding and citation instructions.
 */
export function wikivectorsToolkit(opts = {}) {
  const { wv, opts: o } = makeClient(
    opts,
    "wikivectorsToolkit",
    ["limit", "only", "name", "description", "instructions", "addInstructions"],
  );
  const rawName = o.name === undefined ? "wikivectors" : o.name;
  const toolkitName = typeof rawName === "string" ? rawName.trim() : "";
  if (!toolkitName) {
    throw new Error("wikivectorsToolkit: name must be a non-empty string");
  }
  const tools = buildToolList(wv, o, "wikivectorsToolkit");
  return createToolkit({
    name: toolkitName,
    description: o.description ?? DEFAULT_TOOLKIT_DESCRIPTION,
    instructions: o.instructions ?? DEFAULT_TOOLKIT_INSTRUCTIONS,
    addInstructions: o.addInstructions ?? true,
    tools,
  });
}
