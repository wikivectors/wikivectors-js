// LangChain.js retriever and agent tools. npm install wikivectors @langchain/core
//
// Retriever:
//   import { WikiVectorsRetriever } from "wikivectors/langchain";
//   const docs = await new WikiVectorsRetriever({ k: 3 }).invoke("who won the 2026 FIFA World Cup");
//
// Agent tools:
//   import { wikivectorsTools } from "wikivectors/langchain";
//   const tools = wikivectorsTools({ limit: 3 }); // search, pages, answer, checks, facts
//
// Text is CC BY-SA 4.0: show metadata.attribution or cite the url.

import { BaseRetriever } from "@langchain/core/retrievers";
import { Document } from "@langchain/core/documents";
import { tool } from "@langchain/core/tools";
import { WikiVectors, DEFAULT_BASE_URL, _checkOpts, _LIMIT_GUESSES } from "./index.js";

// What other retrievers call the result count (LangChain's WikipediaRetriever
// topKResults, LlamaIndex similarityTopK, vector stores searchKwargs).
const K_GUESSES = [..._LIMIT_GUESSES.filter((g) => g !== "k"), "limit", "topKResults", "top_k_results", "similarityTopK", "similarity_top_k", "searchKwargs", "search_kwargs"];
// BaseRetriever's own constructor fields.
const BASE_FIELDS = ["callbacks", "tags", "metadata", "verbose"];

const META = ["title", "section", "url", "permalink", "revision_id", "attribution", "score", "passage_id"];
const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

function pick(obj, keys) {
  return Object.fromEntries(keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "").map((k) => [k, obj[k]]));
}

/** Fresh English Wikipedia paragraphs as LangChain Documents, each with its link and revision. */
export class WikiVectorsRetriever extends BaseRetriever {
  static lc_name() {
    return "WikiVectorsRetriever";
  }

  lc_namespace = ["wikivectors", "retrievers"];

  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, k = 5, timeout, ...rest } = {}) {
    // LangChain's base class drops names it doesn't know: say the right one instead.
    for (const [name, v] of Object.entries(rest)) {
      if (K_GUESSES.includes(name)) {
        const n = Number.isInteger(v?.k) ? v.k : Number.isInteger(v) ? v : 5;
        throw new TypeError(`WikiVectorsRetriever has no option "${name}". Use k: ${n} for how many paragraphs to return (default 5, up to 20). Docs: https://www.npmjs.com/package/wikivectors`);
      }
    }
    _checkOpts("WikiVectorsRetriever", rest, ["apiKey", "baseUrl", "k", "timeout", ...BASE_FIELDS]);
    super(rest);
    this.k = k;
    this.client = new WikiVectors({ apiKey, baseUrl, timeout });
  }

  async _getRelevantDocuments(query) {
    const results = await this.client.search(query, { limit: this.k });
    return results.map((p) => new Document({
      pageContent: p.text,
      metadata: Object.fromEntries(META.filter((m) => p[m] !== undefined).map((m) => [m, p[m]])),
    }));
  }
}

/**
 * LangChain.js / LangGraph.js agent tools backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims and get_wikipedia_page_facts.
 * Options: apiKey (default WIKIVECTORS_KEY), baseUrl, timeout,
 * limit (paragraphs per search, default 5), only (tool names to keep),
 * client (your own WikiVectors).
 */
