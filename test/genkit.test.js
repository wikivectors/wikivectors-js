// Firebase Genkit (genkit) plugin, retriever, and tools, against a fake API on localhost.
// Skips cleanly when genkit is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let genkitMod = null;
try {
  genkitMod = await import("genkit");
} catch { /* not installed */ }
const skip = genkitMod ? false : "genkit not installed";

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

test("wikivectorsPlugin registers retriever and five tools in Genkit, and ai.retrieve + ai.generate work end to end", { skip }, async () => {
  const {
    wikivectorsPlugin,
    wikivectorsRetrieverRef,
    wikivectorsTools,
  } = await import("../src/genkit.js");

  const ai = genkitMod.genkit({
    plugins: [wikivectorsPlugin({ apiKey: "wv_live_test", baseUrl: base, k: 3, limit: 3 })],
  });

  // Retriever via wikivectorsRetrieverRef
  const docs = await ai.retrieve({
    retriever: wikivectorsRetrieverRef,
    query: "who won the 2026 FIFA World Cup",
  });
  assert.equal(docs.length, 1);
  assert.equal(docs[0].text, PASSAGE.text);
  assert.equal(docs[0].metadata.title, "2026 FIFA World Cup");
  assert.equal(docs[0].metadata.permalink, PASSAGE.permalink);
  assert.equal(docs[0].metadata.revision_id, 1);
  assert.equal(docs[0].metadata.attribution, PASSAGE.attribution);
  assert.equal(docs[0].metadata.score, 0.9);
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 FIFA World Cup", limit: 3 });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_test");

  // Retriever per-call options override defaults
  await ai.retrieve({
    retriever: "wikivectors/wikipedia",
    query: "Arsenal manager",
    options: { k: 2, maxAgeDays: 30, minMatch: 0.6 },
  });
  assert.deepEqual(calls.at(-1).body, {
    query: "Arsenal manager",
    limit: 2,
    max_age_days: 30,
    min_match: 0.6,
  });

  // End-to-end tool loop inside ai.generate with plugin-registered tool name
  let turn = 0;
  let seenToolSchemas = null;
  const fakeModel = ai.defineModel({ name: "test/fake", supports: { tools: true } }, async (req) => {
    turn++;
    if (turn === 1) {
      seenToolSchemas = req.tools;
      return {
        message: {
          role: "model",
          content: [{ toolRequest: { name: req.tools[0].name, ref: "c1", input: { query: "2026 World Cup" } } }],
        },
        finishReason: "stop",
      };
    }
    const resp = req.messages.flatMap((m) => m.content).find((p) => p.toolResponse);
    return {
      message: {
        role: "model",
        content: [{ text: `Winner: ${resp.toolResponse.output.results[0].text}` }],
      },
      finishReason: "stop",
    };
  });

  const genRes = await ai.generate({
    model: fakeModel,
    tools: ["wikivectors/search_wikipedia"],
    prompt: "Who won the 2026 FIFA World Cup?",
  });
  assert.equal(genRes.text, "Winner: Spain won the final.");
  assert.equal(seenToolSchemas.length, 1);
  assert.equal(seenToolSchemas[0].inputSchema.type, "object");
  assert.ok(seenToolSchemas[0].inputSchema.properties.query.description);

  // Direct wikivectorsTools() passed straight into ai.generate (no plugin lookup needed)
  turn = 0;
  const directTools = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 3 });
  assert.deepEqual(
    directTools.map((t) => t.__action.name),
    [
      "search_wikipedia",
      "get_wikipedia_pages",
      "answer_wikipedia_question",
      "check_wikipedia_claims",
      "get_wikipedia_page_facts",
    ],
  );
  const directRes = await ai.generate({
    model: fakeModel,
    tools: directTools,
    prompt: "Who won the 2026 FIFA World Cup?",
  });
  assert.equal(directRes.text, "Winner: Spain won the final.");
});

