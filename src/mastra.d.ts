import type { Tool } from "@mastra/core/tools";
import { Check, WikiVectors } from "./index.js";

export type MastraToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface MastraToolOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface MastraSearchToolOptions extends MastraToolOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface MastraToolsOptions extends MastraSearchToolOptions {
  /** Keep only these tools. */
  only?: MastraToolName[];
}

export interface MastraSearchOutput {
  results: { title: string; section?: string; text: string; url: string; permalink?: string; revision_id: number }[];
  license: string;
}

export interface MastraPagesOutput {
  pages: {
    query: string;
    found: boolean;
    title?: string;
    redirected_from?: string;
    description?: string;
    text?: string;
    url?: string;
    permalink?: string;
    revision_id?: number;
    revised_at?: string;
    reason?: string;
  }[];
  license: string;
}

export interface MastraAnswerOutput {
  answered: boolean;
  answer?: string;
  detail?: string;
  sources: { title: string; section?: string; url: string; permalink?: string; revision_id: number; text?: string }[];
  license: string;
}

export interface MastraCheckClaimsOutput {
  answered: number;
  checks: {
    name?: string;
    question?: string;
    type?: Check["type"];
    answered: boolean;
    value: boolean | number | string | null;
    answer?: string;
    detail?: string;
    no_answer_reason?: string;
    sources: { ref?: number; title: string; section?: string; url: string; permalink?: string; revision_id: number; text?: string }[];
  }[];
  license: string;
}

export interface MastraPageFactsOutput {
  found: boolean;
  title?: string;
  redirected_from?: string;
  description?: string;
  status?: string;
  url?: string;
  permalink?: string;
  revision_id?: number;
  revised_at?: string;
  reason?: string;
  infobox?: {
    type?: string;
    name?: string;
    facts: { section?: string; label: string; value: string; date?: string }[];
  };
  license: string;
}

export type SearchWikipediaMastraTool = Tool<{ query: string; limit?: number }, MastraSearchOutput, any, any, any, "search_wikipedia">;
export type GetWikipediaPagesMastraTool = Tool<{ titles: string[] }, MastraPagesOutput, any, any, any, "get_wikipedia_pages">;
export type AnswerWikipediaQuestionMastraTool = Tool<{ question: string }, MastraAnswerOutput, any, any, any, "answer_wikipedia_question">;
export type CheckWikipediaClaimsMastraTool = Tool<{ checks: Check[]; type?: Check["type"] }, MastraCheckClaimsOutput, any, any, any, "check_wikipedia_claims">;
export type GetWikipediaPageFactsMastraTool = Tool<{ title: string; as_of?: string }, MastraPageFactsOutput, any, any, any, "get_wikipedia_page_facts">;

export type MastraWikipediaTools = {
  search_wikipedia: SearchWikipediaMastraTool;
  get_wikipedia_pages: GetWikipediaPagesMastraTool;
  answer_wikipedia_question: AnswerWikipediaQuestionMastraTool;
  check_wikipedia_claims: CheckWikipediaClaimsMastraTool;
  get_wikipedia_page_facts: GetWikipediaPageFactsMastraTool;
};

export declare function searchWikipediaTool(options?: MastraSearchToolOptions): SearchWikipediaMastraTool;
export declare function getWikipediaPagesTool(options?: MastraToolOptions): GetWikipediaPagesMastraTool;
export declare function answerWikipediaQuestionTool(options?: MastraToolOptions): AnswerWikipediaQuestionMastraTool;
export declare function checkWikipediaClaimsTool(options?: MastraToolOptions): CheckWikipediaClaimsMastraTool;
export declare function getWikipediaPageFactsTool(options?: MastraToolOptions): GetWikipediaPageFactsMastraTool;

/**
 * Mastra (@mastra/core) Tool map backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools<K extends MastraToolName = MastraToolName>(
  options?: Omit<MastraToolsOptions, "only"> & { only?: readonly K[] },
): Pick<MastraWikipediaTools, K>;
