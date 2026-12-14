// Claude Agent SDK (@anthropic-ai/claude-agent-sdk) in-process MCP tools and server builders.
// npm install wikivectors @anthropic-ai/claude-agent-sdk
//
//   import { query } from "@anthropic-ai/claude-agent-sdk";
//   import { wikivectorsAllowedTools, wikivectorsMcpServer } from "wikivectors/claude-agent-sdk";
//
//   for await (const message of query({
//     prompt: "Who won the 2026 FIFA World Cup? Cite the Wikipedia permalink.",
//     options: {
//       mcpServers: { wikivectors: wikivectorsMcpServer({ limit: 3 }) },
//       allowedTools: wikivectorsAllowedTools(),
//     },
//   })) {
//     ...
//   }
//
// Or pass `wikivectorsTools({ limit: 3 })` alongside your own `tool(...)` definitions into
// `createSdkMcpServer(...)`. Zero extra runtime dependencies (`@anthropic-ai/claude-agent-sdk`
// and its `zod` peer dependency are only needed for this import). Text is CC BY-SA 4.0: cite the url.

import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { VERSION, WikiVectors, WikiVectorsError, _checkOpts } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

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

async function runTool(fn) {
  try {
    const data = await fn();
    return {
      content: [{ type: "text", text: JSON.stringify(data) }],
    };
  } catch (err) {
    if (err instanceof WikiVectorsError) {
      const payload = { error: err.message, code: err.code, retryable: err.retryable };
      return {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        isError: true,
      };
    }
    throw err;
  }
}

function buildSearchTool(wv, defaultLimit = 5) {
  return tool(
    "search_wikipedia",
    "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
    {
      query: z.string().describe("What to look for, as a question or a few words."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_LIMIT)
        .optional()
        .describe(`Paragraphs to return (1 to ${MAX_LIMIT}, default ${defaultLimit}).`),
    },
    async ({ query, limit } = {}) => runTool(async () => {
      const k = Math.min(Math.max(1, limit == null ? defaultLimit : Math.trunc(limit)), MAX_LIMIT);
      const results = await wv.search(query, { limit: k });
      return {
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      };
    }),
    { annotations: READONLY_ANNOTATIONS },
  );
}

function buildPagesTool(wv) {
  return tool(
    "get_wikipedia_pages",
    "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link, permalink and revision, or found: false.",
    {
      titles: z
        .array(z.string())
        .min(1)
        .max(20)
        .describe('Page titles, e.g. ["Ada Lovelace"] (1 to 20).'),
    },
    async ({ titles } = {}) => runTool(async () => {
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
    { annotations: READONLY_ANNOTATIONS },
  );
}

function buildAnswerTool(wv) {
  return tool(
    "answer_wikipedia_question",
    "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    {
      question: z.string().describe("The factual question, in plain English."),
    },
    async ({ question } = {}) => runTool(async () => {
      const r = await wv.answer(question);
      return {
        answered: r.answered,
        answer: r.answer,
        ...(r.detail ? { detail: r.detail } : {}),
        sources: (r.sources || []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      };
    }),
    { annotations: READONLY_ANNOTATIONS },
  );
}

function buildChecksTool(wv) {
  const checkType = z.enum(["yes_no", "choice", "number", "text"]);
  const checkItem = z.object({
    name: z.string().optional().describe('Optional label echoed back (e.g. "born").'),
    question: z.string().describe("The question or claim to check."),
    type: checkType.optional().describe("Answer type: yes_no, choice, number, or text."),
    options: z.array(z.string()).optional().describe('Choices when type is "choice" (2 to 10 items).'),
  });

  return tool(
    "check_wikipedia_claims",
    "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    {
      checks: z
        .array(checkItem)
        .min(1)
        .max(10)
        .describe("1 to 10 questions or claims to check in parallel."),
      type: checkType.optional().describe("Default type for checks that omit one."),
    },
    async ({ checks, type } = {}) => runTool(async () => {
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
    { annotations: READONLY_ANNOTATIONS },
  );
}

function buildFactsTool(wv) {
  return tool(
    "get_wikipedia_page_facts",
    "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    {
      title: z.string().describe('Exact Wikipedia page title, e.g. "Ada Lovelace".'),
      as_of: z.string().optional().describe("Optional date (YYYY-MM-DD) for a past revision's infobox."),
    },
    async ({ title, as_of } = {}) => runTool(async () => {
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
    { annotations: READONLY_ANNOTATIONS },
  );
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
 * Claude Agent SDK `SdkMcpToolDefinition` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  return buildToolList(wv, o, "wikivectorsTools");
}

/**
 * In-process Claude Agent SDK MCP server (`McpSdkServerConfigWithInstance`) with WikiVectors'
 * read-only Wikipedia tools. Pass to `query({ options: { mcpServers: { wikivectors: wikivectorsMcpServer() } } })`.
 */
export function wikivectorsMcpServer(opts = {}) {
  const { wv, opts: o } = makeClient(
    opts,
    "wikivectorsMcpServer",
    ["limit", "only", "name", "version", "instructions", "alwaysLoad"],
  );
  const rawName = o.name === undefined ? "wikivectors" : o.name;
  const serverName = typeof rawName === "string" ? rawName.trim() : "";
  if (!serverName) {
    throw new Error("wikivectorsMcpServer: name must be a non-empty string");
  }
  const tools = buildToolList(wv, o, "wikivectorsMcpServer");
  const serverOpts = {
    name: serverName,
    version: o.version ?? VERSION,
    tools,
  };
  if (o.instructions !== undefined) serverOpts.instructions = o.instructions;
  if (o.alwaysLoad !== undefined) serverOpts.alwaysLoad = o.alwaysLoad;
  return createSdkMcpServer(serverOpts);
}

/**
 * Return Claude Agent SDK `allowedTools` entries (`mcp__<serverName>__<tool>`).
 * Accepts either `{ serverName, only }` or a plain server name string.
 */
export function wikivectorsAllowedTools(opts = {}) {
  const normalized = typeof opts === "string" ? { serverName: opts } : opts;
  const o = _checkOpts("wikivectorsAllowedTools", normalized, ["serverName", "only"]);
  const rawName = o.serverName === undefined ? "wikivectors" : o.serverName;
  const cleanName = typeof rawName === "string" ? rawName.trim() : "";
  if (!cleanName) {
    throw new Error("wikivectorsAllowedTools: serverName must be a non-empty string");
  }
  return selectToolNames(o.only, "wikivectorsAllowedTools").map(
    (toolName) => `mcp__${cleanName}__${toolName}`,
  );
}
