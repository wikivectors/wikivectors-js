import { WikiVectors } from "./index.js";

export type ToolName =
  | "search_wikipedia"
  | "get_wikipedia_pages"
  | "answer_wikipedia_question"
  | "check_wikipedia_claims"
  | "get_wikipedia_page_facts";

export declare const TOOL_NAMES: readonly [
  "search_wikipedia",
  "get_wikipedia_pages",
  "answer_wikipedia_question",
  "check_wikipedia_claims",
  "get_wikipedia_page_facts",
];

export interface WikiVectorsToolsOptions {
  /** Defaults to the WIKIVECTORS_KEY env var. */
  apiKey?: string;
  baseUrl?: string;
  /** Milliseconds per call (default 30000). */
  timeout?: number;
  /** Paragraphs per search when the model doesn't say (default 5, at most 10). */
  limit?: number;
  /** Keep only these tools, in order. */
  only?: Iterable<ToolName>;
  /** Use your own client instead of making one. */
  client?: WikiVectors;
}

export interface ToolJsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required: string[];
  additionalProperties: false;
}

export interface OpenAIChatTool {
  type: "function";
  function: {
    name: ToolName;
    description: string;
    parameters: ToolJsonSchema;
  };
}

export interface OpenAIResponsesTool {
  type: "function";
  name: ToolName;
  description: string;
  parameters: ToolJsonSchema;
}

export interface AnthropicTool {
  name: ToolName;
  description: string;
  input_schema: ToolJsonSchema;
}

export interface GeminiFunctionDeclaration {
  name: ToolName;
  description: string;
  parametersJsonSchema: ToolJsonSchema;
}

export interface GeminiTool {
  functionDeclarations: GeminiFunctionDeclaration[];
}

/**
 * Zero-dependency Wikipedia agent tools for OpenAI (Chat Completions & Responses API),
 * Anthropic Messages API, and Google Gemini (@google/genai & Gemini REST API).
 */
export declare class WikiVectorsTools {
  readonly limit: number;
  readonly names: readonly ToolName[];

  constructor(options?: WikiVectorsToolsOptions);

  /** Tool schemas for OpenAI Chat Completions (and OpenRouter, Groq, Ollama, LM Studio). */
  openaiChat(): OpenAIChatTool[];

  /** Tool schemas for the OpenAI Responses API. */
  openaiResponses(): OpenAIResponsesTool[];

  /** Tool schemas for the Anthropic Messages API. */
  anthropic(): AnthropicTool[];

  /** Tool schemas for Google Gemini (@google/genai and the Gemini REST API). */
  gemini(): GeminiTool[];

  /**
   * Run one tool call by name and return a JSON-serializable object.
   * `args` may be an object or a JSON string (such as OpenAI's `toolCall.function.arguments`).
   */
  call(name: string, args?: Record<string, unknown> | string | null): Promise<Record<string, unknown>>;

  /** Run one tool call by name and return a JSON string ready for a tool-result message. */
  callJson(name: string, args?: Record<string, unknown> | string | null): Promise<string>;
}
