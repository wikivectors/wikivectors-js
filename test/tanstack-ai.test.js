// TanStack AI (@tanstack/ai) server tools and isomorphic tool definitions,
// tested against a fake API on localhost and driven end-to-end through chat() + fakeText().
// Skips cleanly when @tanstack/ai is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let tanstackMod = null;
let testingMod = null;
try {
  tanstackMod = await import("@tanstack/ai");
  testingMod = await import("@tanstack/ai/testing");
} catch { /* not installed */ }
const skip = tanstackMod ? false : "@tanstack/ai not installed";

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
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ path: req.url, auth: req.headers.authorization, body });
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

test("wikivectorsTools returns five replay-safe TanStack AI ServerTools and runs every tool inside chat()", { skip }, async () => {
  const { chat } = tanstackMod;
  const { fakeText } = testingMod;
  const { wikivectorsTools } = await import("../src/tanstack-ai.js");

  const tools = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 3 });
  assert.deepEqual(
    tools.map((t) => t.name),
    [
      "search_wikipedia",
      "get_wikipedia_pages",
      "answer_wikipedia_question",
      "check_wikipedia_claims",
      "get_wikipedia_page_facts",
    ],
  );
  for (const t of tools) {
    assert.equal(t.__toolSide, "server", `${t.name} must be a ServerTool`);
    assert.equal(t.replay, "safe", `${t.name} must be replay-safe`);
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.inputSchema.additionalProperties, false);
    assert.equal(typeof t.execute, "function");
  }

  // Drive all five tools through TanStack AI's real chat() loop + JSON Schema validator
  const seenToolMessages = [];
  const fake = fakeText();
  fake.setResponses([
    {
      toolCalls: [
        { name: "search_wikipedia", input: { query: "2026 World Cup" } },
        { name: "get_wikipedia_pages", input: { titles: ["Ada Lovelace"] } },
        { name: "answer_wikipedia_question", input: { question: "Who won?" } },
        {
          name: "check_wikipedia_claims",
          input: {
            checks: [
              { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
              { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
            ],
            type: "yes_no",
          },
        },
        { name: "get_wikipedia_page_facts", input: { title: "Ada Lovelace", as_of: "2020-06-01" } },
      ],
    },
    ({ request }) => {
      for (const m of request.messages) {
        if (m.role === "tool") seenToolMessages.push(JSON.parse(m.content));
      }
      return { text: "Spain won the 2026 FIFA World Cup; Ada Lovelace was born in 1815." };
    },
  ]);

  const result = await chat({
    adapter: fake,
    threadId: "wv-test-1",
    tools,
    messages: [{ role: "user", content: "Check Spain and Ada Lovelace." }],
    stream: false,
  });

  assert.match(result.text, /Spain won/);
  assert.equal(seenToolMessages.length, 5);

  // 1. search_wikipedia
  assert.equal(seenToolMessages[0].results[0].title, "2026 FIFA World Cup");
  assert.equal(seenToolMessages[0].results[0].permalink, PASSAGE.permalink);
  assert.match(seenToolMessages[0].license, /CC BY-SA 4\.0/);

  // 2. get_wikipedia_pages
  assert.equal(seenToolMessages[1].pages[0].title, "Ada Lovelace");
  assert.equal(seenToolMessages[1].pages[0].found, true);

  // 3. answer_wikipedia_question
  assert.equal(seenToolMessages[2].answered, true);
  assert.equal(seenToolMessages[2].answer, "Spain");

  // 4. check_wikipedia_claims
  assert.equal(seenToolMessages[3].answered, 2);
  assert.equal(seenToolMessages[3].checks[0].value, false);
  assert.equal(seenToolMessages[3].checks[1].value, 1815);

  // 5. get_wikipedia_page_facts
  assert.equal(seenToolMessages[4].title, "Ada Lovelace");
  assert.equal(seenToolMessages[4].infobox.facts[0].date, "1815-12-10");

  // Verify HTTP calls sent auth header, default limit=3, and as_of query param
  const searchCall = calls.find((c) => c.path === "/v1/search");
  assert.deepEqual(searchCall.body, { query: "2026 World Cup", limit: 3 });
  assert.equal(searchCall.auth, "Bearer wv_live_test");
  const factsCall = calls.find((c) => c.path.includes("/facts"));
  assert.equal(factsCall.path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
});

test("TanStack AI chat() rejects invalid tool inputs via JSON Schema validation", { skip }, async () => {
  const { chat } = tanstackMod;
  const { fakeText } = testingMod;
  const { searchWikipediaTool } = await import("../src/tanstack-ai.js");

  const tool = searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base, limit: 2 });
  const toolResults = [];
  const fake = fakeText();
  fake.setResponses([
    { toolCalls: [{ name: "search_wikipedia", input: { query: "Ada", limit: 99 } }] },
    ({ request }) => {
      for (const m of request.messages) {
        if (m.role === "tool") toolResults.push(m.content);
      }
      return { text: "Adjusted limit." };
    },
  ]);

  await chat({
    adapter: fake,
    threadId: "wv-test-validation",
    tools: [tool],
    messages: [{ role: "user", content: "Search Ada" }],
    stream: false,
  });

  assert.equal(toolResults.length, 1);
  assert.match(toolResults[0], /limit|maximum|10|invalid/i);
});

test("wikivectorsToolDefinitions, single-tool builders, only filter, shared client, and option validation", { skip }, async () => {
  const { WikiVectors } = await import("../src/index.js");
  const {
    wikivectorsTools,
    wikivectorsToolDefinitions,
    searchWikipediaTool,
    getWikipediaPagesTool,
    answerWikipediaQuestionTool,
    checkWikipediaClaimsTool,
    getWikipediaPageFactsTool,
  } = await import("../src/tanstack-ai.js");

  // Isomorphic definitions (no API key needed)
  const defs = wikivectorsToolDefinitions({ limit: 4, only: ["search_wikipedia", "get_wikipedia_page_facts"] });
  assert.deepEqual(defs.map((d) => d.name), ["search_wikipedia", "get_wikipedia_page_facts"]);
  assert.equal(defs[0].__toolSide, "definition");
  assert.equal(defs[0].replay, "safe");
  assert.equal(typeof defs[0].server, "function");
  assert.equal(typeof defs[0].client, "function");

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
  // Direct execute clamps limit
  const out = await singles[0].execute({ query: "Ada", limit: 99 });
  assert.equal(out.results[0].title, "2026 FIFA World Cup");
  assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 10 });

  // Shared client + only subset
  const shared = new WikiVectors({ apiKey: "wv_live_shared", baseUrl: base });
  const subset = wikivectorsTools({ client: shared, only: ["answer_wikipedia_question"] });
  assert.deepEqual(subset.map((t) => t.name), ["answer_wikipedia_question"]);
  await subset[0].execute({ question: "Who won?" });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_shared");

  // Errors for unknown tool or wrong option names
  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", only: ["nope"] }),
    /unknown tool "nope"/,
  );
  assert.throws(
    () => wikivectorsToolDefinitions({ only: ["nope"] }),
    /unknown tool "nope"/,
  );
  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", api_key: "bad" }),
    /apiKey/,
  );
});
