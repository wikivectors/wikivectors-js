import { BaseRetriever, type BaseRetrieverInput } from "@langchain/core/retrievers";
import { Document } from "@langchain/core/documents";
import type { StructuredToolInterface } from "@langchain/core/tools";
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

export type LangChainToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface LangChainToolsOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
  /** Keep only these tools. */
  only?: LangChainToolName[];
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

/**
 * LangChain.js / LangGraph.js agent tools backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: LangChainToolsOptions): StructuredToolInterface[];
