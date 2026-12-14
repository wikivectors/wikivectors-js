// Claude Agent SDK (@anthropic-ai/claude-agent-sdk) tools and in-process MCP server,
// tested against a fake API on localhost and over an in-process MCP Client/InMemoryTransport.
// Skips cleanly when @anthropic-ai/claude-agent-sdk is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let claudeMod = null;
try {
  claudeMod = await import("@anthropic-ai/claude-agent-sdk");
} catch { /* not installed */ }
const skip = claudeMod ? false : "@anthropic-ai/claude-agent-sdk not installed";

const PASSAGE = {
  passage_id: 7, title: "2026 FIFA World Cup", section: "Final", text: "Spain won the final.",
  url: "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup", permalink: "https://en.wikipedia.org/w/index.php?oldid=1",
  revision_id: 1, score: 0.9, attribution: "Wikipedia contributors, CC BY-SA 4.0", license: "CC BY-SA 4.0",
};
const PAGE = {
  query: "Ada Lovelace", found: true, page_id: 9, title: "Ada Lovelace", description: "English mathematician",
  text: "Augusta Ada King was an English mathematician.", url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=2", revision_id: 2, license: "CC BY-SA 4.0",
  attribution: "Wikipedia contributors, CC BY-SA 4.0", revised_at: "2026-11-01T00:00:00Z", wikidata_id: "Q7259",
};
const ANSWER = {
  answer: "Spain", detail: "Spain won the final [1].", answered: true,
  sources: [{ title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1, text: "Spain won the final." }],
  model: "x", searches_charged: 5, mode: "hybrid", request_id: "r1",
};
const CHECKS = {
  answered: 2,
  checks: [
    {
      name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no",
      answered: true, value: false, answer: "No", detail: "Died in 1852 [1].", no_answer_reason: null,
      sources: [{ ref: 1, title: "Ada Lovelace", url: PAGE.url, permalink: PAGE.permalink, revision_id: 2, text: PAGE.text }],
    },
    {
      name: "born", question: "Year Ada Lovelace was born?", type: "number",
      answered: true, value: 1815, answer: "1815", detail: "Born 10 December 1815 [1].", no_answer_reason: null,
      sources: [{ ref: 1, title: "Ada Lovelace", url: PAGE.url, permalink: PAGE.permalink, revision_id: 2, text: PAGE.text }],
    },
  ],
  model: "x", searches_charged: 10, mode: "hybrid", request_id: "r2",
};
const FACTS = {
  query: "Ada Lovelace", found: true, page_id: 9, title: "Ada Lovelace", description: "English mathematician",
  status: "ok", url: PAGE.url, permalink: PAGE.permalink, revision_id: 2, revised_at: "2026-11-01T00:00:00Z",
  license: "CC BY-SA 4.0", request_id: "r3",
  infobox: {
    type: "biography", name: "Ada Lovelace",
    facts: [
      { label: "Born", value: "10 December 1815", date: "1815-12-10", links: [{ text: "London", title: "London" }] },
    ],
  },
};

