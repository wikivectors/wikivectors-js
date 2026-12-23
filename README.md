# wikivectors

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-wikivectors-wikivectors-js-556a4e6b/badge.svg)](https://www.tensorblock.co/mcp/servers/github-wikivectors-wikivectors-js-556a4e6b)

**Today's Wikipedia for your AI app, in one call.** AI models stop learning the day they're made, and they guess at facts few people know. WikiVectors hands your app the right paragraphs from current English Wikipedia, found by meaning, each with its link, exact revision and license line, so the model answers from sources it can cite.

## What it fixes

We tested each one. Full method and data in the linked guides.

| Problem | Without WikiVectors | With WikiVectors |
|---|---|---|
| **Out-of-date knowledge.** The model doesn't know what happened after its cutoff. | AI alone: **0 of 15** questions about 2026 right | **15 of 15**. Wikipedia edits reach us within the hour. ([test](https://wikivectors.com/guides/llm-knowledge-cutoff)) |
| **Wrong on hard facts.** Little-known facts get made up or missed. | With Wikipedia's own search: **3 to 6 of 15** right | **15 of 15** ([test](https://wikivectors.com/guides/ground-llm-in-wikipedia)) |
| **Web search costs too much.** Most questions don't need the whole web. | Web search (Exa) + model: **$7.18** per 1,000 questions | **$1.09**, 85% less, 43 of 45 right vs 45 ([test](https://wikivectors.com/guides/web-search-vs-wikipedia-for-llms)) |

- **Finds by meaning.** Ask in plain words; exact names still come first.
- **Ready to cite.** Every result has the link, the page version and the license line.
- **Never stale.** Edits on Wikipedia show up within the hour.
- **One package, many ways in.** Plain client, zero-dependency OpenAI, Anthropic and Gemini agent tools, LangChain.js retriever and agent tools, LlamaIndex.TS retriever and agent tools, Vercel AI SDK tools, OpenAI Agents SDK tools, Mastra tools, AWS Strands Agents tools, Google ADK tools and toolset, Firebase Genkit plugin, retriever and tools, and an MCP server for Claude, Cursor and VS Code.

**Free:** 1,000 searches a month, no card ([get a key](https://wikivectors.com/account)). Then $1 per 1,000, no subscription. [Try it in the browser](https://wikivectors.com/#try) with no key · [Docs](https://wikivectors.com/docs)

## Install

Zero dependencies. Works in Node 18+, Deno, Bun, edge runtimes and browsers (it uses `fetch`). Types included.

```bash
npm install wikivectors
export WIKIVECTORS_KEY=wv_live_...  # WIKIVECTORS_API_KEY is also accepted
```

## One-command MCP setup & terminal CLI (`npx wikivectors`)

Configure all installed AI coding tools (Claude Code, Claude Desktop, Cursor, VS Code, OpenAI Codex, Gemini CLI, OpenCode, Pi Coding Agent, GitHub Copilot CLI, OpenClaw, Hermes Agent, Windsurf, Kiro, Goose, Zed, Cline, LM Studio) in one command without overwriting existing servers:

```bash
npx wikivectors init                 # auto-detect tools, OAuth sign-in (/mcp/connect)
npx wikivectors init --dry-run       # preview changes without writing files
npx wikivectors init --keyless       # free tries (500/hr, no login)
```

Search, get cited answers, fact-check claims, look up pages, read infobox facts, export tables, disambiguate names, find similar pages, list titles, manage watches, and request a key right from your terminal (`search`, `page`, and `get-key` work without a key; `answer`, `check`, `facts`, `tables`, `identify`, `similar`, `changes`, `titles`, `watches`, and `page --full` / `--as-of` use `WIKIVECTORS_KEY`):

```bash
npx wikivectors get-key you@example.com
npx wikivectors search "who won the 2026 FIFA World Cup" -n 1
npx wikivectors search "who invented Python" "when was Ada Lovelace born" -n 1
npx wikivectors search "capital of Australia" --no-rerank --one-per-page -n 5
npx wikivectors search "capital of Australia" --no-deep --max-chars 1500 -n 5
npx wikivectors search -q "Tokyo" -q "Paris" --json
npx wikivectors page "Ada Lovelace"
npx wikivectors answer "when was Ada Lovelace born"
npx wikivectors check "Ada Lovelace was born in 1815" "The Eiffel Tower is in Lyon"
npx wikivectors facts Tokyo
npx wikivectors facts "Joe Biden" --as-of 2020-06-01
npx wikivectors tables "List of tallest buildings" --rows 10
npx wikivectors tables Tokyo --table 1 --csv > tokyo.csv
npx wikivectors identify "Michael Jordan" --hint "professor"
npx wikivectors similar "Ada Lovelace" -n 5
npx wikivectors changes --prefix "2026 in " -n 10
npx wikivectors titles "2026 in " -n 10
npx wikivectors watches
npx wikivectors watches add "Ada Lovelace" --callback https://example.com/hook
npx wikivectors mcp                  # stdio MCP server
```

## Search

```js
import { WikiVectors } from "wikivectors";

const wv = new WikiVectors(); // reads WIKIVECTORS_KEY
for (const p of await wv.search("who won the 2026 FIFA World Cup", { limit: 3 })) {
  console.log(p.title, p.permalink);
  console.log(p.text);
}
```

## Everything else

```js
await wv.search("who is the manager of Arsenal", { maxAgeDays: 30 }); // only pages edited in the last 30 days
await wv.search("capital of Australia", { limit: 5, rerank: false, onePerPage: true }); // faster hybrid, 1 per page
await wv.search("capital of Australia", { limit: 5, deep: false, maxChars: 1500 }); // fast mode, capped text budget
await wv.answer("who won the 2026 FIFA World Cup");        // short answer + sources, or answered: false
await wv.checks({ alive: "Is Ada Lovelace alive?" }, { type: "yes_no" }); // many typed questions in one call, each cited
await wv.checks([{ name: "born", question: "Year Ada Lovelace was born?", type: "number" }]); // value 1815
await wv.pages(["Ada Lovelace", "Alan Turing"]);           // whole pages
await wv.facts("Ada Lovelace");                            // infobox as JSON: born, died, known for...
await wv.facts("Joe Biden", { asOf: "2020-06-01" });       // the infobox as Wikipedia had it on that day
await wv.tables("List of tallest buildings");             // tables as columns + rows, with section and caption
await wv.tables("Tokyo", { table: 2 });                   // just the 2nd table (tables_total says how many)
const { csv, attribution } = await wv.tableCsv("Tokyo", { table: 2 }); // one table as CSV, plus its credit line
await wv.pages("Joe Biden", { asOf: "2020-06-01" });       // the page as it was then (1-5 titles)
await wv.pages(null, { wikidataIds: ["Q42"] });            // by Wikidata id (Douglas Adams)
await wv.identify("Michael Jordan", { hint: "professor, machine learning" });
await wv.similar("Ada Lovelace", { limit: 5 });            // pages most like this one
await wv.titles({ prefix: "2025 in " });
await wv.changes({ pages: ["Ada Lovelace"] });             // recent edits; pass next_after back as after
await wv.watch({ page: "Ada Lovelace", callbackUrl: "https://example.com/hook" });
```

Options are camelCase (`maxAgeDays`, `asOf`), where the REST API says `max_age_days`, `as_of`.
A wrong name throws a `TypeError` that says the right one, e.g. `search() has no option "max_age_days". Did you mean maxAgeDays?`
A guessed method says the right one too: `wv.page("Tokyo")` throws `WikiVectors has no method "page". Did you mean pages()?`

## LangChain.js

```bash
npm install wikivectors @langchain/core
```

Retriever:

```js
import { WikiVectorsRetriever } from "wikivectors/langchain";

const retriever = new WikiVectorsRetriever({ k: 3 }); // reads WIKIVECTORS_KEY
const docs = await retriever.invoke("who was the first woman in space");
// doc.pageContent is the paragraph; doc.metadata has title, section, url, permalink, revision_id, attribution, score
```

Agent tools (for `model.bindTools(tools)` or LangGraph.js):

```js
import { wikivectorsTools } from "wikivectors/langchain";

const tools = wikivectorsTools({ limit: 3 }); // reads WIKIVECTORS_KEY
// Keep a subset: wikivectorsTools({ only: ["search_wikipedia", "check_wikipedia_claims"] })
```

Five tools: `search_wikipedia` (paragraphs with link and revision), `get_wikipedia_pages` (pages by title), `answer_wikipedia_question` (a short cited answer), `check_wikipedia_claims` (up to 10 typed yes/no, choice, number or text checks in parallel) and `get_wikipedia_page_facts` (structured infobox facts, with optional `as_of` date). `@langchain/core` is only needed for this import; the main client has no dependencies.

## Vercel AI SDK

```bash
npm install wikivectors ai
```

```js
import { generateText, stepCountIs } from "ai";
import { wikipediaTools } from "wikivectors/ai";

const { text } = await generateText({
  model, // any AI SDK model
  tools: wikipediaTools(), // reads WIKIVECTORS_KEY
  stopWhen: stepCountIs(5),
  prompt: "Who won the 2025 Tour de France, and by how much?",
});
```

Five tools: `searchWikipedia` (paragraphs with link and revision), `getPages` (pages by title), `answerQuestion` (a short cited answer), `checkClaims` (up to 10 typed yes/no, choice, number or text checks in parallel) and `getPageFacts` (structured infobox facts, with optional `asOf` date). Keep only some with `wikipediaTools({ only: ["searchWikipedia", "checkClaims"] })`. Works with `streamText` too. `ai` is only needed for this import.

## OpenAI Agents SDK

```bash
npm install wikivectors @openai/agents
```

```js
import { Agent, run } from "@openai/agents";
import { wikivectorsTools } from "wikivectors/openai-agents";

const agent = new Agent({
  name: "Wikipedia Researcher",
  instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
  tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
});
const result = await run(agent, "Who won the 2026 FIFA World Cup?");
console.log(result.finalOutput);
```

Strict JSON-schema `FunctionTool` objects (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). `@openai/agents` is only needed for this import.

## Mastra

```bash
npm install wikivectors @mastra/core
```

```js
import { Agent } from "@mastra/core/agent";
import { wikivectorsTools } from "wikivectors/mastra";

const agent = new Agent({
  id: "wikipedia-researcher",
  name: "Wikipedia Researcher",
  instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
  model: "openai/gpt-4o-mini",
  tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
});
const result = await agent.generate("Who won the 2026 FIFA World Cup?");
console.log(result.text);
```

Five Mastra tools (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses Standard Schema v1 JSON Schema directly (zero Zod dependency; works with both Zod v3 and Zod v4 Mastra projects). `@mastra/core` is only needed for this import.

## LlamaIndex.TS

```bash
npm install wikivectors @llamaindex/core
```

```js
import { WikiVectorsRetriever, wikivectorsTools } from "wikivectors/llamaindex";

// Retriever (returns LlamaIndex NodeWithScore objects with TextNode + citation metadata):
const retriever = new WikiVectorsRetriever({ k: 3 }); // reads WIKIVECTORS_KEY
for (const { node, score } of await retriever.retrieve("who won the 2026 FIFA World Cup")) {
  console.log(score, node.metadata.title, node.metadata.permalink);
}

// Agent tools (FunctionTool[] for @llamaindex/workflow agent({ tools, llm })):
const tools = wikivectorsTools({ limit: 3 }); // optional only: [...]
```

Includes `WikiVectorsRetriever` (extends `@llamaindex/core/retriever` `BaseRetriever`) and five `FunctionTool` objects (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses JSON Schema directly with zero extra runtime dependencies. `@llamaindex/core` is only needed for this import.

## AWS Strands Agents

```bash
npm install wikivectors @strands-agents/sdk
```

```js
import { Agent } from "@strands-agents/sdk";
import { wikivectorsTools } from "wikivectors/strands";

const agent = new Agent({
  systemPrompt: "Verify facts using your Wikipedia tools and cite the permalink.",
  tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
});
const result = await agent.invoke("Who won the 2026 FIFA World Cup?");
console.log(result.toString());
```

Five Strands `FunctionTool` objects (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses JSON Schema directly with zero extra runtime dependencies. `@strands-agents/sdk` is only needed for this import.

## Google ADK

```bash
npm install wikivectors @google/adk
```

```js
import { LlmAgent } from "@google/adk";
import { wikivectorsToolset } from "wikivectors/google-adk";

const agent = new LlmAgent({
  name: "wikipedia_researcher",
  model: "gemini-2.5-flash",
  instruction: "Verify facts using your Wikipedia tools and cite the permalink.",
  tools: [wikivectorsToolset({ limit: 3 })], // reads WIKIVECTORS_KEY; optional only / toolFilter / toolNamePrefix
});
```

Includes `WikiVectorsToolset` (extends `@google/adk` `BaseToolset`) and `wikivectorsTools()` returning five `FunctionTool` objects (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses `@google/genai` `Schema` directly with zero extra runtime dependencies. `@google/adk` is only needed for this import.

## Firebase Genkit

```bash
npm install wikivectors genkit
```

```js
import { genkit } from "genkit";
import { wikivectorsPlugin, wikivectorsRetrieverRef, wikivectorsTools } from "wikivectors/genkit";

const ai = genkit({
  plugins: [wikivectorsPlugin({ k: 3, limit: 3 })], // reads WIKIVECTORS_KEY
});

// Retriever (one Search per call; returns Document objects with citation metadata):
const docs = await ai.retrieve({
  retriever: wikivectorsRetrieverRef,
  query: "who won the 2026 FIFA World Cup",
});
for (const doc of docs) {
  console.log(doc.metadata.title, doc.metadata.permalink);
}

// Agent tools (pass directly to ai.generate, or reference "wikivectors/search_wikipedia" etc.):
const tools = wikivectorsTools({ limit: 3 }); // optional only: [...]
```

Includes `wikivectorsPlugin()` (registers the `wikivectors/wikipedia` retriever and five Wikipedia tools), `wikivectorsRetriever()` (standalone retriever), `wikivectorsRetrieverRef`, and `wikivectorsTools()` (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), plus single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses Genkit's `inputJsonSchema` directly with zero extra runtime dependencies. `genkit` is only needed for this import.

## LiveKit Agents

```bash
npm install wikivectors @livekit/agents
```

```js
import { voice } from "@livekit/agents";
import { wikivectorsTools, wikivectorsToolset } from "wikivectors/livekit";

const agent = new voice.Agent({
  instructions: "Verify facts using your Wikipedia tools and cite the permalink.",
  tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
});

// Or pass tools: [wikivectorsToolset({ limit: 3 })] (a WikiVectorsToolset extending llm.Toolset)
// to new voice.Agent(...) or new voice.AgentSession(...).
```

Includes `wikivectorsTools()`, `WikiVectorsToolset` / `wikivectorsToolset()`, and single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`) for all five Wikipedia agent tools (`search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`). Uses OpenAI-strict raw JSON Schema directly with zero extra runtime dependencies and maps `WikiVectorsError` to `llm.ToolError` so voice agents receive helpful error hints. `@livekit/agents` is only needed for this import.

## Claude Agent SDK

```bash
npm install wikivectors @anthropic-ai/claude-agent-sdk
```

```js
import { query } from "@anthropic-ai/claude-agent-sdk";
import { wikivectorsAllowedTools, wikivectorsMcpServer } from "wikivectors/claude-agent-sdk";

for await (const message of query({
  prompt: "Who won the 2026 FIFA World Cup? Cite the Wikipedia permalink.",
  options: {
    systemPrompt: "Verify facts using your Wikipedia tools and cite the permalink.",
    mcpServers: { wikivectors: wikivectorsMcpServer({ limit: 3 }) }, // reads WIKIVECTORS_KEY; optional only: [...]
    allowedTools: wikivectorsAllowedTools(),
  },
})) {
  if (message.type === "result" && message.subtype === "success") {
    console.log(message.result);
  }
}
```

Includes `wikivectorsMcpServer()` (returns an in-process `McpSdkServerConfigWithInstance` with read-only MCP `ToolAnnotations`), `wikivectorsAllowedTools()` (returns `mcp__<server>__<tool>` names), `wikivectorsTools()` (five `SdkMcpToolDefinition` objects you can combine with your own `tool(...)` calls in `createSdkMcpServer()`), and single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). `@anthropic-ai/claude-agent-sdk` (and its `zod` peer dependency) are only needed for this import.

## TanStack AI

```bash
npm install wikivectors @tanstack/ai
```

```js
import { chat } from "@tanstack/ai";
import { openaiText } from "@tanstack/ai-openai"; // or any TanStack AI text adapter
import { wikivectorsTools } from "wikivectors/tanstack-ai";

const result = await chat({
  adapter: openaiText("gpt-4o-mini"),
  threadId: "wiki-1",
  systemPrompts: ["Verify facts using your Wikipedia tools and cite the permalink."],
  tools: wikivectorsTools({ limit: 3 }), // reads WIKIVECTORS_KEY; optional only: [...]
  messages: [{ role: "user", content: "Who won the 2026 FIFA World Cup?" }],
  stream: false,
});
console.log(result.text);
```

Includes `wikivectorsTools()` (five replay-safe `ServerTool` objects: `search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims`, `get_wikipedia_page_facts`), `wikivectorsToolDefinitions()` (isomorphic `ToolDefinition` objects requiring no API key), and single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). Uses plain JSON Schema validated natively by `@tanstack/ai` with zero Zod dependency and zero extra runtime dependencies. `@tanstack/ai` is only needed for this import.

## VoltAgent

```bash
npm install wikivectors @voltagent/core zod
```

```js
import { Agent } from "@voltagent/core";
import { WikiVectorsRetriever, wikivectorsToolkit } from "wikivectors/voltagent";

// Always-on RAG retriever (or pass retriever.tool inside tools: [...]):
const retriever = new WikiVectorsRetriever({ limit: 3 }); // reads WIKIVECTORS_KEY

const agent = new Agent({
  name: "wiki-researcher",
  instructions: "Verify facts with Wikipedia and cite exact permalinks.",
  model: "openai/gpt-4o-mini",
  tools: [wikivectorsToolkit({ limit: 3 })], // or wikivectorsTools({ limit: 3, only: [...] })
});
const result = await agent.generateText("Who won the 2026 FIFA World Cup?");
console.log(result.text);
```

Includes `WikiVectorsRetriever` / `wikivectorsRetriever()` (extends `@voltagent/core`'s `BaseRetriever`, handles both string and `BaseMessage[]` inputs, writes structured citations to `options.context.set("wikivectors.references", ...)`, and exposes a ready-to-use `.tool` property), `wikivectorsToolkit()` (a VoltAgent `Toolkit` with all five read-only Wikipedia agent tools and shared citation instructions), `wikivectorsTools()`, and single-tool builders (`searchWikipediaTool`, `getWikipediaPagesTool`, `answerWikipediaQuestionTool`, `checkWikipediaClaimsTool`, `getWikipediaPageFactsTool`). `@voltagent/core` and `zod` are only needed for this import.

## OpenAI, Anthropic and Gemini (zero dependencies)

Not using LangChain or the Vercel AI SDK? `wikivectors/tools` gives you the same five agent tools as OpenAI Chat Completions, OpenAI Responses, Anthropic, or Google Gemini (`@google/genai` / REST) tool schemas, plus a `call()` / `callJson()` runner, with zero extra packages.

```js
import { WikiVectorsTools } from "wikivectors/tools";

const wvTools = new WikiVectorsTools({ limit: 3 }); // reads WIKIVECTORS_KEY; optional only: [...]

// OpenAI Chat Completions (also OpenRouter, Groq, Ollama, LM Studio):
//   tools: wvTools.openaiChat()
//   const content = await wvTools.callJson(toolCall.function.name, toolCall.function.arguments);

// OpenAI Responses API:
//   tools: wvTools.openaiResponses()
//   const output = await wvTools.callJson(item.name, item.arguments);

// Anthropic Messages API:
//   tools: wvTools.anthropic()
//   const content = await wvTools.callJson(block.name, block.input);

// Google Gemini (@google/genai or Gemini REST API):
//   config: { tools: wvTools.gemini() }
//   const response = await wvTools.call(fc.name, fc.args);
```

Five tools: `search_wikipedia`, `get_wikipedia_pages`, `answer_wikipedia_question`, `check_wikipedia_claims` and `get_wikipedia_page_facts`. Use `await wvTools.call(name, args)` when the provider expects an object (like Gemini `functionResponse.response`), or `await wvTools.callJson(name, args)` for a JSON string.

## MCP server (Claude Desktop, Cursor, Cline, Windsurf)

The package also runs as an MCP server over stdio. It passes each call to the hosted server at `https://wikivectors.com/mcp` with your key, so you get the same 11 tools: `search_wikipedia`, `answer_question`, `get_pages`, `get_page_facts`, `get_page_tables`, `identify`, `find_titles`, `find_similar`, `changes_since`, `watch_page` and `get_key`.

```json
{
  "mcpServers": {
    "wikivectors": {
      "command": "npx",
      "args": ["-y", "wikivectors"],
      "env": { "WIKIVECTORS_KEY": "wv_live_..." }
    }
  }
}
```

Claude Code: `claude mcp add wikivectors -e WIKIVECTORS_KEY=wv_live_... -- npx -y wikivectors`

No key yet? Start it without one: `search_wikipedia` and `get_pages` work as free tries (500 an hour, 5 results). For the rest, ask your AI to call `get_key` with your email, or get a free key (1,000 searches a month) at https://wikivectors.com/account. Apps that take a URL can skip the command and use `https://wikivectors.com/mcp` directly. More: https://wikivectors.com/docs/mcp

### Try it on Glama

[![wikivectors MCP server](https://glama.ai/mcp/servers/wikivectors/wikivectors-js/badges/card.svg)](https://glama.ai/mcp/servers/wikivectors/wikivectors-js)

The [Glama listing](https://glama.ai/mcp/servers/wikivectors/wikivectors-js) lets you browse the tools, see the quality score and test the server online with the [MCP Inspector](https://glama.ai/mcp/inspector) before you install it.

## Let your app or AI get its own key

No key yet? Ask for one by email. The person gets a code and an Approve button; the key comes back once they click it.

```js
import { WikiVectors, requestKey } from "wikivectors";

const key = await requestKey("ada@example.com", "My App"); // logs the code, waits up to 15 min
const wv = new WikiVectors({ apiKey: key });
```

Errors throw `WikiVectorsError` with `.status`, `.code`, `.detail`, `.requestId`, `.retryable` and `.retryAfter`.
`retryable` is true when the same call can work later, after `retryAfter` seconds.
When we are busy (`rate_limited`, `search_unavailable`) the client waits and tries again
by itself, up to 2 times; those calls never ran, so nothing is charged twice.
`new WikiVectors({ maxRetries: 0 })` turns that off.
Network trouble raises the same error: `unavailable` (we are restarting, a few seconds; retried),
and status 0 with `cannot_connect` (refused; retried), `timeout` (the call may have run; not retried)
or `connection_error`.

## License

The client is MIT. Wikipedia text is CC BY-SA 4.0: show the `attribution` line, or at least the link, wherever you show the text.
