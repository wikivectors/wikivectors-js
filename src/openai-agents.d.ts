import type { FunctionTool } from "@openai/agents";
import { WikiVectors } from "./index.js";

export type OpenAIAgentsToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface OpenAIAgentsToolOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface OpenAIAgentsSearchToolOptions extends OpenAIAgentsToolOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface OpenAIAgentsToolsOptions extends OpenAIAgentsSearchToolOptions {
  /** Keep only these tools. */
  only?: OpenAIAgentsToolName[];
}

export declare function searchWikipediaTool(options?: OpenAIAgentsSearchToolOptions): FunctionTool;
export declare function getWikipediaPagesTool(options?: OpenAIAgentsToolOptions): FunctionTool;
export declare function answerWikipediaQuestionTool(options?: OpenAIAgentsToolOptions): FunctionTool;
export declare function checkWikipediaClaimsTool(options?: OpenAIAgentsToolOptions): FunctionTool;
export declare function getWikipediaPageFactsTool(options?: OpenAIAgentsToolOptions): FunctionTool;

/**
 * OpenAI Agents SDK (@openai/agents) strict FunctionTool objects backed by one
 * WikiVectors client: search_wikipedia, get_wikipedia_pages,
 * answer_wikipedia_question, check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: OpenAIAgentsToolsOptions): FunctionTool[];
