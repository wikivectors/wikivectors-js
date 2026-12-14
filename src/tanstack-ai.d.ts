import type { AnyServerTool, ToolDefinition } from "@tanstack/ai";
import { WikiVectors } from "./index.js";

export type TanStackAIToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface TanStackAIBaseOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per WikiVectors HTTP call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface TanStackAISearchToolOptions extends TanStackAIBaseOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface TanStackAIToolsOptions extends TanStackAISearchToolOptions {
  /** Keep only these tools. */
  only?: TanStackAIToolName[];
}

export interface TanStackAIToolDefinitionsOptions {
  /** Paragraphs per search mentioned in the schema description (default 5, at most 10). */
  limit?: number;
  /** Keep only these tools. */
  only?: TanStackAIToolName[];
}

export type TanStackAIWikipediaTool = AnyServerTool;
export type TanStackAIWikipediaToolDefinition = ToolDefinition<any, any, TanStackAIToolName>;

export declare function searchWikipediaTool(options?: TanStackAISearchToolOptions): TanStackAIWikipediaTool;
export declare function getWikipediaPagesTool(options?: TanStackAIBaseOptions): TanStackAIWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: TanStackAIBaseOptions): TanStackAIWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: TanStackAIBaseOptions): TanStackAIWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: TanStackAIBaseOptions): TanStackAIWikipediaTool;

/**
 * TanStack AI `ServerTool` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: TanStackAIToolsOptions): TanStackAIWikipediaTool[];

/**
 * Isomorphic TanStack AI `ToolDefinition` objects (no API key needed) for
 * sharing schemas between server and client or attaching custom `.server()` / `.client()` handlers.
 */
export declare function wikivectorsToolDefinitions(
  options?: TanStackAIToolDefinitionsOptions,
): TanStackAIWikipediaToolDefinition[];