export function wikivectorsTools(opts = {}) {
  const { apiKey, baseUrl, timeout, limit = 5, only, client } = _checkOpts(
    "wikivectorsTools",
    opts,
    ["apiKey", "baseUrl", "timeout", "limit", "only", "client"],
  );
  const wv = client ?? new WikiVectors({ apiKey, baseUrl, timeout });

  const all = {
    search_wikipedia: tool(
      async ({ query, limit: n }) => {
        const k = Math.min(Math.max(1, n ?? limit), MAX_LIMIT);
        const results = await wv.search(query, { limit: k });
        return {
          results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
          license: LICENSE,
        };
      },
      {
        name: "search_wikipedia",
        description: "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
          + "each with its page title, section, link and revision. Use it for facts, people, places, events and "
          + "anything that may have changed recently. Cite the url of each paragraph you use.",
        schema: {
          type: "object",
          properties: {
            query: { type: "string", description: "What to look for, as a question or a few words." },
            limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `Paragraphs to return (default ${limit}).` },
          },
          required: ["query"],
          additionalProperties: false,
        },
      },
    ),

    get_wikipedia_pages: tool(
      async ({ titles }) => {
        const list = Array.isArray(titles) ? titles.slice(0, 20) : [titles];
        const pages = await wv.pages(list);
        return {
          pages: pages.map((p) => pick(p, ["query", "found", "title", "redirected_from", "description", "text", "url", "permalink", "revision_id", "revised_at", "reason"])),
          license: LICENSE,
        };
      },
      {
        name: "get_wikipedia_pages",
        description: "Look up English Wikipedia pages by exact title (redirects are followed). Returns each page's "
          + "short description and opening text with its link and revision, or found: false.",
        schema: {
          type: "object",
          properties: {
            titles: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 20, description: "Page titles, e.g. [\"Ada Lovelace\"]." },
          },
          required: ["titles"],
          additionalProperties: false,
        },
      },
    ),

    answer_wikipedia_question: tool(
      async ({ question }) => {
        const r = await wv.answer(question);
        const out = {
          answered: r.answered,
          answer: r.answer,
          sources: (r.sources ?? []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
          license: LICENSE,
        };
        if (r.detail) out.detail = r.detail;
        return out;
      },
      {
        name: "answer_wikipedia_question",
        description: "Get a short answer to a factual question from current English Wikipedia, with the paragraphs "
          + "it cites. Says answered: false rather than guess.",
        schema: {
          type: "object",
          properties: {
            question: { type: "string", description: "The factual question, in plain English." },
          },
          required: ["question"],
          additionalProperties: false,
        },
      },
    ),

    check_wikipedia_claims: tool(
      async ({ checks, type }) => {
        const r = await wv.checks(checks.slice(0, 10), type ? { type } : {});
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
      {
        name: "check_wikipedia_claims",
        description: "Fact-check or answer up to 10 typed questions in parallel from current English Wikipedia "
          + "(yes_no, choice, number or text). Each check returns a typed value and cited passages, or answered: false.",
        schema: {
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
                  name: { type: "string", description: "Optional label echoed back (e.g. \"born\")." },
                  question: { type: "string", description: "The question or claim to check." },
                  type: { type: "string", enum: ["yes_no", "choice", "number", "text"], description: "Answer type." },
                  options: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 10, description: "Choices when type is \"choice\"." },
                },
                required: ["question"],
                additionalProperties: false,
              },
            },
            type: { type: "string", enum: ["yes_no", "choice", "number", "text"], description: "Default type for checks that omit one." },
          },
          required: ["checks"],
          additionalProperties: false,
        },
      },
    ),

    get_wikipedia_page_facts: tool(
      async ({ title, as_of, asOf }) => {
        const date = as_of ?? asOf;
        const r = await wv.facts(title, date ? { asOf: date } : {});
        const out = {
          ...pick(r, ["found", "title", "redirected_from", "description", "status", "url", "permalink", "revision_id", "revised_at", "reason"]),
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
      {
        name: "get_wikipedia_page_facts",
        description: "Read a Wikipedia page's infobox as structured facts (born, died, population, founders, etc.). "
          + "Pass as_of (YYYY-MM-DD) for the infobox as Wikipedia had it on that date.",
        schema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Exact Wikipedia page title, e.g. \"Ada Lovelace\"." },
            as_of: { type: "string", description: "Optional date (YYYY-MM-DD) for a past revision's infobox." },
          },
          required: ["title"],
          additionalProperties: false,
        },
      },
    ),
  };

  if (!only) return Object.values(all);
  return only.map((name) => {
    if (!all[name]) {
      throw new Error(`wikivectorsTools: unknown tool ${name}; use ${Object.keys(all).join(", ")}`);
    }
    return all[name];
  });
}
