// Tests for the stdio MCP launcher (bin/wikivectors.js): it must pass each JSON-RPC
// line to the hosted /mcp with the key, print only JSON answers on stdout, and turn
// a missing key into a clear message instead of a crash.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/wikivectors.js", import.meta.url));
let server, base, seen = [];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const msg = JSON.parse(raw);
      seen.push({
        path: req.url,
        auth: req.headers.authorization,
        ua: req.headers["user-agent"],
        keyless: req.headers["x-wikivectors-keyless"],
        accept: req.headers.accept,
        proto: req.headers["mcp-protocol-version"],
        msg,
      });
      const reply = (s, b, extra = {}) => { res.writeHead(s, { "Content-Type": "application/json", ...extra }); res.end(JSON.stringify(b)); };
      if (msg.id === undefined) { res.writeHead(202); return res.end(); }
      if (msg.method === "initialize" && msg.params && msg.params.protocolVersion === "2026-07-28") {
        // Delay slightly to prove pipelined post-init requests wait for negotiation.
        return setTimeout(() => reply(200, { jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2026-07-28", resultType: "complete" } }, { "MCP-Protocol-Version": "2026-07-28" }), 30);
      }
      if (msg.method === "server/discover") {
        return reply(200, { jsonrpc: "2.0", id: msg.id, result: { supportedVersions: ["2026-07-28", "2025-11-25"] } });
      }
      if (msg.params && msg.params._meta && msg.params._meta["io.modelcontextprotocol/protocolVersion"] === "2099-01-01") {
        return reply(400, { jsonrpc: "2.0", id: msg.id, error: { code: -32022, message: "Unsupported protocol version" } });
      }
      if (msg.method === "tools/call" && !req.headers.authorization && req.headers["x-wikivectors-keyless"] === "1")
        return reply(200, { jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "Aurora (No key: free tries, 500 an hour. get_key)" }], isError: false } });
      if (msg.method === "tools/call" && !req.headers.authorization)
        return reply(401, { error: { code: "missing_api_key", message: "Send your key as: Authorization: Bearer wv_live_…" } });
      if (req.headers.authorization === "Bearer wv_live_bad" || req.headers.authorization === "Bearer sk-ant-123")
        return reply(401, { error: { code: "invalid_api_key", message: "That API key is not valid." } });
      if (req.headers.authorization === "Bearer wv_live_bad2") // the live server's full text
        return reply(401, { error: { code: "invalid_api_key", message: "That API key is not valid. Check or make a key at https://wikivectors.com/account." } });
      if (msg.method === "tools/call" && msg.params.name === "boom") { res.writeHead(502); return res.end("bad gateway"); }
      reply(200, { jsonrpc: "2.0", id: msg.id, result: { echo: msg.method } });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

// Run the launcher, send lines, wait for `want` answers, then close stdin.
function run(lines, want, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN], { env: { PATH: process.env.PATH, WIKIVECTORS_BASE_URL: base, ...env } });
    let out = "", err = "";
    const done = () => { const got = out.split("\n").filter(Boolean).map((l) => JSON.parse(l)); if (got.length >= want) { child.stdin.end(); } };
    child.stdout.on("data", (d) => { out += d; done(); });
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, err, got: out.split("\n").filter(Boolean).map((l) => JSON.parse(l)) }));
    child.on("error", reject);
    for (const l of lines) child.stdin.write(l + "\n");
    if (want === 0) child.stdin.end();
  });
}

test("forwards requests with the key and prints only the answers", async () => {
  seen = [];
  const r = await run([
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } }),
  ], 2, { WIKIVECTORS_KEY: "wv_live_test" });
  assert.equal(r.code, 0);
  const byId = Object.fromEntries(r.got.map((m) => [m.id, m]));
  assert.deepEqual(byId[1].result, { echo: "initialize" });
  assert.deepEqual(byId[2].result, { echo: "tools/call" });
  assert.equal(r.got.length, 2, "a notification gets no answer");
  assert.equal(seen.length, 3);
  for (const s of seen) {
    assert.equal(s.path, "/mcp");
    assert.equal(s.auth, "Bearer wv_live_test");
    assert.match(s.ua, /^wikivectors-mcp\//);
  }
});

test("no key: tools/call goes keyless (try box cap on the server) and sends no Authorization", async () => {
  seen = [];
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1);
  assert.equal(r.got[0].id, 7);
  assert.equal(r.got[0].result.isError, false);
  assert.match(r.got[0].result.content[0].text, /Aurora/);
  assert.equal(seen[0].auth, undefined);
  assert.equal(seen[0].keyless, "1");
});

