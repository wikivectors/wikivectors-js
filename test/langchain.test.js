// LangChain.js retriever and agent tools, against a fake API on localhost. Skips when @langchain/core is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let core = null, lcTools = null, lcFn = null;
try {
  core = await import("@langchain/core/retrievers");
  lcTools = await import("@langchain/core/tools");
  lcFn = await import("@langchain/core/utils/function_calling");
} catch { /* not installed */ }
const skip = core && lcTools ? false : "@langchain/core not installed";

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
      name: "world_cup", question: "Did Spain win the 2026 FIFA World Cup?", type: "yes_no",
      answered: true, value: true, answer: "Yes", detail: "Spain won the final [1].", no_answer_reason: null,
      sources: [{ ref: 1, title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1, text: "Spain won the final." }],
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
      { section: "Career", label: "Known for", value: "Mathematics, computing" },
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

test("retriever turns search results into Documents with link and revision", { skip }, async () => {
  const { WikiVectorsRetriever } = await import("../src/langchain.js");
  const r = new WikiVectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, k: 3 });
  assert.ok(r instanceof core.BaseRetriever);
  const docs = await r.invoke("who won the 2026 world cup");
  assert.equal(calls.at(-1).path, "/v1/search");
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 world cup", limit: 3 });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_test");
  assert.equal(docs.length, 1);
  assert.equal(docs[0].pageContent, "Spain won the final.");
  assert.deepEqual(docs[0].metadata, {
    title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink,
    revision_id: 1, attribution: PASSAGE.attribution, score: 0.9, passage_id: 7,
  });
});

test("retriever defaults to k=5 and reads WIKIVECTORS_KEY", { skip }, async () => {
  const { WikiVectorsRetriever } = await import("../src/langchain.js");
  const old = process.env.WIKIVECTORS_KEY;
  process.env.WIKIVECTORS_KEY = "wv_live_env";
  try {
    await new WikiVectorsRetriever({ baseUrl: base }).invoke("x");
    assert.equal(calls.at(-1).body.limit, 5);
    assert.equal(calls.at(-1).auth, "Bearer wv_live_env");
  } finally {
    if (old === undefined) delete process.env.WIKIVECTORS_KEY; else process.env.WIKIVECTORS_KEY = old;
  }
});

// Other retrievers' names for the result count went to LangChain's base class
// and were dropped: new WikiVectorsRetriever({ topK: 10 }) gave 5. A key named
// api_key was dropped too. Found 2026-12-10. Each now names the right option.
test("count and key names say which option to use", { skip }, async () => {
  const { WikiVectorsRetriever } = await import("../src/langchain.js");
  for (const name of ["topK", "top_k", "topKResults", "similarityTopK", "limit", "maxResults", "n"]) {
    assert.throws(() => new WikiVectorsRetriever({ apiKey: "wv_live_x", baseUrl: base, [name]: 10 }),
      (e) => e instanceof TypeError && e.message.includes(`WikiVectorsRetriever has no option "${name}". Use k: 10`), name);
  }
  assert.throws(() => new WikiVectorsRetriever({ apiKey: "wv_live_x", baseUrl: base, searchKwargs: { k: 8 } }), /Use k: 8/);
  assert.throws(() => new WikiVectorsRetriever({ api_key: "wv_live_x", baseUrl: base }), /no option "api_key"\. Did you mean apiKey\?/);
  // LangChain's own fields still work.
  new WikiVectorsRetriever({ apiKey: "wv_live_x", baseUrl: base, tags: ["x"], metadata: { a: 1 }, verbose: false });
});

test("wikivectorsTools returns five LangChain tools with descriptions and JSON schemas", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const tools = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base });
  assert.deepEqual(
    tools.map((t) => t.name),
    ["search_wikipedia", "get_wikipedia_pages", "answer_wikipedia_question", "check_wikipedia_claims", "get_wikipedia_page_facts"],
  );
  for (const t of tools) {
    assert.ok(t instanceof lcTools.DynamicStructuredTool);
    assert.ok(t.description.length > 20);
    const oai = lcFn.convertToOpenAITool(t);
    assert.equal(oai.type, "function");
    assert.equal(oai.function.name, t.name);
    assert.equal(oai.function.parameters.type, "object");
    assert.ok(oai.function.parameters.required.length >= 1);
  }
});

test("search_wikipedia tool sends one search, allows per-call limit up to 10, and returns cited passages", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [searchTool] = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 4, only: ["search_wikipedia"] });
  const out = await searchTool.invoke({ query: "who won the 2026 world cup" });
  assert.deepEqual(calls.at(-1), { path: "/v1/search", auth: "Bearer wv_live_test", body: { query: "who won the 2026 world cup", limit: 4 } });
  assert.deepEqual(out, {
    results: [{ title: "2026 FIFA World Cup", section: "Final", text: "Spain won the final.", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1 }],
    license: "Wikipedia text, CC BY-SA 4.0: cite the url.",
  });
  await searchTool.invoke({ query: "x", limit: 8 });
  assert.equal(calls.at(-1).body.limit, 8);
  await assert.rejects(() => searchTool.invoke({ query: "x", limit: 50 }), /schema/i);
});

