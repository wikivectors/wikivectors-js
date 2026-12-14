import type { BaseTool, BaseToolset, FunctionTool, ReadonlyContext, ToolPredicate } from "@google/adk";
import type { Schema } from "@google/genai";
import { WikiVectors } from "./index.js";

export type GoogleAdkToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface GoogleAdkToolOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface GoogleAdkSearchToolOptions extends GoogleAdkToolOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface GoogleAdkToolsOptions extends GoogleAdkSearchToolOptions {
  /** Keep only these tools. */
  only?: GoogleAdkToolName[];
}

export interface GoogleAdkToolsetOptions extends GoogleAdkToolsOptions {
  /** Optional ADK tool filter (predicate or list of tool names). */
  toolFilter?: ToolPredicate | string[];
  /** Optional prefix applied via getToolsWithPrefix(). */
  toolNamePrefix?: string;
}

export type GoogleAdkWikipediaTool = FunctionTool<Schema>;

export declare function searchWikipediaTool(options?: GoogleAdkSearchToolOptions): GoogleAdkWikipediaTool;
export declare function getWikipediaPagesTool(options?: GoogleAdkToolOptions): GoogleAdkWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: GoogleAdkToolOptions): GoogleAdkWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: GoogleAdkToolOptions): GoogleAdkWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: GoogleAdkToolOptions): GoogleAdkWikipediaTool;

/**
 * Google ADK (@google/adk) FunctionTool array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: GoogleAdkToolsOptions): GoogleAdkWikipediaTool[];

/**
 * Google ADK (@google/adk) BaseToolset exposing WikiVectors' five Wikipedia tools.
 */
export declare class WikiVectorsToolset extends BaseToolset {
  client: WikiVectors;
  constructor(options?: GoogleAdkToolsetOptions);
  getTools(readonlyContext?: ReadonlyContext): Promise<BaseTool[]>;
  close(): Promise<void>;
}

/** Convenience builder returning a WikiVectorsToolset for LlmAgent({ tools: [wikivectorsToolset()] }). */
export declare function wikivectorsToolset(options?: GoogleAdkToolsetOptions): WikiVectorsToolset;