test("with a key, no keyless header is sent", async () => {
  seen = [];
  await run([JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, { WIKIVECTORS_KEY: "wv_live_test" });
  assert.equal(seen[0].keyless, undefined);
});

test("a 401 (bad key, or an older server) is still a readable tool error naming the fix", async () => {
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, { WIKIVECTORS_KEY: "wv_live_bad" });
  assert.equal(r.got[0].id, 9);
  assert.equal(r.got[0].result.isError, true);
  assert.match(r.got[0].result.content[0].text, /WIKIVECTORS_KEY/);
  assert.match(r.got[0].result.content[0].text, /get_key/);
  // The key IS set, so don't tell them to add it: say it was not accepted,
  // with the server's own reason, and never echo the key itself.
  const text = r.got[0].result.content[0].text;
  assert.match(text, /key in WIKIVECTORS_KEY was not accepted/);
  assert.match(text, /That API key is not valid\./);
  assert.doesNotMatch(text, /Add WIKIVECTORS_KEY/);
  assert.doesNotMatch(text, /wv_live_bad/);
});

test("a key pasted with quotes or with \"Bearer \" in front is cleaned before sending", async () => {
  for (const k of ['"wv_live_test"', "'wv_live_test'", "Bearer wv_live_test", " bearer \"wv_live_test\"\n"]) {
    seen = [];
    const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })], 1, { WIKIVECTORS_KEY: k });
    assert.equal(r.got[0].id, 1, k);
    assert.equal(seen[0].auth, "Bearer wv_live_test", k);
  }
});

test("a key that does not look like ours says so in the 401 message", async () => {
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, { WIKIVECTORS_KEY: "sk-ant-123" });
  assert.match(r.got[0].result.content[0].text, /not valid. It does not start with wv_live_/);
});

test("server or network trouble becomes a JSON-RPC error with the same id", async () => {
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: "a", method: "tools/call", params: { name: "boom" } })], 1, { WIKIVECTORS_KEY: "k" });
  assert.equal(r.got[0].id, "a");
  assert.equal(r.got[0].error.code, -32603);
  assert.match(r.got[0].error.message, /502/);
});

test("a bad key's message names the account page once, not twice", async () => {
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, { WIKIVECTORS_KEY: "wv_live_bad2" });
  const text = r.got[0].result.content[0].text;
  assert.equal(text.split("wikivectors.com/account").length - 1, 1, text);
  assert.match(text, /That API key is not valid\./);
});

test("a refused connection says why, not just \"fetch failed\"", async () => {
  // A high closed port: Node's fetch refuses low ports like 1 as a "bad port".
  const r = await run([JSON.stringify({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, { WIKIVECTORS_BASE_URL: "http://127.0.0.1:59998" });
  const m = r.got[0].error.message;
  assert.equal(r.got[0].id, 4);
  assert.doesNotMatch(m, /fetch failed/);
  assert.match(m, /refused/i);
  assert.match(m, /internet|proxy|firewall/);
});

test("a line that is not JSON gets a parse error", async () => {
  const r = await run(["not json"], 1);
  assert.equal(r.got[0].id, null);
  assert.equal(r.got[0].error.code, -32700);
});

test("--help prints usage on stderr and exits", async () => {
  const child = spawn(process.execPath, [BIN, "--help"]);
  let err = "", out = "";
  child.stderr.on("data", (d) => (err += d));
  child.stdout.on("data", (d) => (out += d));
  const code = await new Promise((r) => child.on("close", r));
  assert.equal(code, 0);
  assert.equal(out, "");
  assert.match(err, /npx -y wikivectors/);
});

// The Python CLI is also called "wikivectors", so people type `npx wikivectors search Tokyo`.
// The launcher must say what it is instead of sitting silent. In a terminal (a person) it
// stops with exit 2; inside an app (piped stdin) it notes it on stderr and keeps serving.
function runArgs(args, env = {}, input = null) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, WIKIVECTORS_BASE_URL: base, ...env } });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const t = setTimeout(() => child.kill(), 5000);
    child.on("close", (code) => { clearTimeout(t); resolve({ code, out, err }); });
    if (input) child.stdin.write(input + "\n");
    child.stdin.end();
  });
}

