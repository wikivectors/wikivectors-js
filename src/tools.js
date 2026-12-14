// Zero-dependency agent tools for OpenAI (Chat Completions & Responses API),
// Anthropic Messages API, and Google Gemini (@google/genai & Gemini REST API).
//
// OpenAI Chat Completions (also OpenRouter, Groq, Ollama, LM Studio):
//   import { WikiVectorsTools } from "wikivectors/tools";
//   const tools = new WikiVectorsTools({ limit: 3 }); // reads WIKIVECTORS_KEY
//   // Pass tools.openaiChat() to openai.chat.completions.create({ ..., tools: tools.openaiChat() })
//   const content = await tools.callJson(toolCall.function.name, toolCall.function.arguments);
//
// OpenAI Responses API:
//   // Pass tools.openaiResponses() to openai.responses.create({ ..., tools: tools.openaiResponses() })
//   const output = await tools.callJson(item.name, item.arguments);
//
// Anthropic Messages API:
//   // Pass tools.anthropic() to anthropic.messages.create({ ..., tools: tools.anthropic() })
//   const content = await tools.callJson(block.name, block.input);
//
// Google Gemini (@google/genai or Gemini REST API):
//   // Pass tools.gemini() to ai.models.generateContent({ ..., config: { tools: tools.gemini() } })
//   const response = await tools.call(fc.name, fc.args);
//
// Text is CC BY-SA 4.0: cite the url.

import { WikiVectors, _checkOpts } from "./index.js";

const LICENSE = "Wikipedia text, CC BY-SA 4.0: cite the url.";
const MAX_LIMIT = 10;

export const TOOL_NAMES = Object.freeze([
  "search_wikipedia",
  "get_wikipedia_pages",
  "answer_wikipedia_question",
  "check_wikipedia_claims",
  "get_wikipedia_page_facts",
]);

function pick(obj, keys) {
  return Object.fromEntries(
    keys.filter((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== "").map((k) => [k, obj[k]]),
  );
}

function toolSpecs(defaultLimit) {
  return {
    search_wikipedia: {
      name: "search_wikipedia",
      description:
        "Search current English Wikipedia in plain English. Returns the best-matching paragraphs, "
        + "each with its page title, section, link and revision. Use it for facts, people, places, "
        + "events and anything that may have changed recently. Cite the url of each paragraph you use.",
      parameters: {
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
    get_wikipedia_pages: {
      name: "get_wikipedia_pages",
      description:
        "Look up English Wikipedia pages by exact title (redirects are followed). Returns each "
        + "page's short description and opening text with its link and revision, or found: false.",
      parameters: {
        type: "object",
        properties: {
          titles: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            maxItems: 20,
            description: 'Page titles, e.g. ["Ada Lovelace"].',
          },
        },
        required: ["titles"],
        additionalProperties: false,
      },
    },
    answer_wikipedia_question: {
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
    },
    check_wikipedia_claims: {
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
    },
    get_wikipedia_page_facts: {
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
            type: "string",
            description: "Optional date (YYYY-MM-DD) for a past revision's infobox.",
          },
        },
        required: ["title"],
        additionalProperties: false,
      },
    },
  };
}

function parseArgs(name, args) {
  if (args === undefined || args === null) return {};
  if (typeof args === "string") {
    const text = args.trim();
    if (!text) return {};
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new Error(`${name}: invalid JSON arguments: ${e.message}`);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error(`${name}: arguments must be a JSON object`);
    }
    return parsed;
  }
  if (typeof args === "object" && !Array.isArray(args)) {
    return args;
  }
  throw new Error(`${name}: arguments must be a JSON object or JSON string`);
}

/**
 * Zero-dependency Wikipedia agent tools for OpenAI (Chat Completions & Responses API),
 * Anthropic Messages API, and Google Gemini (@google/genai & Gemini REST API).
 *
 * Covers search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims and get_wikipedia_page_facts. Pass `only: [...]` to keep a subset.
 */
export class WikiVectorsTools {
  constructor(opts = {}) {
    const { apiKey, baseUrl, timeout, limit = 5, only, client } = _checkOpts(
      "WikiVectorsTools",
      opts,
      ["apiKey", "baseUrl", "timeout", "limit", "only", "client"],
    );
    this._wv = client ?? new WikiVectors({ apiKey, baseUrl, timeout });
    const n = Number(limit);
    this.limit = Math.min(Math.max(1, Number.isFinite(n) ? Math.trunc(n) : 5), MAX_LIMIT);
    this._specs = toolSpecs(this.limit);

    if (only === undefined || only === null) {
      this._names = TOOL_NAMES;
    } else {
      const picked = [];
      for (const name of only) {
        if (!this._specs[name]) {
          throw new Error(`WikiVectorsTools: unknown tool "${name}"; use ${TOOL_NAMES.join(", ")}`);
        }
        picked.push(name);
      }
      this._names = Object.freeze(picked);
    }
  }

