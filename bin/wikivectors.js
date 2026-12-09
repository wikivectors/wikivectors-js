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

// Clean the slips of pasting a key into an app's settings: quotes kept from
// a .env or JSON file, and "Bearer " (we add our own).
const unquote = (v) => {
  v = v.trim();
  return v.length >= 2 && (v[0] === '"' || v[0] === "'") && v.at(-1) === v[0] ? v.slice(1, -1).trim() : v;
};
const key = unquote(unquote(process.env.WIKIVECTORS_KEY || "").replace(/^bearer\s+/i, ""));
const url = (process.env.WIKIVECTORS_BASE_URL || "https://wikivectors.com").replace(/\/+$/, "") + "/mcp";
// A 401 only comes back when a key was sent (no key = free tries), so the
// key in WIKIVECTORS_KEY is the problem. Never echo the key itself.
// Keep the server's reason but drop its own "make a key at ..." line: ours says it.
const cleanWhy = (why) => (why || "").replace(/\s*Check or make a key at \S+/i, "").trim();
const badKey = (raw, why = cleanWhy(raw)) =>
  "The key in WIKIVECTORS_KEY was not accepted" + (why ? ": " + why.replace(/[.!]?$/, ".") : ".") +
  (key.startsWith("wv_live_") ? "" : " It does not start with wv_live_, so it may be another service's key.") +
  " Copy your key again from https://wikivectors.com/account (free key, 1,000 searches a month) into this MCP server's env in your app's settings," +
  " or call the get_key tool with your email to get one by email. Remove WIKIVECTORS_KEY to use free tries (search and page lookup, 20 an hour).";

// Node's fetch says only "fetch failed"; the real reason is in e.cause.
const NET = {
  ECONNREFUSED: "the connection was refused",
  ENOTFOUND: "the name could not be looked up (DNS)",
  EAI_AGAIN: "the name could not be looked up (DNS)",
  ECONNRESET: "the connection was cut",
  ETIMEDOUT: "the connection timed out",
  UND_ERR_CONNECT_TIMEOUT: "the connection timed out",
  CERT_HAS_EXPIRED: "the TLS certificate check failed",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "the TLS certificate check failed (a proxy may be in the way)",
  SELF_SIGNED_CERT_IN_CHAIN: "the TLS certificate check failed (a proxy may be in the way)",
};
const netWhy = (e) => {
  if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "no answer in 120 seconds. Try again in a minute.";
  const c = e && e.cause;
  const code = c && (c.code || (c.errors && c.errors[0] && c.errors[0].code));
  const what = NET[code] || (code ? code : (c && c.message) || (e && e.message) || "unknown error");
  return what + ". Check this computer's internet connection, proxy or firewall, then try again. Status: https://wikivectors.com/health";
};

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
    let body;
    try { body = JSON.parse(text); } catch { body = undefined; }
    if (res.status === 401) {
      const why = body && body.error && typeof body.error.message === "string" ? body.error.message : "";
      return send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: badKey(why) }] } });
    }
    if (res.ok && body && body.jsonrpc) return send(body);
    const why = (body && body.error && body.error.message) || text.slice(0, 200) || res.statusText;
    fail(id, -32603, `WikiVectors answered ${res.status}: ${why}`);
  } catch (e) {
    if (msg.id !== undefined) fail(id, -32603, `Could not reach ${url}: ${netWhy(e)}`);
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
