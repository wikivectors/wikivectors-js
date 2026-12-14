import type { Tool } from "ai";
import { Check, WikiVectors } from "./index.js";

export type WikipediaToolName = "searchWikipedia" | "getPages" | "answerQuestion" | "checkClaims" | "getPageFacts";

export interface WikipediaToolsOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
  /** Keep only these tools. */
  only?: WikipediaToolName[];
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface SearchToolOutput {
  results: { title: string; section?: string; text: string; url: string; revision_id: number }[];
  license: string;
}

export interface PagesToolOutput {
  pages: { query: string; found: boolean; title?: string; redirected_from?: string; description?: string; text?: string; url?: string; revision_id?: number; revised_at?: string }[];
  license: string;
}

export interface AnswerToolOutput {
  answered: boolean;
  answer?: string;
  sources: { title: string; section?: string; url: string; revision_id: number; text?: string }[];
}

export interface CheckClaimsToolOutput {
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

export interface PageFactsToolOutput {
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

// A type alias (not an interface) so it fits the AI SDK's ToolSet index signature.
export type WikipediaTools = {
  searchWikipedia: Tool<{ query: string; limit?: number }, SearchToolOutput>;
  getPages: Tool<{ titles: string[] }, PagesToolOutput>;
  answerQuestion: Tool<{ question: string }, AnswerToolOutput>;
  checkClaims: Tool<{ checks: Check[]; type?: Check["type"] }, CheckClaimsToolOutput>;
  getPageFacts: Tool<{ title: string; asOf?: string }, PageFactsToolOutput>;
};

/** Fresh English Wikipedia as Vercel AI SDK tools, for generateText / streamText. */
export declare function wikipediaTools(options?: WikipediaToolsOptions): WikipediaTools;
