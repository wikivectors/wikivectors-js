// Tests for the WikiVectors JS client, against a fake API on localhost.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import { WikiVectors, WikiVectorsError, requestKey, VERSION } from "../src/index.js";

const PASSAGE = { passage_id: 7, title: "2026 FIFA World Cup", text: "Spain won the final.", permalink: "https://en.wikipedia.org/w/index.php?oldid=1" };
const CSV_BODY = 'Ward,Note\r\nAdachi,"big, north"\r\n';
let calls = [];
const gateway = {}; // query -> [status, how many gateway replies are left]
const busy = {}; // query -> how many busy replies are left before it answers
let polls = [];
let server, base;

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const body = raw ? JSON.parse(raw) : null;
      calls.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), auth: req.headers.authorization, ua: req.headers["user-agent"], body });
      const reply = (s, b) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
      const p = u.pathname;
      if (p === "/v1/search") {
        const g = gateway[body.query];
        if (g && g[1] > 0) { g[1]--; res.writeHead(g[0]); return res.end(); } // the front server, while we restart
        if (body.query === "hang") return setTimeout(() => reply(200, { results: [PASSAGE] }), 1000);
        if (body.query === "boom") return reply(429, { error: { code: "rate_limited", message: "Slow down.", request_id: "r1" } });
        if (busy[body.query] > 0) {
          busy[body.query]--;
          const [code, status, wait] = { busy: ["rate_limited", 429, 1], down: ["search_unavailable", 503, 2], slow: ["rate_limited", 429, 600], broken: ["server_error", 500, 5] }[body.query];
          return reply(status, { error: { code, message: "Try again.", request_id: "r5", retryable: true, retry_after: wait } });
        }
        return reply(200, { results: [PASSAGE] });
      }
      if (p === "/v1/answer" && body.checks) {
        return reply(200, { checks: body.checks.map((c, i) => ({ name: c.name || `check_${i + 1}`, question: c.question, type: c.type || "text", answered: true, value: true, answer: "Yes", detail: "Yes [1].", no_answer_reason: null, sources: [{ ...PASSAGE, ref: 1 }] })), answered: body.checks.length, searches_charged: 5 * body.checks.length, mode: "hybrid", index_synced_at: null, request_id: "r3" });
      }
      if (p === "/v1/pages") return reply(200, { pages: (body.titles || body.wikidata_ids).map((t) => ({ title: t })) });
      if (p.endsWith("/facts")) return reply(200, { title: decodeURIComponent(p.split("/")[3]), infobox: { born: "1815" } });
      if (p.endsWith("/tables") && u.searchParams.get("format") === "csv") {
        if (p.includes("Pending")) return reply(503, { error: { code: "pending", message: "We are still reading this page's tables.", request_id: "r9" } });
        res.writeHead(200, {
          "Content-Type": "text/csv; charset=utf-8",
          "X-Wikipedia-Revision": "123",
          "X-Wikipedia-Permalink": "https://en.wikipedia.org/w/index.php?oldid=123",
          "X-Attribution": "Wikipedia contributors, CC BY-SA 4.0, https://en.wikipedia.org/w/index.php?oldid=123",
          "X-Rows-Total": "1",
          "X-Tables-Total": "4",
        });
        return res.end(CSV_BODY);
      }
      if (p.endsWith("/tables")) return reply(200, { title: "Tokyo", status: "ok", tables: [{ columns: ["Ward"], rows: [["Adachi"]] }] });
      if (p === "/v1/changes") return reply(200, { changes: [], next_after: 5 });
      if (p === "/v1/titles") return reply(200, { titles: ["2025 in film"] });
      if (p === "/v1/keys/agent" && req.method === "POST") {
        if (body.email === "slow@example.com") return reply(429, { error: { code: "rate_limited", message: "Too many key requests." } });
        return reply(200, { request: "abc123", code: "WXYZ-2345", interval: 1, message: "Approve code WXYZ-2345." });
      }
      if (p === "/v1/keys/agent/abc123") { const [s, b] = polls.shift(); return reply(s, b); }
      if (p === "/oops") { res.writeHead(500); return res.end("oops, not json"); }
      reply(200, { ok: true, path: p });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const wv = () => new WikiVectors({ apiKey: "wv_live_test", baseUrl: base + "/" });
