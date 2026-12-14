// Firebase Genkit (genkit) plugin, retriever, and agent tools. npm install wikivectors genkit
//
// Plugin + retriever + tools:
//   import { genkit } from "genkit";
//   import { wikivectorsPlugin, wikivectorsRetrieverRef, wikivectorsTools } from "wikivectors/genkit";
//
//   const ai = genkit({ plugins: [wikivectorsPlugin({ k: 3, limit: 3 })] });
//   const docs = await ai.retrieve({ retriever: wikivectorsRetrieverRef, query: "who won the 2026 FIFA World Cup" });
//   const { text } = await ai.generate({
//     model,
//     tools: wikivectorsTools({ limit: 3 }), // or ["wikivectors/search_wikipedia", ...]
//     prompt: "Who won the 2026 FIFA World Cup?",
//   });
//
// Zero extra runtime dependencies (uses Genkit's inputJsonSchema directly).
// Text is CC BY-SA 4.0: cite the url or permalink.

import { Document, retrieverRef, tool, z } from "genkit";
import { genkitPluginV2, retriever } from "genkit/plugin";
import { WikiVectors, DEFAULT_BASE_URL, _checkOpts, _LIMIT_GUESSES } from "./index.js";

const K_GUESSES = [
  ..._LIMIT_GUESSES.filter((g) => g !== "k"),
  "limit",
  "topKResults",
  "top_k_results",
  "similarityTopK",
  "similarity_top_k",
  "searchKwargs",
  "search_kwargs",
];

const RETRIEVER_META = ["title", "section", "url", "permalink", "revision_id", "attribution", "passage_id", "score"];
const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;
const CHECK_TYPES = new Set(["yes_no", "choice", "number", "text"]);

function pick(obj, keys) {
  return Object.fromEntries(
    keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "").map((k) => [k, obj[k]]),
  );
}

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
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

/** Reference to the WikiVectors Wikipedia retriever registered by wikivectorsPlugin(). */
export const wikivectorsRetrieverRef = retrieverRef({
  name: "wikivectors/wikipedia",
  info: { label: "WikiVectors Wikipedia" },
});

function buildRetriever(wv, { k = 5, maxAgeDays, minMatch, name = "wikivectors/wikipedia" } = {}) {
  const configSchema = z.object({
    k: z.number().int().min(1).max(20).optional(),
    maxAgeDays: z.number().int().min(1).max(36500).optional(),
    minMatch: z.number().min(0).max(1).optional(),
  }).passthrough();

  return retriever(
    {
      name,
      info: { label: "WikiVectors Wikipedia" },
      configSchema,
    },
    async (input, callOpts = {}) => {
      const query = typeof input === "string" ? input : (input?.text ?? "");
      const searchOpts = { limit: callOpts.k ?? k };
      const age = callOpts.maxAgeDays ?? maxAgeDays;
      const match = callOpts.minMatch ?? minMatch;
      if (age !== undefined) searchOpts.maxAgeDays = age;
      if (match !== undefined) searchOpts.minMatch = match;

      const results = await wv.search(query, searchOpts);
      const documents = results.map((p) => Document.fromText(p.text ?? "", pick(p, RETRIEVER_META)));
      return { documents };
    },
  );
}

function buildSearchTool(wv, defaultLimit = 5) {
  return tool(
    {
      name: "search_wikipedia",
      description:
        "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
        + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
        + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
      inputJsonSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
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
    },
    async (input) => {
      if (!isPlainObject(input) || typeof input.query !== "string" || !input.query.trim()) {
        throw new TypeError("search_wikipedia requires a non-empty query string.");
      }
      const rawLimit = input.limit;
      if (rawLimit !== undefined && rawLimit !== null) {
        if (typeof rawLimit !== "number" || !Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > MAX_LIMIT) {
          throw new TypeError(`search_wikipedia limit must be an integer between 1 and ${MAX_LIMIT}.`);
        }
      }
      const k = Math.min(Math.max(1, rawLimit == null ? defaultLimit : Math.trunc(rawLimit)), MAX_LIMIT);
      const results = await wv.search(input.query, { limit: k });
      return {
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      };
    },
  );
}

