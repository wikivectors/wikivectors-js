#!/usr/bin/env node
// WikiVectors CLI & stdio MCP server. Zero dependencies.
//
//   npx wikivectors init                       # configure installed AI tools (OAuth MCP)
//   npx wikivectors search "question 1" ...    # pipe-friendly search (up to 5 in parallel)
//   npx wikivectors answer "question"          # short cited answer (needs WIKIVECTORS_KEY)
//   npx wikivectors check "claim 1" ...        # batch fact-check 1-10 claims (needs WIKIVECTORS_KEY)
//   npx wikivectors page "Ada Lovelace"        # opening paragraph (--full / --as-of with key)
//   npx wikivectors facts Tokyo                # infobox facts (needs WIKIVECTORS_KEY)
//   npx wikivectors tables Tokyo               # data tables or --csv (needs WIKIVECTORS_KEY)
//   npx wikivectors identify "Michael Jordan"  # disambiguate a name (needs WIKIVECTORS_KEY)
//   npx wikivectors similar "Ada Lovelace"     # pages like a page or passage (needs WIKIVECTORS_KEY)
//   npx wikivectors changes --prefix "2026 in" # recent Wikipedia edits (needs WIKIVECTORS_KEY)
//   npx wikivectors titles "2026 in "          # list page titles by prefix/pattern (needs WIKIVECTORS_KEY)
//   npx wikivectors watches                    # list, add, or delete page change watches (needs WIKIVECTORS_KEY)
//   npx wikivectors get-key you@example.com    # request an API key via email approval (no key needed)
//   WIKIVECTORS_KEY=wv_live_... npx -y wikivectors [mcp]  # stdio MCP server for apps
//
// With no key, search and page still run as free tries (500 an hour).
import { createInterface } from "node:readline";
import { VERSION, _cleanApiKey, _netReason } from "../src/index.js";
import { runInit } from "../src/init.js";
import { runCliCommand } from "../src/cli.js";

const HELP = `WikiVectors CLI and MCP server (stdio). Fresh English Wikipedia for AI apps.

  npx wikivectors init
  npx wikivectors search "who won the 2026 FIFA World Cup"
  npx wikivectors answer "who designed the Eiffel Tower"
  npx wikivectors check "Ada Lovelace was born in 1815"
  npx wikivectors page "Ada Lovelace"
  npx wikivectors facts Tokyo
  npx wikivectors tables "List of tallest buildings"
  npx wikivectors identify "Michael Jordan" --hint "professor"
  npx wikivectors similar "Ada Lovelace"
  npx wikivectors changes --prefix "2026 in "
  npx wikivectors titles "2026 in "
  npx wikivectors watches
  npx wikivectors get-key ada@example.com
  WIKIVECTORS_KEY=wv_live_... npx -y wikivectors mcp

Commands:
  init      Auto-detect installed AI tools (Claude Code, Claude Desktop, Cursor,
            VS Code, Codex, Gemini CLI, OpenCode, Pi, Copilot CLI, OpenClaw,
            Hermes, Windsurf, Kiro, Goose, Zed, Cline, LM Studio) and add
            WikiVectors MCP non-destructively (OAuth by default).
  search    Search current English Wikipedia from your terminal (up to 5 queries
            in parallel; clean plain text when piped, or --json).
  answer    Get a short cited answer from current Wikipedia (needs a key).
  check     Fact-check 1-10 claims against Wikipedia in parallel (needs a key).
  page      Look up a Wikipedia page by title (--full or --as-of with a key).
  facts     Get a page's infobox as structured facts (needs a key).
  tables    Get a page's data tables as columns and rows or --csv (needs a key).
  identify  Resolve which Wikipedia page a name means (needs a key).
  similar   Find Wikipedia pages most like a page or passage (needs a key).
  changes   List recent Wikipedia edits applied to our index (needs a key).
  titles    List Wikipedia page titles by prefix or * pattern (needs a key).
  watches   List, add, or delete page change webhook watches (needs a key).
  get-key   Request a free API key by email approval without a browser.
  mcp       Run the stdio MCP server (same as running with no command):
            npx, args ["-y", "wikivectors"], env WIKIVECTORS_KEY.

With no key, search and page lookup still work as free tries (500 an hour).
Free key: https://wikivectors.com/account
Docs: https://wikivectors.com/docs/mcp
`;

const MCP_HELP = `WikiVectors stdio MCP server (Node.js, zero dependencies).

  npx -y wikivectors mcp
  npx -y wikivectors mcp --key <key>
  npx -y wikivectors

Options:
  --key <key>   API key (default: WIKIVECTORS_KEY, or WIKIVECTORS_API_KEY)
  -h, --help    Show this help

Reads JSON-RPC 2.0 lines on stdin and forwards them to https://wikivectors.com/mcp.
With no key, search_wikipedia and get_pages still work as free tries (500 an hour).
Free key (1,000 searches/month): https://wikivectors.com/account
Docs: https://wikivectors.com/docs/mcp
`;

