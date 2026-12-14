// VoltAgent (@voltagent/core) retriever, toolkit, and agent tools, against a fake API on localhost.
// Skips cleanly when @voltagent/core is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let voltMod = null;
try {
  voltMod = await import("@voltagent/core");
} catch { /* not installed */ }
const skip = voltMod ? false : "@voltagent/core not installed";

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
let emptySearch = false;
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ path: req.url, auth: req.headers.authorization, body });
      let out;
      if (req.url === "/v1/search") {
        out = { results: emptySearch ? [] : [PASSAGE] };
        emptySearch = false;
      } else if (req.url === "/v1/pages") {
        out = { pages: [PAGE] };
      } else if (req.url === "/v1/answer") {
        out = body && body.checks ? CHECKS : ANSWER;
      } else if (req.url.startsWith("/v1/pages/") && req.url.includes("/facts")) {
        out = FACTS;
      } else {
        out = { error: "nope" };
      }
      res.writeHead(out.error ? 404 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("WikiVectorsRetriever extends BaseRetriever, handles strings and BaseMessage[], records references, and exposes .tool", { skip }, async () => {
  const { WikiVectorsRetriever, wikivectorsRetriever } = await import("../src/voltagent.js");

  const ret = new WikiVectorsRetriever({
    apiKey: "wv_live_test",
    baseUrl: base,
    limit: 3,
    maxAgeDays: 30,
    minMatch: 0.6,
  });
  assert.ok(ret instanceof voltMod.BaseRetriever);
  assert.equal(ret.tool.name, "search_wikipedia");
  assert.ok(ret.tool.description.includes("Wikipedia"));
  assert.deepEqual(ret.getObservabilityAttributes(), {
    "wikivectors.source": "wikipedia",
    "wikivectors.limit": 3,
    "wikivectors.max_age_days": 30,
    "wikivectors.min_match": 0.6,
  });

  // String input + context reference tracking
  const ctx = new Map();
  const out = await ret.retrieve("who won the 2026 FIFA World Cup", { context: ctx });
  assert.deepEqual(calls.at(-1).body, {
    query: "who won the 2026 FIFA World Cup",
    limit: 3,
    max_age_days: 30,
    min_match: 0.6,
  });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_test");
  assert.match(out, /2026 FIFA World Cup/);
  assert.match(out, /Final/);
  assert.match(out, /oldid=1/);
  assert.match(out, /Spain won the final\./);
  assert.match(out, /CC BY-SA 4\.0/);

  const refs = ctx.get("wikivectors.references");
  assert.equal(refs.length, 1);
  assert.equal(refs[0].title, "2026 FIFA World Cup");
  assert.equal(refs[0].permalink, PASSAGE.permalink);
  assert.equal(refs[0].revision_id, 1);

  // BaseMessage[] input extracts the latest user message (including multipart text)
  const msgOut = await ret.retrieve([
    { role: "system", content: "You are helpful." },
    { role: "user", content: "Earlier question" },
    { role: "assistant", content: "Earlier answer" },
    { role: "user", content: [{ type: "text", text: "2026 FIFA" }, { type: "text", text: "World Cup winner" }] },
  ], {});
  assert.equal(calls.at(-1).body.query, "2026 FIFA World Cup winner");
  assert.match(msgOut, /Spain won the final\./);

  // Empty query skips API call
  const beforeCount = calls.length;
  assert.equal(await ret.retrieve("   ", {}), "");
  assert.equal(calls.length, beforeCount);

  // Empty results returns ""
  emptySearch = true;
  const emptyCtx = new Map();
  assert.equal(await ret.retrieve("nonexistent xyz", { context: emptyCtx }), "");
  assert.deepEqual(emptyCtx.get("wikivectors.references"), []);

  // Built-in .tool works directly
  const toolOut = await ret.tool.execute({ query: "World Cup final" });
  assert.equal(calls.at(-1).body.query, "World Cup final");
  assert.match(toolOut, /Spain won the final\./);

  // Convenience factory + custom toolName
  const custom = wikivectorsRetriever({
    apiKey: "wv_live_test",
    baseUrl: base,
    limit: 2,
    toolName: "lookup_wiki_docs",
  });
  assert.ok(custom instanceof WikiVectorsRetriever);
  assert.equal(custom.tool.name, "lookup_wiki_docs");
});

test("wikivectorsTools and wikivectorsToolkit build five read-only VoltAgent tools and execute each", { skip }, async () => {
  const { wikivectorsTools, wikivectorsToolkit } = await import("../src/voltagent.js");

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
    assert.equal(t.type, "user-defined");
    assert.ok(t.description);
    assert.ok(t.parameters && typeof t.parameters.safeParse === "function");
    assert.equal(t.mcp?.annotations?.readOnlyHint, true);
    assert.equal(t.mcp?.annotations?.destructiveHint, false);
    assert.equal(t.mcp?.annotations?.idempotentHint, true);
    assert.equal(t.mcp?.annotations?.openWorldHint, true);
  }

  // Register via VoltAgent ToolManager (exact path Agent uses internally)
  const toolkit = wikivectorsToolkit({ apiKey: "wv_live_test", baseUrl: base, limit: 3 });
  assert.equal(toolkit.name, "wikivectors");
  assert.equal(toolkit.addInstructions, true);
  assert.match(toolkit.instructions, /Wikipedia/i);
  assert.equal(toolkit.tools.length, 5);

  const mgr = new voltMod.ToolManager([toolkit]);
  assert.deepEqual(
    mgr.getToolsForApi().map((t) => t.name),
    [
      "search_wikipedia",
      "get_wikipedia_pages",
      "answer_wikipedia_question",
      "check_wikipedia_claims",
      "get_wikipedia_page_facts",
    ],
  );

  const byName = Object.fromEntries(tools.map((t) => [t.name, t]));

  const s = await byName.search_wikipedia.execute({ query: "who won" });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 3 });
  assert.equal(s.results[0].title, "2026 FIFA World Cup");
  assert.equal(s.results[0].permalink, PASSAGE.permalink);
  assert.match(s.license, /CC BY-SA 4\.0/);

  await byName.search_wikipedia.execute({ query: "who won", limit: 2 });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 2 });

  const p = await byName.get_wikipedia_pages.execute({ titles: ["Ada Lovelace"] });
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });
  assert.equal(p.pages[0].found, true);

  const a = await byName.answer_wikipedia_question.execute({ question: "Who won?" });
  assert.deepEqual(calls.at(-1).body, { query: "Who won?" });
  assert.equal(a.answer, "Spain");
  assert.equal(a.sources[0].revision_id, 1);

  const ch = await byName.check_wikipedia_claims.execute({
    checks: [
      { name: "alive", question: "Is Ada Lovelace alive?" },
      { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
    ],
    type: "yes_no",
  });
  assert.deepEqual(calls.at(-1).body.checks, [
    { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
    { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
  ]);
  assert.equal(ch.checks[0].value, false);
  assert.equal(ch.checks[1].value, 1815);

  const f = await byName.get_wikipedia_page_facts.execute({ title: "Ada Lovelace", as_of: "2020-06-01" });
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
  assert.equal(f.infobox.type, "biography");

  // Zod parameter validation rejects invalid arguments cleanly
  assert.equal(byName.search_wikipedia.parameters.safeParse({ query: "" }).success, false);
  assert.equal(byName.search_wikipedia.parameters.safeParse({ query: "Ada", limit: 99 }).success, false);
  assert.equal(byName.get_wikipedia_pages.parameters.safeParse({ titles: [] }).success, false);
  assert.equal(byName.answer_wikipedia_question.parameters.safeParse({ question: "" }).success, false);
  assert.equal(byName.check_wikipedia_claims.parameters.safeParse({ checks: [] }).success, false);
  assert.equal(
    byName.check_wikipedia_claims.parameters.safeParse({ checks: [{ question: "Q", type: "bogus" }] }).success,
    false,
  );
  assert.equal(byName.get_wikipedia_page_facts.parameters.safeParse({ title: "" }).success, false);
});

test("only filter, unknown tool error, option hints, and single-tool builders", { skip }, async () => {
  const {
    WikiVectorsRetriever,
    searchWikipediaTool,
    getWikipediaPagesTool,
    answerWikipediaQuestionTool,
    checkWikipediaClaimsTool,
    getWikipediaPageFactsTool,
    wikivectorsTools,
    wikivectorsToolkit,
  } = await import("../src/voltagent.js");

  const subset = wikivectorsTools({
    apiKey: "wv_live_test",
    baseUrl: base,
    only: ["answer_wikipedia_question", "search_wikipedia"],
  });
  assert.deepEqual(subset.map((t) => t.name), ["answer_wikipedia_question", "search_wikipedia"]);

  const customTk = wikivectorsToolkit({
    apiKey: "wv_live_test",
    baseUrl: base,
    name: "wiki_factcheck",
    only: ["check_wikipedia_claims"],
    addInstructions: false,
  });
  assert.equal(customTk.name, "wiki_factcheck");
  assert.equal(customTk.addInstructions, false);
  assert.deepEqual(customTk.tools.map((t) => t.name), ["check_wikipedia_claims"]);

  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, only: ["nope"] }),
    /search_wikipedia/,
  );

  assert.throws(
    () => wikivectorsToolkit({ apiKey: "wv_live_test", baseUrl: base, name: "   " }),
    /name/,
  );

  assert.throws(
    () => wikivectorsTools({ api_key: "wv_live_test", baseUrl: base }),
    (e) => e instanceof TypeError && e.message.includes("apiKey"),
  );

  assert.throws(
    () => new WikiVectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, top_k: 3 }),
    (e) => e instanceof TypeError && e.message.includes("limit: 3"),
  );

  const single = searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base, limit: 2 });
  assert.equal(single.name, "search_wikipedia");
  await single.execute({ query: "Ada" });
  assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 2 });

  assert.equal(getWikipediaPagesTool({ apiKey: "wv_live_test", baseUrl: base }).name, "get_wikipedia_pages");
  assert.equal(answerWikipediaQuestionTool({ apiKey: "wv_live_test", baseUrl: base }).name, "answer_wikipedia_question");
  assert.equal(checkWikipediaClaimsTool({ apiKey: "wv_live_test", baseUrl: base }).name, "check_wikipedia_claims");
  assert.equal(getWikipediaPageFactsTool({ apiKey: "wv_live_test", baseUrl: base }).name, "get_wikipedia_page_facts");
});
