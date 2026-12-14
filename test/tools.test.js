// Tests for wikivectors/tools (zero-dependency OpenAI & Anthropic agent tools), against a fake API on localhost.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { WikiVectors } from "../src/index.js";
import { TOOL_NAMES, WikiVectorsTools } from "../src/tools.js";

const PASSAGE = {
  passage_id: 7,
  title: "2026 FIFA World Cup",
  section: "Final",
  text: "Spain won the final.",
  url: "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=1",
  revision_id: 1,
  score: 0.9,
  attribution: "Wikipedia contributors, CC BY-SA 4.0",
  license: "CC BY-SA 4.0",
};

const PAGE_FOUND = {
  query: "Ada Lovelace",
  found: true,
  page_id: 9,
  title: "Ada Lovelace",
  description: "English mathematician",
  text: "Augusta Ada King was an English mathematician.",
  url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=2",
  revision_id: 2,
  license: "CC BY-SA 4.0",
  attribution: "Wikipedia contributors, CC BY-SA 4.0",
  revised_at: "2026-11-01T00:00:00Z",
};

const PAGE_MISSING = {
  query: "Missing Page",
  found: false,
  reason: "No page named Missing Page.",
};

const ANSWER = {
  answer: "Spain",
  detail: "Spain won the final [1].",
  answered: true,
  sources: [{ title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1, text: "Spain won the final." }],
  model: "x",
  searches_charged: 5,
  mode: "hybrid",
  request_id: "r1",
};

const CHECKS = {
  answered: 2,
  checks: [
    {
      name: "world_cup",
      question: "Did Spain win the 2026 FIFA World Cup?",
      type: "yes_no",
      answered: true,
      value: true,
      answer: "Yes",
      detail: "Spain won the final [1].",
      no_answer_reason: null,
      sources: [{ ref: 1, title: "2026 FIFA World Cup", section: "Final", url: PASSAGE.url, permalink: PASSAGE.permalink, revision_id: 1, text: "Spain won the final." }],
    },
    {
      name: "born",
      question: "Year Ada Lovelace was born?",
      type: "number",
      answered: true,
      value: 1815,
      answer: "1815",
      detail: "Born 10 December 1815 [1].",
      no_answer_reason: null,
      sources: [{ ref: 1, title: "Ada Lovelace", url: PAGE_FOUND.url, permalink: PAGE_FOUND.permalink, revision_id: 2, text: PAGE_FOUND.text }],
    },
  ],
  model: "x",
  searches_charged: 10,
  mode: "hybrid",
  request_id: "r2",
};

const FACTS = {
  query: "Ada Lovelace",
  found: true,
  page_id: 9,
  title: "Ada Lovelace",
  description: "English mathematician",
  status: "ok",
  url: PAGE_FOUND.url,
  permalink: PAGE_FOUND.permalink,
  revision_id: 2,
  revised_at: "2026-11-01T00:00:00Z",
  license: "CC BY-SA 4.0",
  request_id: "r3",
  infobox: {
    type: "biography",
    name: "Ada Lovelace",
    facts: [
      { label: "Born", value: "10 December 1815", date: "1815-12-10", links: [{ text: "London", title: "London" }] },
      { section: "Career", label: "Known for", value: "Mathematics, computing" },
    ],
  },
};

let calls = [];
let server, base, client;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method, path: req.url, auth: req.headers.authorization, body });
      let out = { error: "nope" };
      if (req.url === "/v1/search") {
        out = { results: [PASSAGE] };
      } else if (req.url === "/v1/pages") {
        out = { pages: (body.titles || []).map((t) => (t === "Missing Page" ? PAGE_MISSING : PAGE_FOUND)) };
      } else if (req.url === "/v1/answer") {
        out = body && body.checks ? CHECKS : ANSWER;
      } else if (req.url.startsWith("/v1/pages/") && req.url.includes("/facts")) {
        out = FACTS;
      }
      res.writeHead(out.error ? 404 : 200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  client = new WikiVectors({ apiKey: "wv_test_123", baseUrl: base });
});

after(() => server.close());

