// LangChain.js retriever. npm install wikivectors @langchain/core
//
//   import { WikiVectorsRetriever } from "wikivectors/langchain";
//   const docs = await new WikiVectorsRetriever({ k: 3 }).invoke("who won the 2026 FIFA World Cup");
//
// Each call is one search. Text is CC BY-SA 4.0: show metadata.attribution or the link.

import { BaseRetriever } from "@langchain/core/retrievers";
import { Document } from "@langchain/core/documents";
import { WikiVectors, DEFAULT_BASE_URL } from "./index.js";

const META = ["title", "section", "url", "permalink", "revision_id", "attribution", "score", "passage_id"];

/** Fresh English Wikipedia paragraphs as LangChain Documents, each with its link and revision. */
export class WikiVectorsRetriever extends BaseRetriever {
  static lc_name() {
    return "WikiVectorsRetriever";
  }

  lc_namespace = ["wikivectors", "retrievers"];

  constructor({ apiKey, baseUrl = DEFAULT_BASE_URL, k = 5, timeout, ...rest } = {}) {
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
