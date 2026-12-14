// LlamaIndex.TS (@llamaindex/core) retriever and tools, against a fake API on localhost.
// Skips cleanly when @llamaindex/core is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let retrieverMod = null;
let schemaMod = null;
let toolsMod = null;
try {
  retrieverMod = await import("@llamaindex/core/retriever");
  schemaMod = await import("@llamaindex/core/schema");
  toolsMod = await import("@llamaindex/core/tools");
} catch { /* not installed */ }
const skip = retrieverMod && schemaMod && toolsMod ? false : "@llamaindex/core not installed";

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

test("WikiVectorsRetriever extends BaseRetriever and returns scored TextNodes", { skip }, async () => {
  const { WikiVectorsRetriever } = await import("../src/llamaindex.js");
  const retriever = new WikiVectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, k: 3 });

  assert.ok(retriever instanceof retrieverMod.BaseRetriever);

  const nodes = await retriever.retrieve("who won the 2026 FIFA World Cup");
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 FIFA World Cup", limit: 3 });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_test");
  assert.equal(nodes.length, 1);
  assert.ok(nodes[0].node instanceof schemaMod.TextNode);
  assert.equal(nodes[0].node.id_, "7");
  assert.equal(nodes[0].node.text, PASSAGE.text);
  assert.equal(nodes[0].score, 0.9);
  assert.equal(nodes[0].node.metadata.title, "2026 FIFA World Cup");
  assert.equal(nodes[0].node.metadata.section, "Final");
  assert.equal(nodes[0].node.metadata.permalink, PASSAGE.permalink);
  assert.equal(nodes[0].node.metadata.revision_id, 1);
  assert.equal(nodes[0].node.metadata.attribution, PASSAGE.attribution);

  // QueryBundle object and multimodal MessageContent arrays work too.
  await retriever.retrieve({ query: [{ type: "text", text: "Ada Lovelace" }] });
  assert.deepEqual(calls.at(-1).body, { query: "Ada Lovelace", limit: 3 });
});

test("WikiVectorsRetriever rejects wrong option names with clear hints", { skip }, async () => {
  const { WikiVectorsRetriever } = await import("../src/llamaindex.js");

  assert.throws(
    () => new WikiVectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, similarityTopK: 4 }),
    (e) => e instanceof TypeError && e.message.includes("similarityTopK") && e.message.includes("k: 4"),
  );
  assert.throws(
    () => new WikiVectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, limit: 6 }),
    (e) => e instanceof TypeError && e.message.includes("limit") && e.message.includes("k: 6"),
  );
  assert.throws(
    () => new WikiVectorsRetriever({ api_key: "wv_live_test", baseUrl: base }),
    (e) => e instanceof TypeError && e.message.includes("apiKey"),
  );
});

test("wikivectorsTools returns five FunctionTools and executes each", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/llamaindex.js");
  const tools = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 3 });

  assert.deepEqual(
    tools.map((t) => t.metadata.name),
    [
      "search_wikipedia",
      "get_wikipedia_pages",
      "answer_wikipedia_question",
      "check_wikipedia_claims",
      "get_wikipedia_page_facts",
    ],
  );

  for (const t of tools) {
    assert.ok(t instanceof toolsMod.FunctionTool);
    assert.ok(t.metadata.description);
    const params = t.metadata.parameters;
    assert.equal(params.type, "object");
    assert.equal(params.additionalProperties, false);
    for (const [k, prop] of Object.entries(params.properties)) {
      assert.ok(prop.description, `${t.metadata.name}.${k} missing description`);
    }
  }

  const byName = Object.fromEntries(tools.map((t) => [t.metadata.name, t]));

  const s = await byName.search_wikipedia.call({ query: "who won" });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 3 });
  assert.equal(s.results[0].title, "2026 FIFA World Cup");
  assert.equal(s.results[0].permalink, PASSAGE.permalink);
  assert.match(s.license, /CC BY-SA 4\.0/);

  await byName.search_wikipedia.call({ query: "who won", limit: 2 });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 2 });

  const p = await byName.get_wikipedia_pages.call({ titles: ["Ada Lovelace"] });
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });
  assert.equal(p.pages[0].found, true);

  const a = await byName.answer_wikipedia_question.call({ question: "Who won?" });
  assert.deepEqual(calls.at(-1).body, { query: "Who won?" });
  assert.equal(a.answer, "Spain");
  assert.equal(a.sources[0].revision_id, 1);

  const ch = await byName.check_wikipedia_claims.call({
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

  const f = await byName.get_wikipedia_page_facts.call({ title: "Ada Lovelace", as_of: "2020-06-01" });
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
  assert.equal(f.infobox.type, "biography");
});

test("LlamaIndex tools validate invalid arguments cleanly", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/llamaindex.js");
  const byName = Object.fromEntries(
    wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base }).map((t) => [t.metadata.name, t]),
  );

  await assert.rejects(() => byName.search_wikipedia.call({ query: "   " }), TypeError);
  await assert.rejects(() => byName.get_wikipedia_pages.call({ titles: [] }), TypeError);
  await assert.rejects(() => byName.answer_wikipedia_question.call({ question: "" }), TypeError);
  await assert.rejects(() => byName.check_wikipedia_claims.call({ checks: [] }), TypeError);
  await assert.rejects(
    () => byName.check_wikipedia_claims.call({ checks: [{ question: "Is sky blue?", type: "bogus" }] }),
    TypeError,
  );
  await assert.rejects(() => byName.get_wikipedia_page_facts.call({ title: "" }), TypeError);
});

test("only filter, unknown tool error, option hints, and single-tool builders", { skip }, async () => {
  const { searchWikipediaTool, wikivectorsTools } = await import("../src/llamaindex.js");

  const subset = wikivectorsTools({
    apiKey: "wv_live_test",
    baseUrl: base,
    only: ["answer_wikipedia_question", "search_wikipedia"],
  });
  assert.deepEqual(subset.map((t) => t.metadata.name), ["answer_wikipedia_question", "search_wikipedia"]);

  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, only: ["nope"] }),
    /search_wikipedia/,
  );

  assert.throws(
    () => wikivectorsTools({ api_key: "wv_live_test", baseUrl: base }),
    (e) => e instanceof TypeError && e.message.includes("apiKey"),
  );

  const single = searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base, limit: 2 });
  assert.equal(single.metadata.name, "search_wikipedia");
  const out = await single.call({ query: "Ada Lovelace", limit: null });
  assert.deepEqual(calls.at(-1).body, { query: "Ada Lovelace", limit: 2 });
  assert.equal(out.results[0].title, "2026 FIFA World Cup");
});