let calls = [];
let nextError = null;
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ path: req.url, auth: req.headers.authorization, body });
      if (nextError) {
        const err = nextError;
        nextError = null;
        res.writeHead(err.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { code: err.code, message: err.message, request_id: "req-err" } }));
        return;
      }
      const out = req.url === "/v1/search" ? { results: [PASSAGE] }
        : req.url === "/v1/pages" ? { pages: [PAGE] }
        : req.url === "/v1/answer" ? (body && body.checks ? CHECKS : ANSWER)
        : req.url.startsWith("/v1/pages/") && req.url.includes("/facts") ? FACTS
        : { error: "nope" };
      res.writeHead(out.error ? 404 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

async function withMcpClient(mcpConfig, fn) {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await mcpConfig.instance.connect(serverTransport);
  const client = new Client({ name: "wikivectors-test-client", version: "1.0.0" });
  await client.connect(clientTransport);
  try {
    return await fn(client);
  } finally {
    await client.close();
    await mcpConfig.instance.close();
  }
}

test("wikivectorsMcpServer registers five read-only tools with clean JSON Schemas and executes each over MCP", { skip }, async () => {
  const { wikivectorsMcpServer } = await import("../src/claude-agent-sdk.js");

  const warnings = [];
  const onWarning = (w) => warnings.push(`${w.code || w.name}: ${w.message}`);
  process.on("warning", onWarning);

  try {
    const mcp = wikivectorsMcpServer({
      apiKey: "wv_live_test",
      baseUrl: base,
      limit: 3,
      instructions: "Cite Wikipedia permalinks.",
    });
    assert.equal(mcp.type, "sdk");
    assert.equal(mcp.name, "wikivectors");
    assert.ok(mcp.instance, "McpServer instance must be present");

    await withMcpClient(mcp, async (client) => {
      const listed = await client.listTools();
      assert.deepEqual(
        listed.tools.map((t) => t.name),
        [
          "search_wikipedia",
          "get_wikipedia_pages",
          "answer_wikipedia_question",
          "check_wikipedia_claims",
          "get_wikipedia_page_facts",
        ],
      );

      for (const t of listed.tools) {
        assert.equal(t.inputSchema.type, "object", `${t.name}: schema must be object`);
        assert.ok(Object.keys(t.inputSchema.properties || {}).length > 0, `${t.name}: schema must have properties`);
        assert.equal(t.annotations?.readOnlyHint, true, `${t.name}: readOnlyHint`);
        assert.equal(t.annotations?.destructiveHint, false, `${t.name}: destructiveHint`);
        assert.equal(t.annotations?.idempotentHint, true, `${t.name}: idempotentHint`);
        assert.equal(t.annotations?.openWorldHint, true, `${t.name}: openWorldHint`);
      }

      // 1. search_wikipedia (default limit = 3)
      const searchRes = await client.callTool({
        name: "search_wikipedia",
        arguments: { query: "2026 World Cup" },
      });
      assert.ok(!searchRes.isError);
      const searchData = JSON.parse(searchRes.content[0].text);
      assert.equal(searchData.results[0].title, "2026 FIFA World Cup");
      assert.equal(searchData.results[0].permalink, PASSAGE.permalink);
      assert.match(searchData.license, /CC BY-SA 4\.0/);
      assert.deepEqual(calls.at(-1).body, { query: "2026 World Cup", limit: 3 });
      assert.equal(calls.at(-1).auth, "Bearer wv_live_test");

      // search_wikipedia with explicit limit
      await client.callTool({
        name: "search_wikipedia",
        arguments: { query: "Ada", limit: 7 },
      });
      assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 7 });

      // 2. get_wikipedia_pages
      const pagesRes = await client.callTool({
        name: "get_wikipedia_pages",
        arguments: { titles: ["Ada Lovelace"] },
      });
      assert.ok(!pagesRes.isError);
      const pagesData = JSON.parse(pagesRes.content[0].text);
      assert.equal(pagesData.pages[0].title, "Ada Lovelace");
      assert.equal(pagesData.pages[0].found, true);
      assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });

      // 3. answer_wikipedia_question
      const answerRes = await client.callTool({
        name: "answer_wikipedia_question",
        arguments: { question: "Who won?" },
      });
      assert.ok(!answerRes.isError);
      const answerData = JSON.parse(answerRes.content[0].text);
      assert.equal(answerData.answered, true);
      assert.equal(answerData.answer, "Spain");
      assert.equal(answerData.sources[0].permalink, PASSAGE.permalink);
      assert.deepEqual(calls.at(-1).body, { query: "Who won?" });

      // 4. check_wikipedia_claims
      const checksRes = await client.callTool({
        name: "check_wikipedia_claims",
        arguments: {
          checks: [
            { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
            { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
          ],
          type: "yes_no",
        },
      });
      assert.ok(!checksRes.isError);
      const checksData = JSON.parse(checksRes.content[0].text);
      assert.equal(checksData.answered, 2);
      assert.equal(checksData.checks[0].value, false);
      assert.equal(checksData.checks[1].value, 1815);
      assert.equal(calls.at(-1).path, "/v1/answer");
      assert.equal(calls.at(-1).body.checks.length, 2);

      // 5. get_wikipedia_page_facts (with as_of)
      const factsRes = await client.callTool({
        name: "get_wikipedia_page_facts",
        arguments: { title: "Ada Lovelace", as_of: "2020-06-01" },
      });
      assert.ok(!factsRes.isError);
      const factsData = JSON.parse(factsRes.content[0].text);
      assert.equal(factsData.title, "Ada Lovelace");
      assert.equal(factsData.infobox.facts[0].label, "Born");
      assert.equal(factsData.infobox.facts[0].date, "1815-12-10");
      assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
    });

    assert.deepEqual(warnings, [], `Expected zero schema conversion warnings, got: ${warnings.join("; ")}`);
  } finally {
    process.off("warning", onWarning);
  }
});