const last = () => calls[calls.length - 1];

test("needs a key", () => {
  const old = process.env.WIKIVECTORS_KEY;
  const oldApi = process.env.WIKIVECTORS_API_KEY;
  delete process.env.WIKIVECTORS_KEY;
  delete process.env.WIKIVECTORS_API_KEY;
  try {
    assert.throws(() => new WikiVectors(), /WIKIVECTORS_KEY/);
    process.env.WIKIVECTORS_KEY = "wv_live_env";
    assert.equal(new WikiVectors().apiKey, "wv_live_env");

    // Fallback to WIKIVECTORS_API_KEY when WIKIVECTORS_KEY is unset or blank.
    delete process.env.WIKIVECTORS_KEY;
    process.env.WIKIVECTORS_API_KEY = "wv_live_api_env";
    assert.equal(new WikiVectors().apiKey, "wv_live_api_env");

    process.env.WIKIVECTORS_KEY = "   ";
    assert.equal(new WikiVectors().apiKey, "wv_live_api_env");

    // WIKIVECTORS_KEY takes precedence over WIKIVECTORS_API_KEY.
    process.env.WIKIVECTORS_KEY = "wv_live_primary";
    assert.equal(new WikiVectors().apiKey, "wv_live_primary");

    // Explicit apiKey takes precedence over both env vars.
    assert.equal(new WikiVectors({ apiKey: "wv_live_explicit" }).apiKey, "wv_live_explicit");

    // Surrounding quotes and leading Bearer prefix are trimmed cleanly.
    for (const raw of ['"wv_live_q"', "'wv_live_q'", "Bearer wv_live_q", ' bearer "wv_live_q"\n']) {
      assert.equal(new WikiVectors({ apiKey: raw }).apiKey, "wv_live_q");
      delete process.env.WIKIVECTORS_KEY;
      process.env.WIKIVECTORS_API_KEY = raw;
      assert.equal(new WikiVectors().apiKey, "wv_live_q");
    }
  } finally {
    if (old === undefined) delete process.env.WIKIVECTORS_KEY; else process.env.WIKIVECTORS_KEY = old;
    if (oldApi === undefined) delete process.env.WIKIVECTORS_API_KEY; else process.env.WIKIVECTORS_API_KEY = oldApi;
  }
});

test("search sends key, UA, body and returns results", async () => {
  const r = await wv().search("who won", { limit: 3 });
  assert.deepEqual(r, [PASSAGE]);
  assert.deepEqual(last().body, { query: "who won", limit: 3 });
  assert.equal(last().auth, "Bearer wv_live_test");
  assert.equal(last().ua, `wikivectors-js/${VERSION}`);
});

test("search leaves out unset options", async () => {
  await wv().search("x");
  assert.deepEqual(last().body, { query: "x" });
});

test("search sends rerank and one_per_page when set", async () => {
  await wv().search("capital of Australia", { limit: 5, rerank: false, onePerPage: true });
  assert.deepEqual(last().body, { query: "capital of Australia", limit: 5, rerank: false, one_per_page: true });
});

test("search sends deep and max_chars when set", async () => {
  await wv().search("capital of Australia", { limit: 5, deep: false, maxChars: 1200 });
  assert.deepEqual(last().body, { query: "capital of Australia", limit: 5, deep: false, max_chars: 1200 });
});

test("errors carry status, code, message, request id", async () => {
  await assert.rejects(wv().search("boom"), (e) => e instanceof WikiVectorsError && e.status === 429 && e.code === "rate_limited" && e.message.includes("Slow down.") && e.requestId === "r1");
});

test("errors say if a retry can help", async () => {
  busy.busy = 99;
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, maxRetries: 0 });
  await assert.rejects(w.search("busy"), (e) => e.code === "rate_limited" && e.retryable === true && e.retryAfter === 1);
  await assert.rejects(wv().search("boom"), (e) => e.retryable === false && e.retryAfter === null);
  busy.busy = 0;
});

test("busy moments retry by themselves", async () => {
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, sleep: async (s) => waits.push(s) });
  for (const [q, wait] of [["busy", 1], ["down", 2]]) {
    busy[q] = 2; calls = []; waits.length = 0;
    assert.deepEqual(await w.search(q), [PASSAGE]);
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [wait, wait]);
  }
});

