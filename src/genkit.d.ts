import type { RetrieverAction, RetrieverReference, ToolAction } from "genkit";
import type { GenkitPluginV2 } from "genkit/plugin";
import { WikiVectors } from "./index.js";

export type GenkitToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface GenkitBaseOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface GenkitSearchToolOptions extends GenkitBaseOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface GenkitToolsOptions extends GenkitSearchToolOptions {
  /** Keep only these tools. */
  only?: GenkitToolName[];
}

export interface GenkitRetrieverOptions extends GenkitBaseOptions {
  /** Paragraphs to return per query (default 5, up to 20). */
  k?: number;
  /** Only return pages edited within this many days. */
  maxAgeDays?: number;
  /** Minimum semantic match score (0 to 1). */
  minMatch?: number;
  /** Custom retriever action name (default "wikivectors/wikipedia"). */
  name?: string;
}

export interface GenkitPluginOptions extends GenkitToolsOptions {
  /** Default paragraphs returned by the wikivectors/wikipedia retriever (default: limit or 5). */
  k?: number;
  /** Default maxAgeDays for the wikivectors/wikipedia retriever. */
  maxAgeDays?: number;
  /** Default minMatch for the wikivectors/wikipedia retriever. */
  minMatch?: number;
}

export type GenkitWikipediaTool = ToolAction<any, any>;

/** Reference to the WikiVectors Wikipedia retriever registered by wikivectorsPlugin(). */
export declare const wikivectorsRetrieverRef: RetrieverReference<any>;

export declare function searchWikipediaTool(options?: GenkitSearchToolOptions): GenkitWikipediaTool;
export declare function getWikipediaPagesTool(options?: GenkitBaseOptions): GenkitWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: GenkitBaseOptions): GenkitWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: GenkitBaseOptions): GenkitWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: GenkitBaseOptions): GenkitWikipediaTool;

/**
 * Firebase Genkit ToolAction array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: GenkitToolsOptions): GenkitWikipediaTool[];

/**
 * Standalone Firebase Genkit retriever returning current English Wikipedia paragraphs
 * as Document objects with title, section, url, permalink, revision_id, attribution, and score metadata.
 */
export declare function wikivectorsRetriever(options?: GenkitRetrieverOptions): RetrieverAction<any>;

/**
 * Firebase Genkit v2 plugin registering the wikivectors/wikipedia retriever and
 * WikiVectors' five Wikipedia agent tools (wikivectors/search_wikipedia, etc.).
 */
export declare function wikivectorsPlugin(options?: GenkitPluginOptions): GenkitPluginV2;