test("TOOL_NAMES, names, only filter, limit clamp, and option validation", () => {
  assert.deepEqual(TOOL_NAMES, [
    "search_wikipedia",
    "get_wikipedia_pages",
    "answer_wikipedia_question",
    "check_wikipedia_claims",
    "get_wikipedia_page_facts",
  ]);
  assert.ok(Object.isFrozen(TOOL_NAMES));

  const t = new WikiVectorsTools({ client });
  assert.deepEqual(t.names, TOOL_NAMES);
  assert.equal(t.limit, 5);

  const sub = new WikiVectorsTools({ client, only: ["answer_wikipedia_question", "search_wikipedia"], limit: 99 });
  assert.deepEqual(sub.names, ["answer_wikipedia_question", "search_wikipedia"]);
  assert.equal(sub.limit, 10);
  assert.deepEqual(sub.openaiChat().map((x) => x.function.name), ["answer_wikipedia_question", "search_wikipedia"]);
  assert.deepEqual(sub.openaiResponses().map((x) => x.name), ["answer_wikipedia_question", "search_wikipedia"]);
  assert.deepEqual(sub.anthropic().map((x) => x.name), ["answer_wikipedia_question", "search_wikipedia"]);
  assert.deepEqual(sub.gemini()[0].functionDeclarations.map((x) => x.name), ["answer_wikipedia_question", "search_wikipedia"]);

  const empty = new WikiVectorsTools({ client, only: [] });
  assert.deepEqual(empty.gemini(), []);

  const low = new WikiVectorsTools({ client, limit: 0 });
  assert.equal(low.limit, 1);

  assert.throws(
    () => new WikiVectorsTools({ client, only: ["search_wikipedia", "bogus"] }),
    /unknown tool "bogus".*search_wikipedia/,
  );
  assert.throws(
    () => new WikiVectorsTools({ api_key: "wv_test", baseUrl: base }),
    /Did you mean apiKey\?/,
  );
  assert.throws(
    () => new WikiVectorsTools({ client, topK: 3 }),
    /Did you mean limit\?/,
  );
});

test("openaiChat, openaiResponses and anthropic schemas are valid and deep-cloned", () => {
  const t = new WikiVectorsTools({ client, limit: 3 });

  const chat = t.openaiChat();
  assert.equal(chat.length, 5);
  for (const item of chat) {
    assert.equal(item.type, "function");
    assert.equal(typeof item.function.name, "string");
    assert.equal(typeof item.function.description, "string");
    assert.equal(item.function.parameters.type, "object");
    assert.equal(item.function.parameters.additionalProperties, false);
  }
  assert.match(chat[0].function.parameters.properties.limit.description, /default 3/);

  // Mutating returned schema must not affect future calls.
  chat[0].function.parameters.properties.query.description = "MUTATED";
  assert.notEqual(t.openaiChat()[0].function.parameters.properties.query.description, "MUTATED");

  const resp = t.openaiResponses();
  assert.equal(resp.length, 5);
  for (const item of resp) {
    assert.equal(item.type, "function");
    assert.equal(typeof item.name, "string");
    assert.equal(typeof item.description, "string");
    assert.equal(item.parameters.type, "object");
    assert.equal(item.parameters.additionalProperties, false);
  }
  resp[0].parameters.required.push("hack");
  assert.deepEqual(t.openaiResponses()[0].parameters.required, ["query"]);

  const anth = t.anthropic();
  assert.equal(anth.length, 5);
  for (const item of anth) {
    assert.equal(typeof item.name, "string");
    assert.equal(typeof item.description, "string");
    assert.equal(item.input_schema.type, "object");
    assert.equal(item.input_schema.additionalProperties, false);
    assert.equal("parameters" in item, false);
  }
  anth[0].input_schema.properties.extra = { type: "string" };
  assert.equal("extra" in t.anthropic()[0].input_schema.properties, false);

  const gem = t.gemini();
  assert.equal(gem.length, 1);
  assert.equal(gem[0].functionDeclarations.length, 5);
  for (const decl of gem[0].functionDeclarations) {
    assert.equal(typeof decl.name, "string");
    assert.equal(typeof decl.description, "string");
    assert.equal(decl.parametersJsonSchema.type, "object");
    assert.equal(decl.parametersJsonSchema.additionalProperties, false);
    assert.equal("parameters" in decl, false);
  }
  assert.match(gem[0].functionDeclarations[0].parametersJsonSchema.properties.limit.description, /default 3/);
  gem[0].functionDeclarations[0].parametersJsonSchema.required.push("hack");
  assert.deepEqual(t.gemini()[0].functionDeclarations[0].parametersJsonSchema.required, ["query"]);
});