test("wikivectorsTools, single-tool builders, and createSdkMcpServer composition work cleanly", { skip }, async () => {
  const { createSdkMcpServer } = claudeMod;
  const {
    wikivectorsTools,
    searchWikipediaTool,
    getWikipediaPagesTool,
    answerWikipediaQuestionTool,
    checkWikipediaClaimsTool,
    getWikipediaPageFactsTool,
  } = await import("../src/claude-agent-sdk.js");

  const subset = wikivectorsTools({
    apiKey: "wv_live_test",
    baseUrl: base,
    only: ["search_wikipedia", "get_wikipedia_page_facts"],
  });
  assert.deepEqual(subset.map((t) => t.name), ["search_wikipedia", "get_wikipedia_page_facts"]);

  // Can be passed straight into Anthropic's own createSdkMcpServer()
  const custom = createSdkMcpServer({
    name: "custom-wiki",
    version: "1.0.0",
    tools: subset,
  });
  await withMcpClient(custom, async (client) => {
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((t) => t.name), ["search_wikipedia", "get_wikipedia_page_facts"]);
  });

  // Single-tool builders
  const singles = [
    searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base, limit: 2 }),
    getWikipediaPagesTool({ apiKey: "wv_live_test", baseUrl: base }),
    answerWikipediaQuestionTool({ apiKey: "wv_live_test", baseUrl: base }),
    checkWikipediaClaimsTool({ apiKey: "wv_live_test", baseUrl: base }),
    getWikipediaPageFactsTool({ apiKey: "wv_live_test", baseUrl: base }),
  ];
  assert.deepEqual(
    singles.map((t) => t.name),
    [
      "search_wikipedia",
      "get_wikipedia_pages",
      "answer_wikipedia_question",
      "check_wikipedia_claims",
      "get_wikipedia_page_facts",
    ],
  );
  // Direct handler invocation clamps limit
  const res = await singles[0].handler({ query: "Ada", limit: 99 }, {});
  assert.ok(!res.isError);
  assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 10 });
});

test("WikiVectorsError returns an MCP isError CallToolResult with structured JSON", { skip }, async () => {
  const { wikivectorsMcpServer } = await import("../src/claude-agent-sdk.js");

  const mcp = wikivectorsMcpServer({ apiKey: "wv_live_test", baseUrl: base, only: ["search_wikipedia"] });
  nextError = { status: 401, code: "invalid_api_key", message: "Key is not valid." };

  await withMcpClient(mcp, async (client) => {
    const res = await client.callTool({
      name: "search_wikipedia",
      arguments: { query: "Ada Lovelace" },
    });
    assert.equal(res.isError, true);
    const body = JSON.parse(res.content[0].text);
    assert.equal(body.code, "invalid_api_key");
    assert.equal(body.retryable, false);
    assert.match(body.error, /invalid_api_key/);
  });
});

test("wikivectorsAllowedTools formats mcp__<server>__<tool> names and respects only/serverName", { skip }, async () => {
  const { wikivectorsAllowedTools } = await import("../src/claude-agent-sdk.js");

  assert.deepEqual(wikivectorsAllowedTools(), [
    "mcp__wikivectors__search_wikipedia",
    "mcp__wikivectors__get_wikipedia_pages",
    "mcp__wikivectors__answer_wikipedia_question",
    "mcp__wikivectors__check_wikipedia_claims",
    "mcp__wikivectors__get_wikipedia_page_facts",
  ]);
  assert.deepEqual(
    wikivectorsAllowedTools({ serverName: "wiki", only: ["search_wikipedia", "answer_wikipedia_question"] }),
    ["mcp__wiki__search_wikipedia", "mcp__wiki__answer_wikipedia_question"],
  );
  assert.deepEqual(
    wikivectorsAllowedTools("wiki"),
    [
      "mcp__wiki__search_wikipedia",
      "mcp__wiki__get_wikipedia_pages",
      "mcp__wiki__answer_wikipedia_question",
      "mcp__wiki__check_wikipedia_claims",
      "mcp__wiki__get_wikipedia_page_facts",
    ],
  );
});

test("options validation, shared client, and alwaysLoad metadata work as expected", { skip }, async () => {
  const { WikiVectors } = await import("../src/index.js");
  const { wikivectorsTools, wikivectorsMcpServer, wikivectorsAllowedTools } = await import("../src/claude-agent-sdk.js");

  // Unknown tool name
  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, only: ["nope"] }),
    /unknown tool "nope"/,
  );
  assert.throws(
    () => wikivectorsAllowedTools({ only: ["nope"] }),
    /unknown tool "nope"/,
  );
  // Blank server name
  assert.throws(
    () => wikivectorsMcpServer({ apiKey: "wv_live_test", baseUrl: base, name: "   " }),
    /non-empty string/,
  );
  assert.throws(
    () => wikivectorsAllowedTools({ serverName: "" }),
    /non-empty string/,
  );
  // Unknown option caught by _checkOpts
  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", api_key: "bad" }),
    /apiKey/,
  );
  assert.throws(
    () => wikivectorsMcpServer({ apiKey: "wv_live_test", bogus: 1 }),
    /bogus/,
  );

  // Shared client instance and alwaysLoad option
  const shared = new WikiVectors({ apiKey: "wv_live_shared", baseUrl: base });
  const mcp = wikivectorsMcpServer({
    client: shared,
    name: "wiki-custom",
    only: ["search_wikipedia"],
    alwaysLoad: true,
  });
  assert.equal(mcp.name, "wiki-custom");
  await withMcpClient(mcp, async (client) => {
    await client.callTool({ name: "search_wikipedia", arguments: { query: "Shared client" } });
    assert.equal(calls.at(-1).auth, "Bearer wv_live_shared");
  });
});
