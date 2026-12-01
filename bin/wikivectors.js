#!/usr/bin/env node
// WikiVectors MCP server over stdio, for apps that start a local command
// (Claude Desktop, Cursor, Cline, Windsurf, Zed...). Each JSON-RPC line from
// stdin goes to the hosted server at https://wikivectors.com/mcp with your key,
// and its answer goes back on stdout. No dependencies.
//
//   WIKIVECTORS_KEY=wv_live_... npx -y wikivectors
//
// With no key it still works: search_wikipedia and get_pages run as free
// tries (the home page try box's cap, 20 an hour), and each answer says how
// to get a free key.
import { createInterface } from "node:readline";
import { VERSION } from "../src/index.js";

const HELP = `WikiVectors MCP server (stdio). Fresh English Wikipedia for AI apps.

  WIKIVECTORS_KEY=wv_live_... npx -y wikivectors

Add it to your MCP app as a command: npx, args ["-y", "wikivectors"],
env WIKIVECTORS_KEY. With no key, search and page lookup still work as
free tries (20 an hour). Free key: https://wikivectors.com/account
Docs: https://wikivectors.com/docs/mcp
`;

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  process.stderr.write(HELP);
  process.exit(0);
}
if (process.argv.includes("--version")) {
  process.stderr.write(VERSION + "\n");
  process.exit(0);
}

const key = (process.env.WIKIVECTORS_KEY || "").trim();
const url = (process.env.WIKIVECTORS_BASE_URL || "https://wikivectors.com").replace(/\/+$/, "") + "/mcp";
const NO_KEY =
  "This needs a valid WikiVectors key. Add WIKIVECTORS_KEY to this MCP server's env in your app's settings " +
  "(free key, 1,000 searches a month: https://wikivectors.com/account), or call the get_key tool with your email to get one by email.";

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

async function forward(line) {
  let msg;
  try { msg = JSON.parse(line); } catch { return fail(null, -32700, "Expected one JSON-RPC 2.0 message per line."); }
  const id = msg && msg.id !== undefined ? msg.id : null;
  try {
    const headers = { "Content-Type": "application/json", Accept: "application/json", "User-Agent": `wikivectors-mcp/${VERSION}` };
    if (key) headers.Authorization = `Bearer ${key}`;
    else headers["X-WikiVectors-Keyless"] = "1"; // free tries: search and pages, try box cap
    const res = await fetch(url, { method: "POST", headers, body: line, signal: AbortSignal.timeout(120000) });
    const text = await res.text();
    if (msg.id === undefined) return; // a notification: nothing to answer
    if (res.status === 401) {
      return send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: NO_KEY }] } });
    }
    let body;
    try { body = JSON.parse(text); } catch { body = undefined; }
    if (res.ok && body && body.jsonrpc) return send(body);
    const why = (body && body.error && body.error.message) || text.slice(0, 200) || res.statusText;
    fail(id, -32603, `WikiVectors answered ${res.status}: ${why}`);
  } catch (e) {
    if (msg.id !== undefined) fail(id, -32603, `Could not reach ${url}: ${e.message}`);
  }
}

const pending = new Set();
createInterface({ input: process.stdin, terminal: false })
  .on("line", (line) => {
    if (!line.trim()) return;
    const p = forward(line).finally(() => pending.delete(p));
    pending.add(p);
  })
  .on("close", async () => {
    await Promise.all(pending);
    process.exit(0);
  });
