// LangChain.js retriever, against a fake API on localhost. Skips when @langchain/core is not installed.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

let core = null;
try { core = await import("@langchain/core/retrievers"); } catch { /* not installed */ }
const skip = core ? false : "@langchain/core not installed";

const PASSAGE = {
  passage_id: 7, title: "2026 FIFA World Cup", section: "Final", text: "Spain won the final.",
  url: "https://en.wikipedia.org/wiki/2026_FIFA_World_Cup", permalink: "https://en.wikipedia.org/w/index.php?oldid=1",
  revision_id: 1, score: 0.9, attribution: "Wikipedia contributors, CC BY-SA 4.0", license: "CC BY-SA 4.0",
};
let calls = [];
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ path: req.url, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : null });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ results: [PASSAGE] }));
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
