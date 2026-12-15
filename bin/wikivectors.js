#!/usr/bin/env node
// WikiVectors CLI & stdio MCP server. Zero dependencies.
//
//   npx wikivectors init                       # configure installed AI tools (OAuth MCP)
//   npx wikivectors search "question 1" ...    # pipe-friendly search (up to 5 in parallel)
//   WIKIVECTORS_KEY=wv_live_... npx -y wikivectors  # stdio MCP server for apps
//
// With no key, search_wikipedia and get_pages still run as free tries (500 an hour).
import { createInterface } from "node:readline";
import { VERSION, _cleanApiKey, _netReason } from "../src/index.js";
import { runInit } from "../src/init.js";
import { runCliSearch } from "../src/cli-search.js";

const HELP = `WikiVectors CLI and MCP server (stdio). Fresh English Wikipedia for AI apps.

  npx wikivectors init
  npx wikivectors search "who won the 2026 FIFA World Cup"
  WIKIVECTORS_KEY=wv_live_... npx -y wikivectors

Commands:
  init      Auto-detect installed AI tools (Claude Code, Claude Desktop, Cursor,
            VS Code, Codex, Gemini CLI, OpenCode, Pi, Copilot CLI, OpenClaw,
            Hermes, Windsurf, Kiro, LM Studio) and add WikiVectors MCP
            non-destructively (OAuth by default).
  search    Search current English Wikipedia from your terminal (up to 5 queries
            in parallel; clean plain text when piped, or --json).
  (none)    Run the stdio MCP server for apps that start a local command:
            npx, args ["-y", "wikivectors"], env WIKIVECTORS_KEY.

With no key, search and page lookup still work as free tries (500 an hour).
Free key: https://wikivectors.com/account
Docs: https://wikivectors.com/docs/mcp
`;

const argv = process.argv.slice(2);
if (argv[0] === "init") {
  process.exit(runInit(argv.slice(1)));
}
if (argv[0] === "search") {
  const code = await runCliSearch(argv.slice(1));
  process.exit(code);
}
if (argv.includes("--help") || argv.includes("-h")) {
  process.stderr.write(HELP);
  process.exit(0);
}
if (argv.includes("--version")) {
  process.stderr.write(VERSION + "\n");
  process.exit(0);
}