test("each of the five Genkit tools executes and formats citations, and validates bad inputs", { skip }, async () => {
  const { wikivectorsTools, wikivectorsRetriever } = await import("../src/genkit.js");
  const tools = wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 3 });
  const byName = Object.fromEntries(tools.map((t) => [t.__action.name, t]));

  for (const t of tools) {
    assert.ok(t.__action.description);
    const schema = t.__action.inputJsonSchema;
    assert.equal(schema.type, "object");
    assert.equal(schema.additionalProperties, false);
    for (const [k, prop] of Object.entries(schema.properties)) {
      assert.ok(prop.description, `${t.__action.name}.${k} missing description`);
    }
  }

  const s = await byName.search_wikipedia({ query: "who won" });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 3 });
  assert.equal(s.results[0].title, "2026 FIFA World Cup");
  assert.equal(s.results[0].permalink, PASSAGE.permalink);
  assert.match(s.license, /CC BY-SA 4\.0/);

  await byName.search_wikipedia({ query: "who won", limit: 2 });
  assert.deepEqual(calls.at(-1).body, { query: "who won", limit: 2 });

  const p = await byName.get_wikipedia_pages({ titles: ["Ada Lovelace"] });
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });
  assert.equal(p.pages[0].found, true);

  const a = await byName.answer_wikipedia_question({ question: "Who won?" });
  assert.deepEqual(calls.at(-1).body, { query: "Who won?" });
  assert.equal(a.answer, "Spain");
  assert.equal(a.sources[0].revision_id, 1);

  const ch = await byName.check_wikipedia_claims({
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

  const f = await byName.get_wikipedia_page_facts({ title: "Ada Lovelace", as_of: "2020-06-01" });
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
  assert.equal(f.infobox.type, "biography");

  // Standalone retriever without plugin
  const ai = genkitMod.genkit({});
  const standalone = wikivectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, k: 4 });
  const docs = await ai.retrieve({ retriever: standalone, query: "Ada Lovelace" });
  assert.equal(docs.length, 1);
  assert.deepEqual(calls.at(-1).body, { query: "Ada Lovelace", limit: 4 });

  // Input validation
  await assert.rejects(() => byName.search_wikipedia({ query: "   " }), /query/);
  await assert.rejects(() => byName.search_wikipedia({ query: "Ada", limit: 99 }), /limit|maximum/);
  await assert.rejects(() => byName.get_wikipedia_pages({ titles: [] }), /titles|minItems/);
  await assert.rejects(() => byName.answer_wikipedia_question({ question: "" }), /question/);
  await assert.rejects(() => byName.check_wikipedia_claims({ checks: [] }), /checks|minItems/);
  await assert.rejects(
    () => byName.check_wikipedia_claims({ checks: [{ question: "Is sky blue?", type: "bogus" }] }),
    /type|enum/,
  );
  await assert.rejects(() => byName.get_wikipedia_page_facts({ title: "" }), /title/);
});

test("only filter, unknown tool error, option hints, and single-tool builders", { skip }, async () => {
  const {
    searchWikipediaTool,
    getWikipediaPagesTool,
    answerWikipediaQuestionTool,
    checkWikipediaClaimsTool,
    getWikipediaPageFactsTool,
    wikivectorsTools,
    wikivectorsRetriever,
    wikivectorsPlugin,
  } = await import("../src/genkit.js");

  const subset = wikivectorsTools({
    apiKey: "wv_live_test",
    baseUrl: base,
    only: ["answer_wikipedia_question", "search_wikipedia"],
  });
  assert.deepEqual(subset.map((t) => t.__action.name), ["answer_wikipedia_question", "search_wikipedia"]);

  assert.throws(
    () => wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, only: ["nope"] }),
    /search_wikipedia/,
  );

  assert.throws(
    () => wikivectorsTools({ api_key: "wv_live_test", baseUrl: base }),
    (e) => e instanceof TypeError && e.message.includes("apiKey"),
  );

  assert.throws(
    () => wikivectorsRetriever({ apiKey: "wv_live_test", baseUrl: base, limit: 3 }),
    (e) => e instanceof TypeError && e.message.includes("k: 3"),
  );

  assert.throws(
    () => wikivectorsPlugin({ api_key: "wv_live_test", baseUrl: base }),
    (e) => e instanceof TypeError && e.message.includes("apiKey"),
  );

  const single = searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base, limit: 2 });
  assert.equal(single.__action.name, "search_wikipedia");
  await single({ query: "Ada" });
  assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 2 });

  assert.equal(getWikipediaPagesTool({ apiKey: "wv_live_test", baseUrl: base }).__action.name, "get_wikipedia_pages");
  assert.equal(answerWikipediaQuestionTool({ apiKey: "wv_live_test", baseUrl: base }).__action.name, "answer_wikipedia_question");
  assert.equal(checkWikipediaClaimsTool({ apiKey: "wv_live_test", baseUrl: base }).__action.name, "check_wikipedia_claims");
  assert.equal(getWikipediaPageFactsTool({ apiKey: "wv_live_test", baseUrl: base }).__action.name, "get_wikipedia_page_facts");
});
