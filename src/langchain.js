// LangChain.js retriever. npm install wikivectors @langchain/core
//
//   import { WikiVectorsRetriever } from "wikivectors/langchain";
//   const docs = await new WikiVectorsRetriever({ k: 3 }).invoke("who won the 2026 FIFA World Cup");
//
// Each call is one search. Text is CC BY-SA 4.0: show metadata.attribution or the link.

import { BaseRetriever } from "@langchain/core/retrievers";
import { Document } from "@langchain/core/documents";
import { WikiVectors, DEFAULT_BASE_URL, _checkOpts, _LIMIT_GUESSES } from "./index.js";

// What other retrievers call the result count (LangChain's WikipediaRetriever
// topKResults, LlamaIndex similarityTopK, vector stores searchKwargs).
const K_GUESSES = [..._LIMIT_GUESSES.filter((g) => g !== "k"), "limit", "topKResults", "top_k_results", "similarityTopK", "similarity_top_k", "searchKwargs", "search_kwargs"];
// BaseRetriever's own constructor fields.
const BASE_FIELDS = ["callbacks", "tags", "metadata", "verbose"];

const META = ["title", "section", "url", "permalink", "revision_id", "attribution", "score", "passage_id"];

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
