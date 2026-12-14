// Mastra (@mastra/core) agent tools. npm install wikivectors @mastra/core
//
//   import { Agent } from "@mastra/core/agent";
//   import { wikivectorsTools } from "wikivectors/mastra";
//
//   const agent = new Agent({
//     id: "wikipedia-researcher",
//     name: "Wikipedia Researcher",
//     instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
//     model: "openai/gpt-4o-mini",
//     tools: wikivectorsTools({ limit: 3 }), // search, pages, answer, checks, facts
//   });
//   const result = await agent.generate("Who won the 2026 FIFA World Cup?");
//
// Zero extra runtime dependencies (uses Standard Schema v1 JSON Schema directly,
// compatible with both Zod v3 and Zod v4 Mastra apps). Text is CC BY-SA 4.0: cite the url.

import { createTool } from "@mastra/core/tools";
import { WikiVectors, _checkOpts } from "./index.js";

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

function unknownKeysIssues(obj, allowed) {
  const issues = [];
  for (const k of Object.keys(obj)) {
    if (!allowed.has(k)) {
      issues.push({ message: `Unknown property "${k}"`, path: [k] });
    }
  }
  return issues;
}

function standardSchema(schema, validate) {
  return {
    "~standard": {
      version: 1,
      vendor: "wikivectors",
      validate,
      jsonSchema: {
        input: () => schema,
        output: () => schema,
      },
    },
  };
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

function buildSearchTool(wv, defaultLimit = 5) {
  const allowed = new Set(["query", "limit"]);
  const inputSchema = standardSchema(
    {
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
    (value) => {
      if (!isPlainObject(value)) {
        return { issues: [{ message: "Input must be an object." }] };
      }
      const issues = unknownKeysIssues(value, allowed);
      if (typeof value.query !== "string" || !value.query.trim()) {
        issues.push({ message: "query must be a non-empty string.", path: ["query"] });
      }
      let limit;
      if (value.limit !== undefined && value.limit !== null) {
        if (typeof value.limit !== "number" || !Number.isInteger(value.limit) || value.limit < 1 || value.limit > MAX_LIMIT) {
          issues.push({ message: `limit must be an integer between 1 and ${MAX_LIMIT}.`, path: ["limit"] });
        } else {
          limit = value.limit;
        }
      }
      if (issues.length) return { issues };
      return { value: limit === undefined ? { query: value.query } : { query: value.query, limit } };
    },
  );

  return createTool({
    id: "search_wikipedia",
    title: "Search Wikipedia",
    description:
      "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link, permalink and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url or permalink of each paragraph you use.",
    inputSchema,
    execute: async ({ query, limit }) => {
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
  const allowed = new Set(["titles"]);
  const inputSchema = standardSchema(
    {
      type: "object",
      properties: {
        titles: {
          type: "array",
          items: { type: "string" },
          minItems: 1,
          maxItems: 20,
          description: 'Page titles, e.g. ["Ada Lovelace"] (1 to 20).',
        },
      },
      required: ["titles"],
      additionalProperties: false,
    },
    (value) => {
      if (!isPlainObject(value)) {
        return { issues: [{ message: "Input must be an object." }] };
      }
      const issues = unknownKeysIssues(value, allowed);
      if (!Array.isArray(value.titles) || value.titles.length < 1 || value.titles.length > 20) {
        issues.push({ message: "titles must be an array of 1 to 20 page titles.", path: ["titles"] });
      } else {
        for (let i = 0; i < value.titles.length; i++) {
          if (typeof value.titles[i] !== "string" || !value.titles[i].trim()) {
            issues.push({ message: "Each title must be a non-empty string.", path: ["titles", i] });
          }
        }
      }
      if (issues.length) return { issues };
      return { value: { titles: value.titles } };
    },
  );

  return createTool({
    id: "get_wikipedia_pages",
    title: "Get Wikipedia Pages",
    description:
      "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link, permalink and revision, or found: false.",
    inputSchema,
    execute: async ({ titles }) => {
      const pages = await wv.pages(titles.slice(0, 20));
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
  const allowed = new Set(["question"]);
  const inputSchema = standardSchema(
    {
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
    (value) => {
      if (!isPlainObject(value)) {
        return { issues: [{ message: "Input must be an object." }] };
      }
      const issues = unknownKeysIssues(value, allowed);
      if (typeof value.question !== "string" || !value.question.trim()) {
        issues.push({ message: "question must be a non-empty string.", path: ["question"] });
      }
      if (issues.length) return { issues };
      return { value: { question: value.question } };
    },
  );

  return createTool({
    id: "answer_wikipedia_question",
    title: "Answer Wikipedia Question",
    description:
      "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    inputSchema,
    execute: async ({ question }) => {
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
  const allowedTop = new Set(["checks", "type"]);
  const allowedItem = new Set(["name", "question", "type", "options"]);
  const inputSchema = standardSchema(
    {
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
    (value) => {
      if (!isPlainObject(value)) {
        return { issues: [{ message: "Input must be an object." }] };
      }
      const issues = unknownKeysIssues(value, allowedTop);
      let defaultType;
      if (value.type !== undefined && value.type !== null) {
        if (typeof value.type !== "string" || !CHECK_TYPES.has(value.type)) {
          issues.push({ message: "type must be one of yes_no, choice, number, text.", path: ["type"] });
        } else {
          defaultType = value.type;
        }
      }
      const normalized = [];
      if (!Array.isArray(value.checks) || value.checks.length < 1 || value.checks.length > 10) {
        issues.push({ message: "checks must be an array of 1 to 10 check items.", path: ["checks"] });
      } else {
        for (let i = 0; i < value.checks.length; i++) {
          const item = value.checks[i];
          if (!isPlainObject(item)) {
            issues.push({ message: "Each check must be an object.", path: ["checks", i] });
            continue;
          }
          for (const k of Object.keys(item)) {
            if (!allowedItem.has(k)) {
              issues.push({ message: `Unknown property "${k}"`, path: ["checks", i, k] });
            }
          }
          if (typeof item.question !== "string" || !item.question.trim()) {
            issues.push({ message: "question must be a non-empty string.", path: ["checks", i, "question"] });
          }
          const clean = { question: item.question };
          if (item.name !== undefined && item.name !== null) {
            if (typeof item.name !== "string") {
              issues.push({ message: "name must be a string.", path: ["checks", i, "name"] });
            } else {
              clean.name = item.name;
            }
          }
          if (item.type !== undefined && item.type !== null) {
            if (typeof item.type !== "string" || !CHECK_TYPES.has(item.type)) {
              issues.push({ message: "type must be one of yes_no, choice, number, text.", path: ["checks", i, "type"] });
            } else {
              clean.type = item.type;
            }
          }
          if (item.options !== undefined && item.options !== null) {
            if (
              !Array.isArray(item.options)
              || item.options.length < 2
              || item.options.length > 10
              || item.options.some((o) => typeof o !== "string" || !o.trim())
            ) {
              issues.push({ message: "options must be an array of 2 to 10 non-empty strings.", path: ["checks", i, "options"] });
            } else {
              clean.options = item.options;
            }
          }
          normalized.push(clean);
        }
      }
      if (issues.length) return { issues };
      return { value: defaultType ? { checks: normalized, type: defaultType } : { checks: normalized } };
    },
  );

  return createTool({
    id: "check_wikipedia_claims",
    title: "Check Wikipedia Claims",
    description:
      "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    inputSchema,
    execute: async ({ checks, type }) => {
      const r = await wv.checks(checks.slice(0, 10), type ? { type } : {});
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
  const allowed = new Set(["title", "as_of"]);
  const inputSchema = standardSchema(
    {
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
    (value) => {
      if (!isPlainObject(value)) {
        return { issues: [{ message: "Input must be an object." }] };
      }
      const issues = unknownKeysIssues(value, allowed);
      if (typeof value.title !== "string" || !value.title.trim()) {
        issues.push({ message: "title must be a non-empty string.", path: ["title"] });
      }
      let asOf;
      if (value.as_of !== undefined && value.as_of !== null && value.as_of !== "") {
        if (typeof value.as_of !== "string") {
          issues.push({ message: "as_of must be a YYYY-MM-DD date string.", path: ["as_of"] });
        } else {
          asOf = value.as_of;
        }
      }
      if (issues.length) return { issues };
      return { value: asOf ? { title: value.title, as_of: asOf } : { title: value.title } };
    },
  );

  return createTool({
    id: "get_wikipedia_page_facts",
    title: "Get Wikipedia Page Facts",
    description:
      "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    inputSchema,
    execute: async ({ title, as_of }) => {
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
 * Mastra (@mastra/core) Tool map backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 * Pass directly to `new Agent({ ..., tools: wikivectorsTools({ limit: 3 }) })`.
 */
export function wikivectorsTools(opts = {}) {
  const { wv, opts: o } = makeClient(opts, "wikivectorsTools", ["limit", "only"]);
  const limit = o.limit ?? 5;
  const all = {
    search_wikipedia: buildSearchTool(wv, limit),
    get_wikipedia_pages: buildPagesTool(wv),
    answer_wikipedia_question: buildAnswerTool(wv),
    check_wikipedia_claims: buildChecksTool(wv),
    get_wikipedia_page_facts: buildFactsTool(wv),
  };
  if (o.only == null) return all;
  const out = {};
  for (const name of o.only) {
    if (!(name in all)) {
      throw new Error(`wikivectorsTools: unknown tool "${name}"; use ${Object.keys(all).join(", ")}`);
    }
    out[name] = all[name];
  }
  return out;
}
