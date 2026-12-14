// OpenAI Agents SDK (@openai/agents) tools. npm install wikivectors @openai/agents
//
//   import { Agent, run } from "@openai/agents";
//   import { wikivectorsTools } from "wikivectors/openai-agents";
//
//   const agent = new Agent({
//     name: "Wikipedia Researcher",
//     instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
//     tools: wikivectorsTools({ limit: 3 }), // search, pages, answer, checks, facts
//   });
//   const result = await run(agent, "Who won the 2026 FIFA World Cup?");
//
// Text is CC BY-SA 4.0: cite the url.

import { tool } from "@openai/agents";
import { WikiVectors, _checkOpts } from "./index.js";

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

function buildSearchTool(wv, defaultLimit = 5) {
  return tool({
    name: "search_wikipedia",
    description:
      "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
      + "each with its page title, section, link and revision. Use it for facts, people, places, "
      + "events and anything that may have changed recently. Cite the url of each paragraph you use.",
    strict: true,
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
    execute: async ({ query, limit }) => {
      const k = Math.min(Math.max(1, limit == null ? defaultLimit : Math.trunc(limit)), MAX_LIMIT);
      const results = await wv.search(query, { limit: k });
      return JSON.stringify({
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      });
    },
  });
}

function buildPagesTool(wv) {
  return tool({
    name: "get_wikipedia_pages",
    description:
      "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
      + "short description and opening text with its link and revision, or found: false.",
    strict: true,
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
    execute: async ({ titles }) => {
      const list = Array.isArray(titles) ? titles.slice(0, 20) : [titles];
      const pages = await wv.pages(list);
      return JSON.stringify({
        pages: pages.map((p) => pick(p, [
          "query", "found", "title", "redirected_from", "description", "text",
          "url", "permalink", "revision_id", "revised_at", "reason",
        ])),
        license: LICENSE,
      });
    },
  });
}

function buildAnswerTool(wv) {
  return tool({
    name: "answer_wikipedia_question",
    description:
      "Get a short answer to a factual question from current English Wikipedia, with the "
      + "paragraphs it cites. Says answered: false rather than guess.",
    strict: true,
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
    execute: async ({ question }) => {
      const r = await wv.answer(question);
      return JSON.stringify({
        answered: r.answered,
        answer: r.answer,
        ...(r.detail ? { detail: r.detail } : {}),
        sources: (r.sources || []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      });
    },
  });
}

function buildChecksTool(wv) {
  return tool({
    name: "check_wikipedia_claims",
    description:
      "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
      + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, "
      + "or answered: false.",
    strict: true,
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
    execute: async ({ checks, type }) => {
      const items = Array.isArray(checks) ? checks.slice(0, 10) : checks;
      const r = await wv.checks(items, type ? { type } : {});
      return JSON.stringify({
        answered: r.answered,
        checks: (r.checks || []).map((c) => ({
          ...pick(c, ["name", "question", "type", "answered", "answer", "detail", "no_answer_reason"]),
          value: c.value ?? null,
          sources: (c.sources || []).map((s) => pick(s, ["ref", "title", "section", "url", "permalink", "revision_id", "text"])),
        })),
        license: LICENSE,
      });
    },
  });
}

function buildFactsTool(wv) {
  return tool({
    name: "get_wikipedia_page_facts",
    description:
      "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
      + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
    strict: true,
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
      return JSON.stringify(out);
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
 * OpenAI Agents SDK (@openai/agents) strict FunctionTool objects backed by one
 * WikiVectors client: search_wikipedia, get_wikipedia_pages,
 * answer_wikipedia_question, check_wikipedia_claims, and get_wikipedia_page_facts.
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
  if (o.only == null) return Object.values(all);
  const out = [];
  for (const name of o.only) {
    if (!(name in all)) {
      throw new Error(`wikivectorsTools: unknown tool "${name}"; use ${Object.keys(all).join(", ")}`);
    }
    out.push(all[name]);
  }
  return out;
}
