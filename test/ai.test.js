// Vercel AI SDK tools, against a fake API on localhost. Skips when "ai" is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let ai = null, aitest = null;
try { ai = await import("ai"); aitest = await import("ai/test"); } catch { /* not installed */ }
const skip = ai ? false : "ai not installed";

const PASSAGE = {
  passage_id: 7, page_id: 3, title: "2026 FIFA World Cup", section: "Final", text: "Spain won the final.",
  url: "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup", permalink: "https://en.wikipedia.org/w/index.php?oldid=1",
  revision_id: 1, score: 0.9, attribution: "Wikipedia contributors, CC BY-SA 4.0", license: "CC BY-SA 4.0",
  exact_title_match: false, wikidata_id: "Q1", revised_at: "2026-11-30T10:00:00Z",
};
const PAGE = {
  query: "Ada Lovelace", found: true, page_id: 9, title: "Ada Lovelace", description: "English mathematician",
  text: "Augusta Ada King was an English mathematician.", url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=2", revision_id: 2, license: "CC BY-SA 4.0",
  attribution: "Wikipedia contributors, CC BY-SA 4.0", revised_at: "2026-11-01T00:00:00Z", wikidata_id: "Q7259",
};
const ANSWER = {
  answer: "Spain.", answered: true, sources: [{ title: "2026 FIFA World Cup", url: PASSAGE.url, revision_id: 1, text: "Spain won the final." }],
  model: "x", searches_charged: 2, mode: "hybrid", request_id: "r1",
};

let calls = [];
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ path: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
      const out = req.url === "/v1/search" ? { results: [PASSAGE] }
        : req.url === "/v1/pages" ? { pages: [PAGE] }
        : req.url === "/v1/answer" ? ANSWER
        : { error: "nope" };
      res.writeHead(out.error ? 404 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const opts = { toolCallId: "t1", messages: [] };

test("wikipediaTools gives three tools with a description and a JSON input schema", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const tools = wikipediaTools({ apiKey: "wv_live_test", baseUrl: base });
  assert.deepEqual(Object.keys(tools).sort(), ["answerQuestion", "getPages", "searchWikipedia"]);
  for (const t of Object.values(tools)) {
    assert.ok(t.description.length > 20);
    assert.equal(typeof t.execute, "function");
    const schema = await ai.asSchema(t.inputSchema).jsonSchema;
    assert.equal(schema.type, "object");
    assert.ok(schema.required.length >= 1);
  }
});

test("searchWikipedia sends one search and returns short passages with link and revision", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const { searchWikipedia } = wikipediaTools({ apiKey: "wv_live_test", baseUrl: base, limit: 4 });
  const out = await searchWikipedia.execute({ query: "who won the 2026 world cup" }, opts);
  assert.deepEqual(calls.at(-1), { path: "/v1/search", auth: "Bearer wv_live_test", body: { query: "who won the 2026 world cup", limit: 4 } });
  assert.deepEqual(out, {
    results: [{ title: "2026 FIFA World Cup", section: "Final", text: "Spain won the final.", url: PASSAGE.url, revision_id: 1 }],
    license: "Wikipedia text, CC BY-SA 4.0: cite the url.",
  });
});

test("searchWikipedia takes the model's limit but caps it at 10", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const { searchWikipedia } = wikipediaTools({ apiKey: "k", baseUrl: base });
  await searchWikipedia.execute({ query: "x", limit: 50 }, opts);
  assert.equal(calls.at(-1).body.limit, 10);
  await searchWikipedia.execute({ query: "x" }, opts);
  assert.equal(calls.at(-1).body.limit, 5);
});

test("getPages looks up titles and keeps the lead text", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const { getPages } = wikipediaTools({ apiKey: "k", baseUrl: base });
  const out = await getPages.execute({ titles: ["Ada Lovelace"] }, opts);
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });
  assert.deepEqual(out.pages, [{
    query: "Ada Lovelace", found: true, title: "Ada Lovelace", description: "English mathematician",
    text: PAGE.text, url: PAGE.url, revision_id: 2, revised_at: PAGE.revised_at,
  }]);
});

test("answerQuestion returns the answer and its sources", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const { answerQuestion } = wikipediaTools({ apiKey: "k", baseUrl: base });
  const out = await answerQuestion.execute({ question: "who won the 2026 world cup" }, opts);
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 world cup" });
  assert.deepEqual(out, {
    answered: true, answer: "Spain.",
    sources: [{ title: "2026 FIFA World Cup", url: PASSAGE.url, revision_id: 1, text: "Spain won the final." }],
  });
});

test("only picks tools you name", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  assert.deepEqual(Object.keys(wikipediaTools({ apiKey: "k", baseUrl: base, only: ["searchWikipedia"] })), ["searchWikipedia"]);
});

test("generateText runs the tool when the model calls it", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
  const model = new aitest.MockLanguageModelV4({
    doGenerate: [
      { content: [{ type: "tool-call", toolCallId: "c1", toolName: "searchWikipedia", input: JSON.stringify({ query: "2026 world cup winner" }) }],
        finishReason: { unified: "tool-calls", raw: "tool_use" }, usage, warnings: [] },
      { content: [{ type: "text", text: "Spain won." }], finishReason: { unified: "stop", raw: "stop" }, usage, warnings: [] },
    ],
  });
  const before = calls.length;
  const r = await ai.generateText({ model, prompt: "Who won?", tools: wikipediaTools({ apiKey: "k", baseUrl: base }), stopWhen: ai.stepCountIs(3) });
  assert.equal(r.text, "Spain won.");
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1).body.query, "2026 world cup winner");
  const result = r.steps[0].toolResults[0];
  assert.equal(result.toolName, "searchWikipedia");
  assert.equal(result.output.results[0].url, PASSAGE.url);
});

// A guessed option name was dropped by the destructuring: wikipediaTools({ topK: 10 })
// gave 5 per search, { api_key } was ignored. Found 2026-12-10. Each now names the right one.
test("wrong option names say which one to use", { skip }, async () => {
  const { wikipediaTools } = await import("../src/ai.js");
  for (const name of ["topK", "top_k", "k", "maxResults"]) {
    assert.throws(() => wikipediaTools({ apiKey: "wv_live_x", [name]: 10 }),
      (e) => e instanceof TypeError && e.message.includes(`wikipediaTools() has no option "${name}". Did you mean limit?`), name);
  }
  assert.throws(() => wikipediaTools({ api_key: "wv_live_x" }), /no option "api_key"\. Did you mean apiKey\?/);
  assert.throws(() => wikipediaTools({ apiKey: "wv_live_x", tools: ["searchWikipedia"] }), /Its options: apiKey, baseUrl, timeout, limit, only, client/);
});
