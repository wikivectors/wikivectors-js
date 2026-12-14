import type { McpSdkServerConfigWithInstance, SdkMcpToolDefinition } from "@anthropic-ai/claude-agent-sdk";
import { WikiVectors } from "./index.js";

export type ClaudeAgentToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export interface ClaudeAgentBaseOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per WikiVectors HTTP call (default 30000). */
  timeout?: number;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface ClaudeAgentSearchToolOptions extends ClaudeAgentBaseOptions {
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
}

export interface ClaudeAgentToolsOptions extends ClaudeAgentSearchToolOptions {
  /** Keep only these tools. */
  only?: ClaudeAgentToolName[];
}

export interface ClaudeAgentMcpServerOptions extends ClaudeAgentToolsOptions {
  /** MCP server name (default "wikivectors"). */
  name?: string;
  /** MCP server version (default wikivectors SDK version). */
  version?: string;
  /** Optional MCP server instructions returned from initialize. */
  instructions?: string;
  /** When true, tools are always loaded into the prompt rather than deferred behind tool search. */
  alwaysLoad?: boolean;
}

export interface ClaudeAgentAllowedToolsOptions {
  /** MCP server key in `mcpServers` (default "wikivectors"). */
  serverName?: string;
  /** Keep only these tools. */
  only?: ClaudeAgentToolName[];
}

export type ClaudeAgentWikipediaTool = SdkMcpToolDefinition<any>;

export declare function searchWikipediaTool(options?: ClaudeAgentSearchToolOptions): ClaudeAgentWikipediaTool;
export declare function getWikipediaPagesTool(options?: ClaudeAgentBaseOptions): ClaudeAgentWikipediaTool;
export declare function answerWikipediaQuestionTool(options?: ClaudeAgentBaseOptions): ClaudeAgentWikipediaTool;
export declare function checkWikipediaClaimsTool(options?: ClaudeAgentBaseOptions): ClaudeAgentWikipediaTool;
export declare function getWikipediaPageFactsTool(options?: ClaudeAgentBaseOptions): ClaudeAgentWikipediaTool;

/**
 * Claude Agent SDK `SdkMcpToolDefinition` array backed by one WikiVectors client:
 * search_wikipedia, get_wikipedia_pages, answer_wikipedia_question,
 * check_wikipedia_claims, and get_wikipedia_page_facts.
 */
export declare function wikivectorsTools(options?: ClaudeAgentToolsOptions): ClaudeAgentWikipediaTool[];

/**
 * In-process Claude Agent SDK MCP server (`McpSdkServerConfigWithInstance`) with WikiVectors'
 * read-only Wikipedia tools.
 */
export declare function wikivectorsMcpServer(options?: ClaudeAgentMcpServerOptions): McpSdkServerConfigWithInstance;

/**
 * Return Claude Agent SDK `allowedTools` entries (`mcp__<serverName>__<tool>`).
 */
export declare function wikivectorsAllowedTools(options?: string | ClaudeAgentAllowedToolsOptions): string[];