test("call() runs all five tools and returns clean cited JSON objects", async () => {
  const t = new WikiVectorsTools({ client, limit: 3 });

  // 1. search_wikipedia (default limit, then explicit limit clamped)
  const s1 = await t.call("search_wikipedia", { query: "who won the 2026 FIFA World Cup" });
  assert.equal(calls.at(-1).path, "/v1/search");
  assert.deepEqual(calls.at(-1).body, { query: "who won the 2026 FIFA World Cup", limit: 3 });
  assert.equal(s1.results[0].title, "2026 FIFA World Cup");
  assert.equal(s1.results[0].permalink, PASSAGE.permalink);
  assert.match(s1.license, /CC BY-SA 4\.0/);

  await t.call("search_wikipedia", JSON.stringify({ query: "Ada Lovelace", limit: 50 }));
  assert.deepEqual(calls.at(-1).body, { query: "Ada Lovelace", limit: 10 });

  // 2. get_wikipedia_pages (found + missing)
  const p = await t.call("get_wikipedia_pages", { titles: ["Ada Lovelace", "Missing Page"] });
  assert.equal(calls.at(-1).path, "/v1/pages");
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace", "Missing Page"] });
  assert.equal(p.pages.length, 2);
  assert.equal(p.pages[0].found, true);
  assert.equal(p.pages[0].title, "Ada Lovelace");
  assert.equal(p.pages[1].found, false);
  assert.equal(p.pages[1].reason, "No page named Missing Page.");
  assert.match(p.license, /CC BY-SA 4\.0/);

  // 3. answer_wikipedia_question
  const a = await t.call("answer_wikipedia_question", { question: "Who won the 2026 FIFA World Cup?" });
  assert.equal(calls.at(-1).path, "/v1/answer");
  assert.deepEqual(calls.at(-1).body, { query: "Who won the 2026 FIFA World Cup?" });
  assert.equal(a.answered, true);
  assert.equal(a.answer, "Spain");
  assert.equal(a.detail, "Spain won the final [1].");
  assert.equal(a.sources[0].permalink, PASSAGE.permalink);
  assert.match(a.license, /CC BY-SA 4\.0/);

  // 4. check_wikipedia_claims
  const c = await t.call("check_wikipedia_claims", {
    checks: [
      { name: "world_cup", question: "Did Spain win the 2026 FIFA World Cup?" },
      { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
    ],
    type: "yes_no",
  });
  assert.equal(calls.at(-1).path, "/v1/answer");
  assert.equal(calls.at(-1).body.checks[0].type, "yes_no");
  assert.equal(calls.at(-1).body.checks[1].type, "number");
  assert.equal(c.answered, 2);
  assert.equal(c.checks[0].value, true);
  assert.equal(c.checks[1].value, 1815);
  assert.match(c.license, /CC BY-SA 4\.0/);

  // 5. get_wikipedia_page_facts (with as_of)
  const f = await t.call("get_wikipedia_page_facts", { title: "Ada Lovelace", as_of: "2020-06-01" });
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");
  assert.equal(f.found, true);
  assert.equal(f.infobox.type, "biography");
  assert.equal(f.infobox.facts[0].label, "Born");
  assert.equal(f.infobox.facts[0].links, undefined);
  assert.match(f.license, /CC BY-SA 4\.0/);
});

test("callJson() works cleanly with OpenAI JSON-string arguments and Anthropic object inputs", async () => {
  const t = new WikiVectorsTools({ client });

  // OpenAI tool_call.function.arguments is a JSON string.
  const oaiRaw = await t.callJson("search_wikipedia", '{"query": "Spain World Cup"}');
  const oaiOut = JSON.parse(oaiRaw);
  assert.equal(oaiOut.results[0].title, "2026 FIFA World Cup");

  // Anthropic tool_use block.input is already an object.
  const anthRaw = await t.callJson("get_wikipedia_page_facts", { title: "Ada Lovelace" });
  const anthOut = JSON.parse(anthRaw);
  assert.equal(anthOut.title, "Ada Lovelace");
  assert.equal(anthOut.infobox.facts.length, 2);
});

test("call() rejects unknown tools, disabled tools, bad JSON, unknown args and missing required args", async () => {
  const t = new WikiVectorsTools({ client, only: ["search_wikipedia"] });

  await assert.rejects(() => t.call("nope", {}), /unknown tool "nope"/);
  await assert.rejects(() => t.call("get_wikipedia_pages", { titles: ["Ada Lovelace"] }), /is not enabled.*search_wikipedia/);
  await assert.rejects(() => t.call("search_wikipedia", "{bad json"), /invalid JSON arguments/);
  await assert.rejects(() => t.call("search_wikipedia", "[1, 2]"), /arguments must be a JSON object/);
  await assert.rejects(() => t.call("search_wikipedia", 42), /arguments must be a JSON object/);
  await assert.rejects(() => t.call("search_wikipedia", { query: "hi", bogus: 1 }), /unknown argument.*bogus/);
  await assert.rejects(() => t.call("search_wikipedia", {}), /missing required argument.*query/);
  await assert.rejects(() => t.call("search_wikipedia", null), /missing required argument.*query/);
});

test("reads WIKIVECTORS_KEY from environment when client and apiKey are omitted", async () => {
  const old = process.env.WIKIVECTORS_KEY;
  process.env.WIKIVECTORS_KEY = "wv_live_from_env";
  try {
    const t = new WikiVectorsTools({ baseUrl: base });
    await t.call("search_wikipedia", { query: "test" });
    assert.equal(calls.at(-1).auth, "Bearer wv_live_from_env");
  } finally {
    if (old === undefined) delete process.env.WIKIVECTORS_KEY;
    else process.env.WIKIVECTORS_KEY = old;
  }
});