test("get_wikipedia_pages tool looks up titles and returns lead text with permalink", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [pagesTool] = wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["get_wikipedia_pages"] });
  const out = await pagesTool.invoke({ titles: ["Ada Lovelace"] });
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });
  assert.deepEqual(out, {
    pages: [{
      query: "Ada Lovelace", found: true, title: "Ada Lovelace", description: "English mathematician",
      text: PAGE.text, url: PAGE.url, permalink: PAGE.permalink, revision_id: 2, revised_at: PAGE.revised_at,
    }],
    license: "Wikipedia text, CC BY-SA 4.0: cite the url.",
  });
});

test("answer_wikipedia_question tool returns short answer, detail, and cited sources", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [answerTool] = wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["answer_wikipedia_question"] });
  const out = await answerTool.invoke({ question: "who won the 2026 world cup" });
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 world cup" });
  assert.deepEqual(out, {
    answered: true,
    answer: "Spain",
    detail: "Spain won the final [1].",
    sources: [{ title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1, text: "Spain won the final." }],
    license: "Wikipedia text, CC BY-SA 4.0: cite the url.",
  });
});

test("check_wikipedia_claims tool runs batch checks, applies default type, and enforces 10-check max", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [checksTool] = wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["check_wikipedia_claims"] });
  const out = await checksTool.invoke({
    checks: [
      { name: "world_cup", question: "Did Spain win the 2026 FIFA World Cup?", type: "yes_no" },
      { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
    ],
  });
  assert.equal(calls.at(-1).path, "/v1/answer");
  assert.equal(out.answered, 2);
  assert.equal(out.checks[0].value, true);
  assert.equal(out.checks[0].sources[0].permalink, PASSAGE.permalink);
  assert.equal(out.checks[1].value, 1815);
  assert.equal(out.license, "Wikipedia text, CC BY-SA 4.0: cite the url.");

  const ten = Array.from({ length: 10 }, (_, i) => ({ name: `c${i + 1}`, question: `Q${i + 1}?` }));
  await checksTool.invoke({ checks: ten, type: "yes_no" });
  assert.equal(calls.at(-1).body.checks.length, 10);
  assert.equal(calls.at(-1).body.checks[0].type, "yes_no");

  const twelve = Array.from({ length: 12 }, (_, i) => ({ name: `c${i + 1}`, question: `Q${i + 1}?` }));
  await assert.rejects(() => checksTool.invoke({ checks: twelve, type: "yes_no" }), /schema/i);
});

test("get_wikipedia_page_facts tool fetches infobox facts and supports as_of", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [factsTool] = wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["get_wikipedia_page_facts"] });
  const out = await factsTool.invoke({ title: "Ada Lovelace", as_of: "2020-06-01" });
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
  assert.deepEqual(out, {
    found: true,
    title: "Ada Lovelace",
    description: "English mathematician",
    status: "ok",
    url: PAGE.url,
    permalink: PAGE.permalink,
    revision_id: 2,
    revised_at: "2026-11-01T00:00:00Z",
    infobox: {
      type: "biography",
      name: "Ada Lovelace",
      facts: [
        { label: "Born", value: "10 December 1815", date: "1815-12-10" },
        { section: "Career", label: "Known for", value: "Mathematics, computing" },
      ],
    },
    license: "Wikipedia text, CC BY-SA 4.0: cite the url.",
  });
});

test("LangChain ToolCall invocation returns a ToolMessage with JSON content", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const [searchTool] = wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["search_wikipedia"] });
  const msg = await searchTool.invoke({
    name: "search_wikipedia",
    args: { query: "2026 world cup winner" },
    id: "call_123",
    type: "tool_call",
  });
  assert.equal(msg.tool_call_id, "call_123");
  assert.equal(msg.name, "search_wikipedia");
  const parsed = JSON.parse(msg.content);
  assert.equal(parsed.results[0].permalink, PASSAGE.permalink);
});

test("wikivectorsTools validates only, options, and supports passing a client", { skip }, async () => {
  const { wikivectorsTools } = await import("../src/langchain.js");
  const { WikiVectors } = await import("../src/index.js");

  const shared = new WikiVectors({ apiKey: "wv_live_shared", baseUrl: base });
  const [t] = wikivectorsTools({ client: shared, only: ["search_wikipedia"] });
  await t.invoke({ query: "shared client" });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_shared");

  assert.throws(
    () => wikivectorsTools({ apiKey: "k", baseUrl: base, only: ["bad_tool"] }),
    /wikivectorsTools: unknown tool bad_tool; use search_wikipedia, get_wikipedia_pages, answer_wikipedia_question, check_wikipedia_claims, get_wikipedia_page_facts/,
  );

  for (const name of ["topK", "top_k", "k", "maxResults"]) {
    assert.throws(
      () => wikivectorsTools({ apiKey: "wv_live_x", [name]: 10 }),
      (e) => e instanceof TypeError && e.message.includes(`wikivectorsTools() has no option "${name}". Did you mean limit?`),
      name,
    );
  }
  assert.throws(() => wikivectorsTools({ api_key: "wv_live_x" }), /no option "api_key"\. Did you mean apiKey\?/);
});