test("retries stop after maxRetries", async () => {
  busy.busy = 99; calls = [];
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, maxRetries: 2, sleep: async (s) => waits.push(s) });
  await assert.rejects(w.search("busy"), (e) => e.code === "rate_limited");
  assert.equal(calls.length, 3);
  assert.equal(waits.length, 2);
  busy.busy = 0;
});

test("no retry for long waits or calls that may have run", async () => {
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, sleep: async (s) => waits.push(s) });
  for (const q of ["slow", "broken"]) {
    busy[q] = 1; calls = [];
    await assert.rejects(w.search(q), (e) => e.retryable === true);
    assert.equal(calls.length, 1);
    assert.deepEqual(waits, []);
    busy[q] = 0;
  }
});

test("non-JSON error still raises", async () => {
  await assert.rejects(wv()._request("GET", "/oops"), (e) => e.status === 500 && e.code === "http_error" && e.message.includes("oops, not json"));
});

test("restart gap (502/503 from the front server) retries by itself", async () => {
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, sleep: async (s) => waits.push(s) });
  for (const status of [502, 503]) {
    gateway.gateway = [status, 2]; calls = []; waits.length = 0;
    assert.equal((await w.search("gateway"))[0].title, "2026 FIFA World Cup");
    assert.equal(calls.length, 3);
    assert.deepEqual(waits, [2, 2]);
  }
});

test("restart gap error names it", async () => {
  gateway.gateway = [502, 1];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, maxRetries: 0 });
  await assert.rejects(w.search("gateway"), (e) => e instanceof WikiVectorsError && e.status === 502 && e.code === "unavailable"
    && e.retryable === true && e.retryAfter === 2 && /try again/i.test(e.detail));
});

test("gateway timeout (504) is not retried", async () => {
  gateway.gateway = [504, 1];
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, sleep: async (s) => waits.push(s) });
  calls = [];
  await assert.rejects(w.search("gateway"), (e) => e.code === "timeout" && e.retryable === true);
  assert.equal(calls.length, 1);
  assert.deepEqual(waits, []);
  gateway.gateway = [504, 0];
});

test("refused connection is a WikiVectorsError and retries", async () => {
  const port = await new Promise((r) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: `http://127.0.0.1:${port}`, sleep: async (s) => waits.push(s) });
  await assert.rejects(w.search("x"), (e) => e instanceof WikiVectorsError && e.status === 0 && e.code === "cannot_connect"
    && e.retryable === true && e.detail.includes(`127.0.0.1:${port}`));
  assert.deepEqual(waits, [2, 2]);
});

test("unknown host is a WikiVectorsError", async () => {
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: "http://no-such-host.invalid", sleep: async (s) => waits.push(s) });
  await assert.rejects(w.search("x"), (e) => e instanceof WikiVectorsError && e.status === 0 && e.code === "connection_error"
    && /no-such-host\.invalid/.test(e.detail) && /DNS/.test(e.detail) && /internet/.test(e.detail)
    && e.detail.includes("https://wikivectors.com/health") && !/ENOTFOUND|EAI_AGAIN/.test(e.detail));
  assert.deepEqual(waits, []);
});

test("network failures say why in plain words", async () => {
  const real = globalThis.fetch;
  const fail = (cause) => async () => { throw new TypeError("fetch failed", { cause }); };
  const cases = [
    // A connect timeout: the call never ran, so no "may have run" and no retry.
    [{ code: "UND_ERR_CONNECT_TIMEOUT" }, /connection timed out/],
    [{ code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }, /certificate/],
    [{ code: "ECONNRESET" }, /connection was cut/],
    [{ errors: [{ code: "ENOTFOUND" }] }, /DNS/],
  ];
  try {
    for (const [cause, want] of cases) {
      globalThis.fetch = fail(cause);
      const waits = [];
      const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: "https://example.test", sleep: async (s) => waits.push(s) });
      await assert.rejects(w.search("x"), (e) => e.code === "connection_error" && e.retryable === false
        && want.test(e.detail) && /internet/.test(e.detail) && !/may have run/.test(e.detail));
      assert.deepEqual(waits, []);
    }
  } finally {
    globalThis.fetch = real;
  }
});

