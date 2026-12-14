#!/usr/bin/env node
// WikiVectors MCP server over stdio, for apps that start a local command
// (Claude Desktop, Cursor, Cline, Windsurf, Zed...). Each JSON-RPC line from
// stdin goes to the hosted server at https://wikivectors.com/mcp with your key,
// and its answer goes back on stdout. No dependencies.
//
//   WIKIVECTORS_KEY=wv_live_... npx -y wikivectors
//
// With no key it still works: search_wikipedia and get_pages run as free
// tries (500 an hour), and each answer says how to get a free key.
import { createInterface } from "node:readline";
import { VERSION, _netReason } from "../src/index.js";

const HELP = `WikiVectors MCP server (stdio). Fresh English Wikipedia for AI apps.

  WIKIVECTORS_KEY=wv_live_... npx -y wikivectors

Add it to your MCP app as a command: npx, args ["-y", "wikivectors"],
env WIKIVECTORS_KEY. With no key, search and page lookup still work as
free tries (500 an hour). Free key: https://wikivectors.com/account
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

// The Python CLI is also called "wikivectors", so people type `npx wikivectors search Tokyo`.
// This command is the MCP server and takes no words. A person at a terminal gets told so
// and how to search there; an app (stdin piped) gets a note on stderr and is still served.
const atTerminal = Boolean(process.stdin.isTTY) || process.env.WIKIVECTORS_ASSUME_TTY === "1";
const words = process.argv.slice(2).filter((a) => !a.startsWith("-"));
if (words.length) {
  const CLI = ["search", "answer", "page", "facts", "tables"];
  const cmd = CLI.includes(words[0]) ? words[0] : "search";
  const rest = CLI.includes(words[0]) ? words.slice(1) : words;
  const q = rest.join(" ").replace(/"/g, "") || "Tokyo";
  const tip =
    "npx wikivectors is the WikiVectors MCP server for apps (Claude Desktop, Cursor...); it takes no command words.\n" +
    "To use WikiVectors from a terminal:\n" +
    `  pip install wikivectors && wikivectors ${cmd} "${q}"\n` +
    "Set up the MCP server in an app: npx wikivectors --help or https://wikivectors.com/docs/mcp\n";
  if (atTerminal) {
    process.stderr.write(tip);
    process.exit(2);
  }
  process.stderr.write(`wikivectors MCP server: ignored the words "${words.join(" ")}" (it takes none). Serving MCP on stdin.\n`);
} else if (atTerminal) {
  process.stderr.write("WikiVectors MCP server: waiting for an MCP app on stdin (Ctrl+C to quit). Setup: npx wikivectors --help\n");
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
  " or call the get_key tool with your email to get one by email. Remove WIKIVECTORS_KEY to use free tries (search and page lookup, 500 an hour).";

const netWhy = (e) => {
  if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "no answer in 120 seconds. Try again in a minute.";
  return _netReason(e) + ". Check this computer's internet connection, proxy or firewall, then try again. Status: https://wikivectors.com/health";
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