// The Python CLI is also called "wikivectors" (with answer/page/facts/tables).
// With unknown command words: a person at a terminal gets told how to run it;
// an app (stdin piped) gets a note on stderr and is still served over stdio MCP.
const atTerminal = Boolean(process.stdin.isTTY) || process.env.WIKIVECTORS_ASSUME_TTY === "1";
const words = argv.filter((a) => !a.startsWith("-"));
if (words.length) {
  const CLI = ["answer", "page", "facts", "tables"];
  const cmd = CLI.includes(words[0]) ? words[0] : "search";
  const rest = CLI.includes(words[0]) ? words.slice(1) : words;
  const q = rest.join(" ").replace(/"/g, "") || "Tokyo";
  const tip =
    "npx wikivectors runs the WikiVectors MCP server (no words), `npx wikivectors init`, or `npx wikivectors search`.\n" +
    "For answer/page/facts/tables from a terminal:\n" +
    `  pip install wikivectors && wikivectors ${cmd} "${q}"\n` +
    "Set up MCP in your tools: npx wikivectors init (or npx wikivectors --help)\n";
  if (atTerminal) {
    process.stderr.write(tip);
    process.exit(2);
  }
  process.stderr.write(`wikivectors MCP server: ignored the words "${words.join(" ")}" (it takes none). Serving MCP on stdin.\n`);
} else if (atTerminal) {
  process.stderr.write("WikiVectors MCP server: waiting for an MCP app on stdin (Ctrl+C to quit). Setup: npx wikivectors init or npx wikivectors --help\n");
}

// Clean the slips of pasting a key into an app's settings: quotes kept from
// a .env or JSON file, and "Bearer " (we add our own).
const primaryKey = _cleanApiKey(process.env.WIKIVECTORS_KEY);
const aliasKey = primaryKey ? "" : _cleanApiKey(process.env.WIKIVECTORS_API_KEY);
const key = primaryKey || aliasKey;
const keyEnv = primaryKey ? "WIKIVECTORS_KEY" : "WIKIVECTORS_API_KEY";
const url = (process.env.WIKIVECTORS_BASE_URL || "https://wikivectors.com").replace(/\/+$/, "") + "/mcp";
// A 401 only comes back when a key was sent (no key = free tries), so the
// key in WIKIVECTORS_KEY / WIKIVECTORS_API_KEY is the problem. Never echo the key itself.
// Keep the server's reason but drop its own "make a key at ..." line: ours says it.
const cleanWhy = (why) => (why || "").replace(/\s*Check or make a key at \S+/i, "").trim();
const badKey = (raw, why = cleanWhy(raw)) =>
  `The key in ${keyEnv} was not accepted` + (why ? ": " + why.replace(/[.!]?$/, ".") : ".") +
  (key.startsWith("wv_live_") ? "" : " It does not start with wv_live_, so it may be another service's key.") +
  " Copy your key again from https://wikivectors.com/account (free key, 1,000 searches a month) into this MCP server's env in your app's settings," +
  ` or call the get_key tool with your email to get one by email. Remove ${keyEnv} to use free tries (search and page lookup, 500 an hour).`;

const netWhy = (e) => {
  if (e && (e.name === "TimeoutError" || e.name === "AbortError")) return "no answer in 120 seconds. Try again in a minute.";
  return _netReason(e) + ". Check this computer's internet connection, proxy or firewall, then try again. Status: https://wikivectors.com/health";
};

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\n");
const fail = (id, code, message) => send({ jsonrpc: "2.0", id, error: { code, message } });

let protocolVersion = "";
let initPending = Promise.resolve();

function metaProto(msg) {
  const v = msg && msg.params && msg.params._meta && msg.params._meta["io.modelcontextprotocol/protocolVersion"];
  return typeof v === "string" ? v.trim() : "";
}

async function forward(line, parsed) {
  let msg = parsed;
  if (!msg) {
    try { msg = JSON.parse(line); } catch { return fail(null, -32700, "Expected one JSON-RPC 2.0 message per line."); }
  }
  const id = msg && msg.id !== undefined ? msg.id : null;
  if (msg.method !== "initialize" && msg.method !== "server/discover") {
    await initPending;
  }
  try {
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": `wikivectors-mcp/${VERSION}`,
    };
    const proto = metaProto(msg) || (msg.method !== "initialize" ? protocolVersion : "");
    if (proto) headers["MCP-Protocol-Version"] = proto;
    if (key) headers.Authorization = `Bearer ${key}`;
    else headers["X-WikiVectors-Keyless"] = "1"; // free tries: search and pages, try box cap
    const res = await fetch(url, { method: "POST", headers, body: line, signal: AbortSignal.timeout(120000) });
    const text = await res.text();
    let body;
    try { body = JSON.parse(text); } catch { body = undefined; }
    if (msg.method === "initialize" && res.ok) {
      const hdrProto = (res.headers.get("mcp-protocol-version") || "").trim();
      const bodyProto = body && body.result && typeof body.result.protocolVersion === "string" ? body.result.protocolVersion.trim() : "";
      if (hdrProto || bodyProto) protocolVersion = hdrProto || bodyProto;
    }
    if (msg.id === undefined) return; // a notification: nothing to answer
    if (res.status === 401) {
      const why = body && body.error && typeof body.error.message === "string" ? body.error.message : "";
      return send({ jsonrpc: "2.0", id, result: { isError: true, content: [{ type: "text", text: badKey(why) }] } });
    }
    if (body && body.jsonrpc === "2.0" && (body.result !== undefined || body.error !== undefined)) return send(body);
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
    let parsed;
    try { parsed = JSON.parse(line); } catch { parsed = undefined; }
    const p = forward(line, parsed).finally(() => pending.delete(p));
    if (parsed && parsed.method === "initialize") initPending = p.catch(() => {});
    pending.add(p);
  })
  .on("close", async () => {
    await Promise.all(pending);
    process.exit(0);
  });