test("timeout is a WikiVectorsError and not retried", async () => {
  const waits = [];
  const w = new WikiVectors({ apiKey: "wv_live_test", baseUrl: base, timeout: 300, sleep: async (s) => waits.push(s) });
  calls = [];
  await assert.rejects(w.search("hang"), (e) => e instanceof WikiVectorsError && e.status === 0 && e.code === "timeout"
    && e.retryable === true && e.detail.includes("0.3 s"));
  assert.equal(calls.length, 1);
  assert.deepEqual(waits, []);
});

test("pages takes a string or a list", async () => {
  assert.deepEqual(await wv().pages("Ada Lovelace"), [{ title: "Ada Lovelace" }]);
  assert.deepEqual(last().body, { titles: ["Ada Lovelace"] });
  await wv().pages(["A", "B"]);
  assert.deepEqual(last().body, { titles: ["A", "B"] });
  await wv().pages("A", { full: true });
  assert.deepEqual(last().body, { titles: ["A"], full: true });
  await wv().pages("A", { asOf: "2020-06-01" });
  assert.deepEqual(last().body, { titles: ["A"], as_of: "2020-06-01" });
});

test("search sends maxAgeDays and minMatch", async () => {
  await wv().search("who coaches Arsenal", { maxAgeDays: 30, minMatch: 0.5 });
  assert.deepEqual(last().body, { query: "who coaches Arsenal", max_age_days: 30, min_match: 0.5 });
});

test("pages by Wikidata id", async () => {
  await wv().pages(null, { wikidataIds: "Q42" });
  assert.deepEqual(last().body, { wikidata_ids: ["Q42"] });
  await wv().pages(undefined, { wikidataIds: ["Q42", "Q7259"], full: true });
  assert.deepEqual(last().body, { wikidata_ids: ["Q42", "Q7259"], full: true });
});

test("pages needs titles or Wikidata ids, not both", async () => {
  await assert.rejects(() => wv().pages(), TypeError);
  await assert.rejects(() => wv().pages("A", { wikidataIds: ["Q42"] }), TypeError);
});

test("facts escapes the title", async () => {
  const f = await wv().facts("AC/DC");
  assert.equal(last().path, "/v1/pages/AC%2FDC/facts");
  assert.equal(f.infobox.born, "1815");
  assert.deepEqual(last().query, {});
});

test("facts asOf goes in the query", async () => {
  await wv().facts("Ada Lovelace", { asOf: "2020-06-01" });
  assert.equal(last().path, "/v1/pages/Ada%20Lovelace/facts");
  assert.deepEqual(last().query, { as_of: "2020-06-01" });
});

test("tables { table } asks for one table", async () => {
  await wv().tables("Tokyo", { table: 2 });
  assert.deepEqual(last().query, { table: "2" });
});

test("tableCsv returns the CSV text and its citation", async () => {
  const out = await wv().tableCsv("Tokyo", { table: 3 });
  assert.equal(last().path, "/v1/pages/Tokyo/tables");
  assert.deepEqual(last().query, { table: "3", format: "csv" });
  assert.deepEqual(out, {
    csv: CSV_BODY,
    revision_id: 123,
    permalink: "https://en.wikipedia.org/w/index.php?oldid=123",
    attribution: "Wikipedia contributors, CC BY-SA 4.0, https://en.wikipedia.org/w/index.php?oldid=123",
    rows_total: 1,
    tables_total: 4,
  });
});

test("tableCsv on a page still being read rejects with pending", async () => {
  await assert.rejects(wv().tableCsv("Pending page"), (e) => e instanceof WikiVectorsError && e.status === 503 && e.code === "pending");
  assert.deepEqual(last().query, { table: "1", format: "csv" });
});

