import type { FunctionTool } from "@strands-agents/sdk";
import { WikiVectors } from "./index.js";

export type StrandsToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface StrandsToolOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface StrandsSearchToolOptions extends StrandsToolOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface StrandsToolsOptions extends StrandsSearchToolOptions {
  /** Keep only these tools. */
  only?: StrandsToolName[];
}

export declare function searchWikipediaTool(options?: StrandsSearchToolOptions): FunctionTool;
export declare function getWikipediaPagesTool(options?: StrandsToolOptions): FunctionTool;
export declare function answerWikipediaQuestionTool(options?: StrandsToolOptions): FunctionTool;
export declare function checkWikipediaClaimsTool(options?: StrandsToolOptions): FunctionTool;
export declare function getWikipediaPageFactsTool(options?: StrandsToolOptions): FunctionTool;

/**
 * AWS Strands Agents (@strands-agents/sdk) FunctionTool array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: StrandsToolsOptions): FunctionTool[];
