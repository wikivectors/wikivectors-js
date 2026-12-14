// LiveKit Agents (@livekit/agents) tools and toolset, against a fake API on localhost.
// Skips cleanly when @livekit/agents is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let lkMod = null;
try {
  lkMod = await import("@livekit/agents");
} catch { /* not installed */ }
const skip = lkMod ? false : "@livekit/agents not installed";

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

function assertStrictObjectSchema(schema, label) {
  assert.equal(schema.type, "object", `${label}: type must be object`);
  assert.equal(schema.additionalProperties, false, `${label}: additionalProperties must be false`);
  const propKeys = Object.keys(schema.properties || {}).sort();
  const reqKeys = [...(schema.required || [])].sort();
  assert.deepEqual(reqKeys, propKeys, `${label}: strict schema requires every property key`);
  for (const [k, prop] of Object.entries(schema.properties || {})) {
    if (prop.type === "object") assertStrictObjectSchema(prop, `${label}.${k}`);
    if (prop.type === "array" && prop.items && prop.items.type === "object") {
      assertStrictObjectSchema(prop.items, `${label}.${k}[]`);
    }
  }
}

test("wikivectorsTools exposes five LiveKit FunctionTools with strict JSON Schemas and executes each", { skip }, async () => {
  const { llm } = lkMod;
  const { wikivectorsTools } = await import("../src/livekit.js");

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
    assert.equal(llm.isFunctionTool(t), true, `${t.name} must be a LiveKit FunctionTool`);
    assert.equal(t.id, t.name);
    const jsonSchema = llm.toJsonSchema(t.parameters, true, true);
    assertStrictObjectSchema(jsonSchema, t.name);
  }

  const toolCtx = new llm.ToolContext(tools);

  // 1. search_wikipedia (with default limit and null limit from strict mode)
  const searchOut = await llm.executeToolCall(
    llm.FunctionCall.create({ callId: "c1", name: "search_wikipedia", args: JSON.stringify({ query: "2026 World Cup", limit: null }) }),
    toolCtx,
  );
  assert.equal(searchOut.isError, false);
  const searchData = JSON.parse(searchOut.output);
  assert.equal(searchData.results[0].title, "2026 FIFA World Cup");
  assert.equal(searchData.results[0].permalink, PASSAGE.permalink);
  assert.match(searchData.license, /CC BY-SA 4\.0/);
  assert.deepEqual(calls.at(-1).body, { query: "2026 World Cup", limit: 3 });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_test");

  // search_wikipedia clamps limit to 10
  await llm.executeToolCall(
    llm.FunctionCall.create({ callId: "c1b", name: "search_wikipedia", args: JSON.stringify({ query: "Ada", limit: 99 }) }),
    toolCtx,
  );
  assert.deepEqual(calls.at(-1).body, { query: "Ada", limit: 10 });

  // 2. get_wikipedia_pages
  const pagesOut = await llm.executeToolCall(
    llm.FunctionCall.create({ callId: "c2", name: "get_wikipedia_pages", args: JSON.stringify({ titles: ["Ada Lovelace"] }) }),
    toolCtx,
  );
  assert.equal(pagesOut.isError, false);
  const pagesData = JSON.parse(pagesOut.output);
  assert.equal(pagesData.pages[0].title, "Ada Lovelace");
  assert.equal(pagesData.pages[0].found, true);
  assert.deepEqual(calls.at(-1).body, { titles: ["Ada Lovelace"] });

  // 3. answer_wikipedia_question
  const answerOut = await llm.executeToolCall(
    llm.FunctionCall.create({ callId: "c3", name: "answer_wikipedia_question", args: JSON.stringify({ question: "Who won?" }) }),
    toolCtx,
  );
  assert.equal(answerOut.isError, false);
  const answerData = JSON.parse(answerOut.output);
  assert.equal(answerData.answered, true);
  assert.equal(answerData.answer, "Spain");
  assert.equal(answerData.sources[0].permalink, PASSAGE.permalink);
  assert.deepEqual(calls.at(-1).body, { query: "Who won?" });

  // 4. check_wikipedia_claims (handles null optional fields from strict mode)
  const checksOut = await llm.executeToolCall(
    llm.FunctionCall.create({
      callId: "c4",
      name: "check_wikipedia_claims",
      args: JSON.stringify({
        checks: [
          { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no", options: null },
          { name: "born", question: "Year Ada Lovelace was born?", type: "number", options: null },
        ],
        type: null,
      }),
    }),
    toolCtx,
  );
  assert.equal(checksOut.isError, false);
  const checksData = JSON.parse(checksOut.output);
  assert.equal(checksData.answered, 2);
  assert.equal(checksData.checks[0].value, false);
  assert.equal(checksData.checks[1].value, 1815);
  assert.deepEqual(calls.at(-1).body, {
    checks: [
      { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
      { name: "born", question: "Year Ada Lovelace was born?", type: "number" },
    ],
  });

  // 5. get_wikipedia_page_facts (with as_of and with null as_of)
  const factsOut = await llm.executeToolCall(
    llm.FunctionCall.create({
      callId: "c5",
      name: "get_wikipedia_page_facts",
      args: JSON.stringify({ title: "Ada Lovelace", as_of: "2020-06-01" }),
    }),
    toolCtx,
  );
  assert.equal(factsOut.isError, false);
  const factsData = JSON.parse(factsOut.output);
  assert.equal(factsData.infobox.facts[0].date, "1815-12-10");
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts?as_of=2020-06-01");

  await llm.executeToolCall(
    llm.FunctionCall.create({
      callId: "c5b",
      name: "get_wikipedia_page_facts",
      args: JSON.stringify({ title: "Ada Lovelace", as_of: null }),
    }),
    toolCtx,
  );
  assert.equal(calls.at(-1).path, "/v1/pages/Ada%20Lovelace/facts");
});

test("WikiVectorsToolset and wikivectorsToolset flatten into ToolContext and Agent", { skip }, async () => {
  const { llm, voice } = lkMod;
  const { WikiVectorsToolset, wikivectorsToolset } = await import("../src/livekit.js");

  const ts = wikivectorsToolset({
    id: "wiki_subset",
    apiKey: "wv_live_test",
    baseUrl: base,
    limit: 2,
    only: ["search_wikipedia", "answer_wikipedia_question"],
  });
  assert.ok(ts instanceof WikiVectorsToolset);
  assert.ok(ts instanceof llm.Toolset);
  assert.equal(llm.isToolset(ts), true);
  assert.equal(ts.id, "wiki_subset");
  assert.deepEqual(ts.tools.map((t) => t.name), ["search_wikipedia", "answer_wikipedia_question"]);

  const agent = new voice.Agent({
    instructions: "Use Wikipedia tools.",
    tools: [ts],
  });
  assert.equal(agent.toolCtx.toolsets.length, 1);
  assert.equal(agent.toolCtx.toolsets[0].id, "wiki_subset");
  assert.deepEqual(Object.keys(agent.toolCtx.functionTools).sort(), [
    "answer_wikipedia_question",
    "search_wikipedia",
  ]);
});

test("WikiVectorsError maps to llm.ToolError so voice agents see the helpful hint", { skip }, async () => {
  const { llm } = lkMod;
  const { searchWikipediaTool } = await import("../src/livekit.js");

  const tool = searchWikipediaTool({ apiKey: "wv_live_test", baseUrl: base });
  nextError = { status: 400, code: "bad_request", message: "query is required" };
  await assert.rejects(
    () => tool.execute({ query: "hello", limit: null }),
    (err) => {
      assert.ok(err instanceof llm.ToolError, "expected llm.ToolError");
      assert.match(err.message, /query is required/);
      return true;
    },
  );
});

test("voice.AgentSession executes a WikiVectors tool end to end with a custom LLM", { skip }, async () => {
  const { initializeLogger, llm, voice } = lkMod;
  initializeLogger({ pretty: false, level: "silent" });
  const { wikivectorsToolset } = await import("../src/livekit.js");

  class FakeLLMStream extends llm.LLMStream {
    constructor(parent, params, turn) {
      super(parent, params);
      this.turn = turn;
    }
    async run() {
      if (this.turn === 1) {
        this.queue.put({
          id: "chunk-1",
          delta: {
            role: "assistant",
            toolCalls: [
              llm.FunctionCall.create({
                callId: "call_1",
                name: "search_wikipedia",
                args: JSON.stringify({ query: "2026 FIFA World Cup", limit: 2 }),
              }),
            ],
          },
        });
        return;
      }
      const outputs = this.chatCtx.items.filter((i) => i.type === "function_call_output");
      const parsed = JSON.parse(outputs.at(-1).output);
      this.queue.put({
        id: "chunk-2",
        delta: {
          role: "assistant",
          content: `Spain won (${parsed.results[0].permalink}).`,
        },
      });
    }
  }

  class FakeLLM extends llm.LLM {
    constructor() {
      super();
      this.turns = 0;
    }
    label() { return "fake-llm"; }
    chat(params) {
      this.turns += 1;
      return new FakeLLMStream(this, params, this.turns);
    }
  }

  const fakeLlm = new FakeLLM();
  const agent = new voice.Agent({
    instructions: "Verify facts with Wikipedia.",
    tools: [wikivectorsToolset({ apiKey: "wv_live_test", baseUrl: base, limit: 2 })],
  });
  const session = new voice.AgentSession({ llm: fakeLlm, vad: null });
  await session.start({ agent });
  try {
    const result = await session.run({ userInput: "Who won the 2026 FIFA World Cup?" }).wait();
    const msgEvent = result.events.find(
      (ev) => ev.type === "message" && ev.item.role === "assistant",
    );
    assert.ok(msgEvent, "expected an assistant message event");
    const text = msgEvent.item.textContent || msgEvent.item.content.join("");
    assert.match(text, /Spain won/);
    assert.match(text, /oldid=1/);
  } finally {
    await session.close();
  }
});

test("voice.AgentSession surfaces WikiVectorsError message via ToolError instead of generic internal error", { skip }, async () => {
  const { initializeLogger, llm, voice } = lkMod;
  initializeLogger({ pretty: false, level: "silent" });
  const { wikivectorsTools } = await import("../src/livekit.js");

  let seenToolOutput = null;
  class ErrorCheckingStream extends llm.LLMStream {
    constructor(parent, params, turn) {
      super(parent, params);
      this.turn = turn;
    }
    async run() {
      if (this.turn === 1) {
        this.queue.put({
          id: "err-chunk-1",
          delta: {
            role: "assistant",
            toolCalls: [
              llm.FunctionCall.create({
                callId: "call_err_1",
                name: "search_wikipedia",
                args: JSON.stringify({ query: "bad query", limit: 2 }),
              }),
            ],
          },
        });
        return;
      }
      seenToolOutput = this.chatCtx.items.find((i) => i.type === "function_call_output");
      this.queue.put({
        id: "err-chunk-2",
        delta: { role: "assistant", content: "Could not search." },
      });
    }
  }

  class ErrorCheckingLLM extends llm.LLM {
    constructor() { super(); this.turns = 0; }
    label() { return "err-llm"; }
    chat(params) { this.turns += 1; return new ErrorCheckingStream(this, params, this.turns); }
  }

  nextError = { status: 400, code: "bad_request", message: "query cannot be empty" };
  const agent = new voice.Agent({
    instructions: "Verify facts with Wikipedia.",
    tools: wikivectorsTools({ apiKey: "wv_live_test", baseUrl: base, limit: 2 }),
  });
  const session = new voice.AgentSession({ llm: new ErrorCheckingLLM(), vad: null });
  await session.start({ agent });
  try {
    await session.run({ userInput: "Search something" }).wait();
    assert.ok(seenToolOutput, "expected function_call_output in chat context");
    assert.equal(seenToolOutput.isError, true);
    assert.match(seenToolOutput.output, /query cannot be empty/);
    assert.doesNotMatch(seenToolOutput.output, /internal error/i);
  } finally {
    await session.close();
  }
});

test("single tool builders, client sharing, and option validation", { skip }, async () => {
  const { WikiVectors } = await import("../src/index.js");
  const {
    searchWikipediaTool,
    getWikipediaPagesTool,
    answerWikipediaQuestionTool,
    checkWikipediaClaimsTool,
    getWikipediaPageFactsTool,
    wikivectorsTools,
    wikivectorsToolset,
  } = await import("../src/livekit.js");

  const client = new WikiVectors({ apiKey: "wv_live_shared", baseUrl: base });
  const singles = [
    searchWikipediaTool({ client, limit: 2 }),
    getWikipediaPagesTool({ client }),
    answerWikipediaQuestionTool({ client }),
    checkWikipediaClaimsTool({ client }),
    getWikipediaPageFactsTool({ client }),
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
  await singles[0].execute({ query: "shared client", limit: null });
  assert.equal(calls.at(-1).auth, "Bearer wv_live_shared");
  assert.deepEqual(calls.at(-1).body, { query: "shared client", limit: 2 });

  assert.throws(() => wikivectorsTools({ apiKey: "wv_live_test", only: ["nope"] }), /unknown tool "nope"/);
  assert.throws(() => wikivectorsTools({ apiKey: "wv_live_test", bogus: 1 }), /bogus/);
  assert.throws(() => wikivectorsToolset({ apiKey: "wv_live_test", bogus: 1 }), /bogus/);
});