test("an unknown command word in a terminal explains the CLI and MCP options", async () => {
  const r = await runArgs(["bogus", "Tokyo"], { WIKIVECTORS_ASSUME_TTY: "1" });
  assert.equal(r.code, 2);
  assert.equal(r.out, "");
  assert.match(r.err, /Unknown command "bogus"/);
  assert.match(r.err, /answer/);
  assert.match(r.err, /check/);
  assert.match(r.err, /page/);
  assert.match(r.err, /facts/);
  assert.match(r.err, /tables/);
  assert.match(r.err, /identify/);
  assert.match(r.err, /similar/);
  assert.match(r.err, /changes/);
  assert.match(r.err, /titles/);
  assert.match(r.err, /watches/);
  assert.match(r.err, /get-key/);
  assert.match(r.err, /mcp/);
  assert.match(r.err, /--help/);
});

test("a command word inside an app is noted on stderr and the server still answers", async () => {
  const r = await runArgs(["bogus"], { WIKIVECTORS_KEY: "wv_live_test" },
    JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }));
  assert.equal(r.code, 0);
  assert.equal(JSON.parse(r.out.trim()).id, 7);
  assert.match(r.err, /ignored/);
});

test("plain npx wikivectors in a terminal prints a one-line hint on stderr, nothing on stdout", async () => {
  const r = await runArgs([], { WIKIVECTORS_ASSUME_TTY: "1" });
  assert.equal(r.code, 0);
  assert.equal(r.out, "");
  assert.match(r.err, /waiting for an MCP app/i);
  assert.match(r.err, /--help/);
});

test("inside an app with no words, stderr stays empty", async () => {
  const r = await runArgs([], { WIKIVECTORS_KEY: "wv_live_test" },
    JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/list" }));
  assert.equal(r.err, "");
  assert.equal(JSON.parse(r.out.trim()).id, 8);
});

test("tracks negotiated MCP 2026-07-28 protocolVersion across pipelined calls and sends Streamable HTTP Accept", async () => {
  seen = [];
  const r = await run([
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2026-07-28" } }),
    JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } }),
  ], 2, { WIKIVECTORS_KEY: "wv_live_test" });
  assert.equal(r.code, 0);
  assert.equal(seen.length, 3);
  assert.match(seen[0].accept, /application\/json/);
  assert.match(seen[0].accept, /text\/event-stream/);
  assert.equal(seen[1].proto, "2026-07-28", "notifications/initialized must carry negotiated MCP-Protocol-Version");
  assert.equal(seen[2].proto, "2026-07-28", "tools/call must wait for initialize and carry MCP-Protocol-Version");
});

test("supports server/discover and preserves JSON-RPC error codes like -32022 on HTTP 400", async () => {
  seen = [];
  const r = await run([
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28" } } }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2099-01-01" } } }),
  ], 2, { WIKIVECTORS_KEY: "wv_live_test" });
  assert.equal(r.code, 0);
  const byId = Object.fromEntries(r.got.map((m) => [m.id, m]));
  assert.deepEqual(byId[1].result.supportedVersions, ["2026-07-28", "2025-11-25"]);
  assert.equal(seen[0].proto, "2026-07-28");
  assert.equal(byId[2].error.code, -32022, "must preserve server JSON-RPC error code on HTTP 400");
});

test("mcp launcher reads WIKIVECTORS_API_KEY fallback, prefers WIKIVECTORS_KEY, and names the used env var on 401", async () => {
  seen = [];
  let r = await run([JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, {
    WIKIVECTORS_API_KEY: ' "Bearer wv_live_alias" ',
  });
  assert.deepEqual(r.got[0].result, { echo: "tools/call" });
  assert.equal(seen[0].auth, "Bearer wv_live_alias");
  assert.equal(seen[0].keyless, undefined);

  seen = [];
  r = await run([JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, {
    WIKIVECTORS_KEY: "wv_live_primary",
    WIKIVECTORS_API_KEY: "wv_live_alias",
  });
  assert.equal(seen[0].auth, "Bearer wv_live_primary");

  r = await run([JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_wikipedia", arguments: { query: "x" } } })], 1, {
    WIKIVECTORS_API_KEY: "wv_live_bad",
  });
  assert.equal(r.got[0].result.isError, true);
  assert.match(r.got[0].result.content[0].text, /key in WIKIVECTORS_API_KEY was not accepted/);
  assert.match(r.got[0].result.content[0].text, /Remove WIKIVECTORS_API_KEY/);
});
