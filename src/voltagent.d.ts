import type {
  BaseMessage,
  BaseRetriever,
  RetrieveOptions,
  RetrieverOptions,
  Tool,
  Toolkit,
} from "@voltagent/core";
import { WikiVectors } from "./index.js";

export type VoltAgentToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface VoltAgentBaseOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per WikiVectors HTTP call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface VoltAgentSearchToolOptions extends VoltAgentBaseOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface VoltAgentToolsOptions extends VoltAgentSearchToolOptions {
  /** Keep only these tools. */
  only?: VoltAgentToolName[];
}

export interface VoltAgentToolkitOptions extends VoltAgentToolsOptions {
  /** Toolkit identifier (default "wikivectors"). */
  name?: string;
  /** Brief description of the toolkit. */
  description?: string;
  /** Shared system prompt guidance for using Wikipedia citations. */
  instructions?: string;
  /** Automatically add `instructions` to the Agent's system prompt (default true). */
  addInstructions?: boolean;
}

export interface VoltAgentRetrieverOptions extends VoltAgentBaseOptions, RetrieverOptions {
  /** Paragraphs to return per query (default 5, up to 20). */
  limit?: number;
  /** Only return pages edited within this many days. */
  maxAgeDays?: number;
  /** Minimum semantic match score (0 to 1). */
  minMatch?: number;
}

export type VoltAgentWikipediaTool = Tool<any, any>;

/**
 * VoltAgent `BaseRetriever` backed by WikiVectors' current English Wikipedia index.
 * Pass as `new Agent({ retriever })` for always-on RAG or use `retriever.tool` in `tools: [...]`.
 */
export declare class WikiVectorsRetriever extends BaseRetriever {
  readonly limit: number;
  readonly maxAgeDays: number | undefined;
  readonly minMatch: number | undefined;

  constructor(options?: VoltAgentRetrieverOptions);
  getObservabilityAttributes(): Record<string, unknown>;
  retrieve(input: string | BaseMessage[], options?: RetrieveOptions): Promise<string>;
}

export declare function wikivectorsRetriever(options?: VoltAgentRetrieverOptions): WikiVectorsRetriever;

export declare function searchWikipediaTool(options?: VoltAgentSearchToolOptions): VoltAgentWikipediaTool;
export declare function getWikipediaPagesTool(options?: VoltAgentBaseOptions): VoltAgentWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: VoltAgentBaseOptions): VoltAgentWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: VoltAgentBaseOptions): VoltAgentWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: VoltAgentBaseOptions): VoltAgentWikipediaTool;

/**
 * VoltAgent `Tool` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: VoltAgentToolsOptions): VoltAgentWikipediaTool[];

/**
 * VoltAgent `Toolkit` bundling WikiVectors' five read-only Wikipedia agent tools
 * with optional shared grounding and citation instructions.
 */
export declare function wikivectorsToolkit(options?: VoltAgentToolkitOptions): Toolkit;