const CLI_COMMANDS = new Set(["search", "answer", "check", "page", "facts", "tables", "identify", "similar", "changes", "titles", "watches", "get-key"]);
const ALL_COMMANDS = new Set(["init", "mcp", ...CLI_COMMANDS]);

const rawArgv = process.argv.slice(2);
const front = [];
const rest = [...rawArgv];
while (rest.length) {
  const a = rest[0];
  if (a === "--json" || a === "--quiet" || a.startsWith("--key=")) {
    front.push(rest.shift());
  } else if (a === "--key" && rest.length > 1) {
    front.push(rest.shift(), rest.shift());
  } else {
    break;
  }
}

let cmd = "";
let argv = rawArgv;
if (rest.length && ALL_COMMANDS.has(rest[0])) {
  cmd = rest.shift();
  argv = [...front, ...rest];
}

if (cmd === "init") {
  process.exit(runInit(argv));
}
if (CLI_COMMANDS.has(cmd)) {
  const code = await runCliCommand(cmd, argv);
  process.exit(code);
}

let mcpFlagKey = "";
let mcpExtraWords = [];
if (cmd === "mcp") {
  let showHelp = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") {
      showHelp = true;
    } else if (a === "--key" && i + 1 < argv.length) {
      mcpFlagKey = argv[++i];
    } else if (a.startsWith("--key=")) {
      mcpFlagKey = a.slice(a.indexOf("=") + 1);
    } else if (a !== "--" && !a.startsWith("-")) {
      mcpExtraWords.push(a);
    }
  }
  if (showHelp) {
    process.stdout.write(MCP_HELP);
    process.exit(0);
  }
} else {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stderr.write(HELP);
    process.exit(0);
  }
  if (argv.includes("--version")) {
    process.stderr.write(VERSION + "\n");
    process.exit(0);
  }
}

const atTerminal = Boolean(process.stdin.isTTY) || process.env.WIKIVECTORS_ASSUME_TTY === "1";
if (cmd === "mcp") {
  if (mcpExtraWords.length) {
    process.stderr.write(`wikivectors mcp: ignored the words "${mcpExtraWords.join(" ")}" (it takes none). Serving MCP on stdin.\n`);
  } else if (atTerminal) {
    process.stderr.write("WikiVectors MCP server: waiting for an MCP app on stdin (Ctrl+C to quit). Setup: npx wikivectors init or npx wikivectors mcp --help\n");
  }
} else {
  const words = argv.filter((a) => !a.startsWith("-"));
  if (words.length) {
    const tip =
      `Unknown command "${words[0]}".\n` +
      "Available commands: init, search, answer, check, page, facts, tables, identify, similar, changes, titles, watches, get-key, mcp.\n" +
      "See `npx wikivectors --help` for examples.\n";
    if (atTerminal) {
      process.stderr.write(tip);
      process.exit(2);
    }
    process.stderr.write(`wikivectors MCP server: ignored the words "${words.join(" ")}" (it takes none). Serving MCP on stdin.\n`);
  } else if (atTerminal) {
    process.stderr.write("WikiVectors MCP server: waiting for an MCP app on stdin (Ctrl+C to quit). Setup: npx wikivectors init or npx wikivectors --help\n");
  }
}

// Clean the slips of pasting a key into an app's settings: quotes kept from
// a .env or JSON file, and "Bearer " (we add our own).
const flagKeyClean = _cleanApiKey(mcpFlagKey);
const primaryKey = flagKeyClean ? "" : _cleanApiKey(process.env.WIKIVECTORS_KEY);
const aliasKey = flagKeyClean || primaryKey ? "" : _cleanApiKey(process.env.WIKIVECTORS_API_KEY);
const key = flagKeyClean || primaryKey || aliasKey;
const keyEnv = flagKeyClean ? "--key" : primaryKey ? "WIKIVECTORS_KEY" : "WIKIVECTORS_API_KEY";
const url = (process.env.WIKIVECTORS_BASE_URL || "https://wikivectors.com").replace(/\/+$/, "") + "/mcp";
// A 401 only comes back when a key was sent (no key = free tries), so the
// key in --key / WIKIVECTORS_KEY / WIKIVECTORS_API_KEY is the problem. Never echo the key itself.
// Keep the server's reason but drop its own "make a key at ..." line: ours says it.
const cleanWhy = (why) => (why || "").replace(/\s*Check or make a key at \S+/i, "").trim();
const keyOrigin = keyEnv === "--key" ? "The --key flag" : `The key in ${keyEnv}`;
const removeHint = keyEnv === "--key" ? "Omit --key" : `Remove ${keyEnv}`;
const badKey = (raw, why = cleanWhy(raw)) =>
  `${keyOrigin} was not accepted` + (why ? ": " + why.replace(/[.!]?$/, ".") : ".") +
  (key.startsWith("wv_live_") ? "" : " It does not start with wv_live_, so it may be another service's key.") +
  " Copy your key again from https://wikivectors.com/account (free key, 1,000 searches a month) into this MCP server's env in your app's settings," +
  ` or call the get_key tool with your email to get one by email. ${removeHint} to use free tries (search and page lookup, 500 an hour).`;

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
