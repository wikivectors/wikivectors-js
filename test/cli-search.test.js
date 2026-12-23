// TDD tests for `npx wikivectors search`: single query, parallel multi-query (up to 5),
// keyless free tries vs API key, --json, and clean pipe-friendly plain-text output.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/wikivectors.js", import.meta.url));
let server, base, calls = [];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      calls.push({ path: req.url, auth: req.headers.authorization, keyless: req.headers["x-wikivectors-keyless"], body });
      const reply = (s, b) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(b)); };
      if (req.url === "/v1/search") {
        return reply(200, {
          results: [{
            title: `Article for ${body.query}`,
            description: "Test page",
            section: "Overview",
            text: `Clean paragraph about ${body.query}.`,
            permalink: "https://en.wikipedia.org/w/index.php?oldid=42",
            revised_at: "2026-12-15T10:00:00Z",
            license: "CC BY-SA 4.0",
          }],
        });
      }
      if (req.url === "/mcp" && req.headers["x-wikivectors-keyless"] === "1") {
        const q = body.params?.arguments?.query || "";
        return reply(200, {
          jsonrpc: "2.0",
          id: body.id,
          result: {
            isError: false,
            content: [{ type: "text", text: "ok" }],
            structuredContent: {
              results: [{
                title: `Keyless ${q}`,
                text: `Free try result for ${q}.`,
                permalink: "https://en.wikipedia.org/w/index.php?oldid=99",
                license: "CC BY-SA 4.0",
              }],
            },
          },
        });
      }
      reply(404, { error: { code: "not_found", message: "not found" } });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

function runSearch(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, "search", ...args], {
      env: { PATH: process.env.PATH, WIKIVECTORS_BASE_URL: base, ...env },
    });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
    child.on("error", reject);
    child.stdin.end();
  });
}

test("single search with key prints clean pipe-friendly plain text (no ANSI or box chars)", async () => {
  calls = [];
  const r = await runSearch(["Ada Lovelace", "-n", "2"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/v1/search");
  assert.equal(calls[0].body.query, "Ada Lovelace");
  assert.equal(calls[0].body.limit, 2);
  assert.match(r.out, /\[1\] Article for Ada Lovelace/);
  assert.match(r.out, /https:\/\/en\.wikipedia\.org\/w\/index\.php\?oldid=42/);
  assert.equal(/\x1b\[/.test(r.out), false, "stdout must not contain ANSI escapes");
  assert.equal(/[┌┐└┘│─]/.test(r.out), false, "stdout must not contain box-drawing chars");
});

test("multi-query search runs up to 5 queries in parallel and prints sections in order", async () => {
  calls = [];
  const r = await runSearch(["who invented Python", "when was Ada Lovelace born", "capital of Peru"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, 3);
  const i1 = r.out.indexOf("## who invented Python");
  const i2 = r.out.indexOf("## when was Ada Lovelace born");
  const i3 = r.out.indexOf("## capital of Peru");
  assert.ok(i1 >= 0 && i2 > i1 && i3 > i2, "queries printed in input order");
});

test("multi-query search supports --json and keyless mode", async () => {
  calls = [];
  const r = await runSearch(["-q", "Tokyo", "-q", "Paris", "--json"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].path, "/mcp");
  assert.equal(calls[0].keyless, "1");
  const data = JSON.parse(r.out);
  assert.equal(data.length, 2);
  assert.equal(data[0].query, "Tokyo");
  assert.equal(data[1].query, "Paris");
  assert.equal(data[0].results[0].title, "Keyless Tokyo");
});

test("more than 5 queries is refused cleanly with exit 2", async () => {
  calls = [];
  const r = await runSearch(["-q", "a", "-q", "b", "-q", "c", "-q", "d", "-q", "e", "-q", "f"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.equal(calls.length, 0);
  assert.match(r.err, /at most 5 queries/i);
});

test("cli search reads WIKIVECTORS_API_KEY fallback, prefers WIKIVECTORS_KEY, and trims quotes/Bearer", async () => {
  calls = [];
  let r = await runSearch(["Ada Lovelace", "-n", "1"], { WIKIVECTORS_API_KEY: ' "Bearer wv_live_alias" ' });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].path, "/v1/search");
  assert.equal(calls[0].auth, "Bearer wv_live_alias");

  calls = [];
  r = await runSearch(["Ada Lovelace"], { WIKIVECTORS_KEY: "wv_live_primary", WIKIVECTORS_API_KEY: "wv_live_alias" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].auth, "Bearer wv_live_primary");
});

test("cli search passes --no-rerank and --one-per-page in keyed and keyless modes and documents them in --help", async () => {
  calls = [];
  let r = await runSearch(["capital of Australia", "-n", "5", "--no-rerank", "--one-per-page", "--quiet"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].path, "/v1/search");
  assert.deepEqual(calls[0].body, { query: "capital of Australia", limit: 5, rerank: false, one_per_page: true });

  calls = [];
  r = await runSearch(["capital of Australia", "--no-rerank", "--one-per-page", "--quiet"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].path, "/mcp");
  assert.equal(calls[0].keyless, "1");
  assert.deepEqual(calls[0].body.params.arguments, { query: "capital of Australia", rerank: false, one_per_page: true });

  r = await runSearch(["--help"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /--no-rerank/);
  assert.match(r.out, /--one-per-page/);
});

test("cli search passes --no-deep and --max-chars in keyed and keyless modes and documents them in --help", async () => {
  calls = [];
  let r = await runSearch(["capital of Australia", "-n", "5", "--no-deep", "--max-chars", "1200", "--quiet"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].path, "/v1/search");
  assert.deepEqual(calls[0].body, { query: "capital of Australia", limit: 5, deep: false, max_chars: 1200 });

  calls = [];
  r = await runSearch(["capital of Australia", "--no-deep", "--max-chars", "1200", "--quiet"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].path, "/mcp");
  assert.equal(calls[0].keyless, "1");
  assert.deepEqual(calls[0].body.params.arguments, { query: "capital of Australia", deep: false, max_chars: 1200 });

  r = await runSearch(["--help"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /--no-deep/);
  assert.match(r.out, /--max-chars/);
});
