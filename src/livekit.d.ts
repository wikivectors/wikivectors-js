import type { llm } from "@livekit/agents";
import { WikiVectors } from "./index.js";

export type LiveKitToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface LiveKitBaseOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface LiveKitSearchToolOptions extends LiveKitBaseOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface LiveKitToolsOptions extends LiveKitSearchToolOptions {
  /** Keep only these tools. */
  only?: LiveKitToolName[];
}

export interface LiveKitToolsetOptions extends LiveKitToolsOptions {
  /** Toolset id registered in LiveKit's ToolContext (default "wikivectors"). */
  id?: string;
}

export type LiveKitWikipediaTool = llm.FunctionTool<any, any, any>;

export declare function searchWikipediaTool(options?: LiveKitSearchToolOptions): LiveKitWikipediaTool;
export declare function getWikipediaPagesTool(options?: LiveKitBaseOptions): LiveKitWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: LiveKitBaseOptions): LiveKitWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: LiveKitBaseOptions): LiveKitWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: LiveKitBaseOptions): LiveKitWikipediaTool;

/**
 * LiveKit Agents FunctionTool array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: LiveKitToolsOptions): LiveKitWikipediaTool[];

/**
 * LiveKit Agents Toolset bundling WikiVectors' five Wikipedia agent tools.
 */
export declare class WikiVectorsToolset extends llm.Toolset {
  constructor(options?: LiveKitToolsetOptions);
}

/**
 * Build a LiveKit Agents Toolset holding WikiVectors' Wikipedia tools.
 */
export declare function wikivectorsToolset(options?: LiveKitToolsetOptions): WikiVectorsToolset;