  /** Names of the enabled tools, in order. */
  get names() {
    return this._names;
  }

  /** Tool schemas for OpenAI Chat Completions (and OpenRouter, Groq, Ollama, LM Studio). */
  openaiChat() {
    return this._names.map((name) => ({
      type: "function",
      function: {
        name: this._specs[name].name,
        description: this._specs[name].description,
        parameters: structuredClone(this._specs[name].parameters),
      },
    }));
  }

  /** Tool schemas for the OpenAI Responses API. */
  openaiResponses() {
    return this._names.map((name) => ({
      type: "function",
      name: this._specs[name].name,
      description: this._specs[name].description,
      parameters: structuredClone(this._specs[name].parameters),
    }));
  }

  /** Tool schemas for the Anthropic Messages API. */
  anthropic() {
    return this._names.map((name) => ({
      name: this._specs[name].name,
      description: this._specs[name].description,
      input_schema: structuredClone(this._specs[name].parameters),
    }));
  }

  /** Tool schemas for Google Gemini (@google/genai and the Gemini REST API). */
  gemini() {
    if (this._names.length === 0) return [];
    return [
      {
        functionDeclarations: this._names.map((name) => ({
          name: this._specs[name].name,
          description: this._specs[name].description,
          parametersJsonSchema: structuredClone(this._specs[name].parameters),
        })),
      },
    ];
  }

  /**
   * Run one tool call by name and return a JSON-serializable object.
   * `args` may be an object or a JSON string (such as OpenAI's `toolCall.function.arguments`).
   */
  async call(name, args) {
    if (!this._specs[name]) {
      throw new Error(`WikiVectorsTools: unknown tool "${name}"; use ${this._names.join(", ")}`);
    }
    if (!this._names.includes(name)) {
      throw new Error(`WikiVectorsTools: tool "${name}" is not enabled; enabled: ${this._names.join(", ")}`);
    }

    const parsed = parseArgs(name, args);
    const params = this._specs[name].parameters;
    const allowed = Object.keys(params.properties);
    const extra = Object.keys(parsed).filter((k) => !allowed.includes(k));
    if (extra.length > 0) {
      throw new Error(`${name}: unknown argument(s) ${extra.join(", ")}; allowed: ${allowed.slice().sort().join(", ")}`);
    }
    const missing = params.required.filter((k) => parsed[k] === undefined || parsed[k] === null);
    if (missing.length > 0) {
      throw new Error(`${name}: missing required argument(s): ${missing.join(", ")}`);
    }

    if (name === "search_wikipedia") {
      const n = parsed.limit !== undefined ? Number(parsed.limit) : this.limit;
      const k = Math.min(Math.max(1, Number.isFinite(n) ? Math.trunc(n) : this.limit), MAX_LIMIT);
      const results = await this._wv.search(parsed.query, { limit: k });
      return {
        results: results.map((p) => pick(p, ["title", "section", "text", "url", "permalink", "revision_id"])),
        license: LICENSE,
      };
    }

    if (name === "get_wikipedia_pages") {
      const list = Array.isArray(parsed.titles) ? parsed.titles.slice(0, 20) : [parsed.titles];
      const pages = await this._wv.pages(list);
      return {
        pages: pages.map((p) => pick(p, ["query", "found", "title", "redirected_from", "description", "text", "url", "permalink", "revision_id", "revised_at", "reason"])),
        license: LICENSE,
      };
    }

    if (name === "answer_wikipedia_question") {
      const r = await this._wv.answer(parsed.question);
      const out = {
        answered: r.answered,
        answer: r.answer,
        sources: (r.sources ?? []).map((s) => pick(s, ["title", "section", "url", "permalink", "revision_id", "text"])),
        license: LICENSE,
      };
      if (r.detail) out.detail = r.detail;
      return out;
    }

    if (name === "check_wikipedia_claims") {
      const r = await this._wv.checks(parsed.checks.slice(0, 10), parsed.type ? { type: parsed.type } : {});
      return {
        answered: r.answered,
        checks: (r.checks ?? []).map((c) => ({
          ...pick(c, ["name", "question", "type", "answered", "answer", "detail", "no_answer_reason"]),
          value: c.value ?? null,
          sources: (c.sources ?? []).map((s) => pick(s, ["ref", "title", "section", "url", "permalink", "revision_id", "text"])),
        })),
        license: LICENSE,
      };
    }

    const r = await this._wv.facts(parsed.title, parsed.as_of ? { asOf: parsed.as_of } : {});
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
  }

  /** Run one tool call by name and return a JSON string ready for a tool-result message. */
  async callJson(name, args) {
    return JSON.stringify(await this.call(name, args));
  }
}
