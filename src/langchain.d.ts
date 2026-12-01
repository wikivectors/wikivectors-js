import { BaseRetriever, type BaseRetrieverInput } from "@langchain/core/retrievers";
import { Document } from "@langchain/core/documents";
import { WikiVectors } from "./index.js";

export interface WikiVectorsRetrieverInput extends BaseRetrieverInput {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Paragraphs per query (default 5). */
  k?: number;
  /** Milliseconds (default 30000). */
  timeout?: number;
}

/** Metadata on each Document. Text is CC BY-SA 4.0: show attribution or the link. */
export interface WikiVectorsMetadata {
  title: string;
  section?: string;
  url: string;
  permalink: string;
  revision_id: number;
  attribution?: string;
  score?: number;
  passage_id: number;
}

/** Fresh English Wikipedia paragraphs as LangChain Documents. Each call is one search. */
export declare class WikiVectorsRetriever extends BaseRetriever {
  lc_namespace: string[];
  k: number;
  client: WikiVectors;
  constructor(fields?: WikiVectorsRetrieverInput);
  _getRelevantDocuments(query: string): Promise<Document<WikiVectorsMetadata>[]>;
}