test("checks sends typed questions and returns the checks reply", async () => {
  const c = wv();
  const r = await c.checks([
    { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
    { name: "field", question: "Her field?", type: "choice", options: ["math", "law"] },
  ]);
  assert.deepEqual([last().path, last().body], ["/v1/answer", { checks: [
    { name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" },
    { name: "field", question: "Her field?", type: "choice", options: ["math", "law"] },
  ] }]);
  assert.deepEqual(r.checks.map((x) => x.name), ["alive", "field"]);
  assert.equal(r.searches_charged, 10);
  await c.checks(["Who won?"]);
  assert.deepEqual(last().body, { checks: [{ question: "Who won?" }] });
  await c.checks({ alive: "Is Ada Lovelace alive?" }, { type: "yes_no" });
  assert.deepEqual(last().body, { checks: [{ name: "alive", question: "Is Ada Lovelace alive?", type: "yes_no" }] });
});

test("tables escapes the title", async () => {
  const t = await wv().tables("AC/DC (band)");
  assert.equal(last().path, "/v1/pages/AC%2FDC%20(band)/tables");
  assert.deepEqual(t.tables[0].rows, [["Adachi"]]);
  assert.deepEqual(last().query, {});
});

test("answer, identify, similar post the right bodies", async () => {
  const c = wv();
  await c.answer("q", { options: { k: 1 } });
  assert.deepEqual([last().path, last().body], ["/v1/answer", { query: "q", options: { k: 1 } }]);
  await c.identify("Michael Jordan", { hint: "professor" });
  assert.deepEqual([last().path, last().body], ["/v1/identify", { name: "Michael Jordan", hint: "professor" }]);
  await c.similar({ title: "Ada Lovelace", limit: 5 });
  assert.deepEqual([last().path, last().body], ["/v1/similar", { title: "Ada Lovelace", limit: 5 }]);
  await c.similar("Alan Turing");
  assert.deepEqual(last().body, { title: "Alan Turing" });
  await c.similar({ passageId: 7 });
  assert.deepEqual(last().body, { passage_id: 7 });
  assert.throws(() => c.similar({}), /title or passageId/);
  assert.throws(() => c.similar({ title: "a", passageId: 1 }), /title or passageId/);
});

test("titles and changes use query strings", async () => {
  const c = wv();
  await c.titles({ prefix: "2025 in ", limit: 2 });
  assert.deepEqual([last().path, last().query], ["/v1/titles", { prefix: "2025 in ", limit: "2" }]);
  const ch = await c.changes({ pages: ["Ada Lovelace", "Alan Turing"], after: 4 });
  assert.deepEqual(last().query, { pages: "Ada Lovelace|Alan Turing", after: "4" });
  assert.equal(ch.next_after, 5);
});

test("watch, watches, unwatch", async () => {
  const c = wv();
  await c.watch({ page: "Ada Lovelace", callbackUrl: "https://e.com/h" });
  assert.deepEqual([last().method, last().path, last().body], ["POST", "/v1/watches", { page: "Ada Lovelace", callback_url: "https://e.com/h" }]);
  await c.watches();
  assert.deepEqual([last().method, last().path], ["GET", "/v1/watches"]);
  await c.unwatch(12);
  assert.deepEqual([last().method, last().path], ["DELETE", "/v1/watches/12"]);
});

test("requestKey waits for approval and returns the key, sending no key", async () => {
  polls = [[200, { status: "pending" }], [200, { status: "approved", key: "wv_live_new" }]];
  const seen = [];
  const key = await requestKey("ada@example.com", "My App", { baseUrl: base, onCode: (code) => seen.push(code), sleep: async () => {} });
  assert.equal(key, "wv_live_new");
  assert.deepEqual(seen, ["WXYZ-2345"]);
  const start = calls.find((c) => c.path === "/v1/keys/agent");
  assert.deepEqual(start.body, { email: "ada@example.com", app: "My App" });
  assert.equal(start.auth, undefined);
});

test("requestKey: denied, expired, timeout, rate limit", async () => {
  const opts = { baseUrl: base, onCode: () => {}, sleep: async () => {} };
  polls = [[200, { status: "denied", message: "They said no." }]];
  await assert.rejects(requestKey("a@e.com", "x", opts), (e) => e.code === "denied" && e.message.includes("They said no."));
  polls = [[410, { status: "expired", message: "Too late." }]];
  await assert.rejects(requestKey("a@e.com", "x", opts), (e) => e.code === "expired" && e.status === 410);
  polls = [[200, { status: "pending" }], [200, { status: "pending" }]];
  await assert.rejects(requestKey("a@e.com", "x", { ...opts, wait: 2 }), (e) => e.code === "timeout");
  await assert.rejects(requestKey("slow@example.com", "x", opts), (e) => e.code === "rate_limited" && e.status === 429);
});