function buildPagesTool(wv) {
  return tool(
    {
      name: "get_wikipedia_pages",
      description:
        "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
        + "short description and opening text with its link, permalink and revision, or found: false.",
      inputJsonSchema: {
        type: "object",
        properties: {
          titles: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: 20,
            description: 'Exact Wikipedia page titles, e.g. ["Ada Lovelace"].',
          },
        },
        required: ["titles"],
        additionalProperties: false,
      },
    },
    async (input) => {
      const titles = isPlainObject(input) ? input.titles : undefined;
      if (!Array.isArray(titles) || titles.length < 1 || titles.length > 20 || titles.some((t) => typeof t !== "string" || !t.trim())) {
        throw new TypeError("get_wikipedia_pages requires titles to be a non-empty array of 1 to 20 page titles.");
      }
      const pages = await wv.pages(titles.slice(0, 20));
      return {
        pages: pages.map((p) => pick(p, [
          "query", "found", "title", "redirected_from", "description", "text",
          "url", "permalink", "revision_id", "revised_at", "reason",
        ])),
        license: LICENSE,
      };
    },
  );
}

function buildAnswerTool(wv) {
  return tool(
    {
      name: "answer_wikipedia_question",
      description:
        "Get a short answer to a factual question from current English Wikipedia, with the paragraphs "
        + "it cites. Says answered: false rather than guess.",
      inputJsonSchema: {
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
    },
    async (input) => {
      if (!isPlainObject(input) || typeof input.question !== "string" || !input.question.trim()) {
        throw new TypeError("answer_wikipedia_question requires a non-empty question string.");
      }
      const r = await wv.answer(input.question);
      const out = {
        answered: r.answered,
        answer: r.answer,
        sources: (r.sources ?? []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      };
      if (r.detail) out.detail = r.detail;
      return out;
    },
  );
}

function buildChecksTool(wv) {
  return tool(
    {
      name: "check_wikipedia_claims",
      description:
        "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
        + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, or answered: false.",
      inputJsonSchema: {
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
                name: { type: "string", description: 'Optional label echoed back (e.g. "born").' },
                question: { type: "string", description: "The question or claim to check." },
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
    },
    async (input) => {
      if (!isPlainObject(input) || !Array.isArray(input.checks) || input.checks.length < 1 || input.checks.length > 10) {
        throw new TypeError("check_wikipedia_claims requires checks to be an array of 1 to 10 claim objects.");
      }
      if (input.type !== undefined && input.type !== null && !CHECK_TYPES.has(input.type)) {
        throw new TypeError(`check_wikipedia_claims type must be one of: ${[...CHECK_TYPES].join(", ")}.`);
      }
      for (const item of input.checks) {
        if (!isPlainObject(item) || typeof item.question !== "string" || !item.question.trim()) {
          throw new TypeError("Each check in check_wikipedia_claims must have a non-empty question string.");
        }
        if (item.type !== undefined && item.type !== null && !CHECK_TYPES.has(item.type)) {
          throw new TypeError(`check type must be one of: ${[...CHECK_TYPES].join(", ")}.`);
        }
      }
      const r = await wv.checks(input.checks.slice(0, 10), input.type ? { type: input.type } : {});
      return {
        answered: r.answered,
        checks: (r.checks ?? []).map((c) => ({
          ...pick(c, ["name", "question", "type", "answered", "answer", "detail", "no_answer_reason"]),
          value: c.value ?? null,
          sources: (c.sources ?? []).map((s) => pick(s, ["ref", "title", "section", "url", "permalink", "revision_id", "text"])),
        })),
        license: LICENSE,
      };
    },
  );
}

function buildFactsTool(wv) {
  return tool(
    {
      name: "get_wikipedia_page_facts",
      description:
        "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
        + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
      inputJsonSchema: {
        type: "object",
        properties: {
          title: {
            type: "string",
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
    },
    async (input) => {
      if (!isPlainObject(input) || typeof input.title !== "string" || !input.title.trim()) {
        throw new TypeError("get_wikipedia_page_facts requires a non-empty title string.");
      }
      const date = input.as_of ?? input.asOf;
      const r = await wv.facts(input.title, date ? { asOf: date } : {});
      const out = {
        ...pick(r, [
          "found", "title", "redirected_from", "description", "status",
          "url", "permalink", "revision_id", "revised_at", "reason",
        ]),
        license: LICENSE,
      };
      if (r.infobox) {
        out.infobox = {
          ...pick(r.infobox, ["type", "name"]),
          facts: (r.infobox.facts ?? []).map((f) => pick(f, ["section", "label", "value", "date"])),
        };
      }
      return out;
    },
  );
}

export function searchWikipediaTool(opts = {}) {
  const { wv, opts: checked } = makeClient(opts, "searchWikipediaTool", ["limit"]);
  return buildSearchTool(wv, checked.limit ?? 5);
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

function buildAllTools(wv, limit, only) {
  const all = {
    search_wikipedia: buildSearchTool(wv, limit),
    get_wikipedia_pages: buildPagesTool(wv),
    answer_wikipedia_question: buildAnswerTool(wv),
    check_wikipedia_claims: buildChecksTool(wv),
    get_wikipedia_page_facts: buildFactsTool(wv),
  };
  if (!only) return Object.values(all);
  return only.map((name) => {
    if (!all[name]) {
      throw new Error(`wikivectorsTools: unknown tool ${name}; use ${Object.keys(all).join(", ")}`);
    }
    return all[name];
  });
}

/**
 * Firebase Genkit ToolAction array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: checked } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  return buildAllTools(wv, checked.limit ?? 5, checked.only);
}

/**
 * Standalone Firebase Genkit retriever returning current English Wikipedia paragraphs
 * as Document objects with title, section, url, permalink, revision_id, attribution, and score metadata.
 */
export function wikivectorsRetriever(opts = {}) {
  if (opts != null && (typeof opts !== "object" || Array.isArray(opts))) {
    throw new TypeError("wikivectorsRetriever() options must be an object, like { k: 3 }.");
  }
  const {
    apiKey,
    baseUrl = DEFAULT_BASE_URL,
    k = 5,
    maxAgeDays,
    minMatch,
    name = "wikivectors/wikipedia",
    timeout,
    client,
    ...rest
  } = opts || {};
  for (const [optName, v] of Object.entries(rest)) {
    if (K_GUESSES.includes(optName)) {
      const n = Number.isInteger(v?.k) ? v.k : Number.isInteger(v) ? v : 5;
      throw new TypeError(
        `wikivectorsRetriever() has no option "${optName}". Use k: ${n} for how many paragraphs to return `
        + "(default 5, up to 20). Docs: https://www.npmjs.com/package/wikivectors",
      );
    }
  }
  _checkOpts("wikivectorsRetriever", rest, ["apiKey", "baseUrl", "k", "maxAgeDays", "minMatch", "name", "timeout", "client"]);
  const wv = client ?? new WikiVectors({ apiKey, baseUrl, timeout });
  return buildRetriever(wv, { k, maxAgeDays, minMatch, name });
}

/**
 * Firebase Genkit v2 plugin registering the wikivectors/wikipedia retriever and
 * WikiVectors' five Wikipedia agent tools (wikivectors/search_wikipedia, etc.).
 */
export function wikivectorsPlugin(opts = {}) {
  const { wv, opts: checked } = makeClient(opts, "wikivectorsPlugin", ["k", "limit", "maxAgeDays", "minMatch", "only"]);
  const retrieverAction = buildRetriever(wv, {
    k: checked.k ?? checked.limit ?? 5,
    maxAgeDays: checked.maxAgeDays,
    minMatch: checked.minMatch,
  });
  const tools = buildAllTools(wv, checked.limit ?? 5, checked.only);
  return genkitPluginV2({
    name: "wikivectors",
    init: () => [retrieverAction, ...tools],
  });
}
