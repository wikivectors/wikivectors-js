import { BaseRetriever } from "@llamaindex/core/retriever";
import type { JSONValue } from "@llamaindex/core/global";
import type { QueryBundle } from "@llamaindex/core/query-engine";
import type { NodeWithScore } from "@llamaindex/core/schema";
import type { FunctionTool } from "@llamaindex/core/tools";
import { Check, WikiVectors } from "./index.js";

export interface WikiVectorsRetrieverOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Paragraphs per query (default 5). */
  k?: number;
  /** Milliseconds (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

/** Metadata on each TextNode. Text is CC BY-SA 4.0: show attribution or the link. */
export interface WikiVectorsNodeMetadata {
  title: string;
  section?: string;
  url: string;
  permalink: string;
  revision_id: number;
  attribution?: string;
  passage_id: number;
}

/** Fresh English Wikipedia paragraphs as LlamaIndex.TS NodeWithScore objects. Each call is one search. */
export declare class WikiVectorsRetriever extends BaseRetriever {
  k: number;
  client: WikiVectors;
  constructor(options?: WikiVectorsRetrieverOptions);
  _retrieve(queryBundle: QueryBundle): Promise<NodeWithScore<WikiVectorsNodeMetadata>[]>;
}

export type LlamaIndexToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface LlamaIndexToolOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface LlamaIndexSearchToolOptions extends LlamaIndexToolOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface LlamaIndexToolsOptions extends LlamaIndexSearchToolOptions {
  /** Keep only these tools. */
  only?: LlamaIndexToolName[];
}

export type SearchWikipediaLlamaIndexTool = FunctionTool<{ query: string; limit?: number }, Promise<JSONValue>>;
export type GetWikipediaPagesLlamaIndexTool = FunctionTool<{ titles: string[] }, Promise<JSONValue>>;
export type AnswerWikipediaQuestionLlamaIndexTool = FunctionTool<{ question: string }, Promise<JSONValue>>;
export type CheckWikipediaClaimsLlamaIndexTool = FunctionTool<{ checks: Check[]; type?: Check["type"] }, Promise<JSONValue>>;
export type GetWikipediaPageFactsLlamaIndexTool = FunctionTool<{ title: string; as_of?: string }, Promise<JSONValue>>;

export type LlamaIndexWikipediaTool =
  | SearchWikipediaLlamaIndexTool
  | GetWikipediaPagesLlamaIndexTool
  | AnswerWikipediaQuestionLlamaIndexTool
  | CheckWikipediaClaimsLlamaIndexTool
  | GetWikipediaPageFactsLlamaIndexTool;

export declare function searchWikipediaTool(options?: LlamaIndexSearchToolOptions): SearchWikipediaLlamaIndexTool;
export declare function getWikipediaPagesTool(options?: LlamaIndexToolOptions): GetWikipediaPagesLlamaIndexTool;
export declare function answerWikipediaQuestionTool(options?: LlamaIndexToolOptions): AnswerWikipediaQuestionLlamaIndexTool;
export declare function checkWikipediaClaimsTool(options?: LlamaIndexToolOptions): CheckWikipediaClaimsLlamaIndexTool;
export declare function getWikipediaPageFactsTool(options?: LlamaIndexToolOptions): GetWikipediaPageFactsLlamaIndexTool;

/**
 * LlamaIndex.TS (@llamaindex/core) FunctionTool array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: LlamaIndexToolsOptions): LlamaIndexWikipediaTool[];
