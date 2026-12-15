// Pipe-friendly CLI search (`npx wikivectors search "q1" ["q2" ...]`).
// Runs up to 5 queries in parallel, works with WIKIVECTORS_KEY or keyless free tries,
// and prints clean plain text with zero ANSI escapes or box-drawing clutter.
import { DEFAULT_BASE_URL, VERSION, WikiVectors, WikiVectorsError, _cleanApiKey, _envKey, _netReason } from "./index.js";

const MAX_QUERIES = 5;
const GET_KEY = "Get a free key (1,000 searches a month) at https://wikivectors.com/account, then set WIKIVECTORS_KEY.";
const NO_KEY_NOTE = `(No key: free tries, 500 an hour. ${GET_KEY})`;

const SEARCH_HELP = `Search current English Wikipedia from your terminal (up to 5 queries in parallel).

  npx wikivectors search "who won the 2026 FIFA World Cup"
  npx wikivectors search "who invented Python" "when was Ada Lovelace born"
  npx wikivectors search -q "Tokyo" -q "Paris" -n 3

Options:
  -q, --query <text>       Add a query (repeatable, up to 5)
  -n, --limit <N>          Paragraphs per query (1-20; 5 without a key)
  --max-age-days <N>       Only pages edited in the last N days
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

With no key, search works as free tries (500/hour). ${GET_KEY}
`;

function parseSearchArgs(argv) {
  const opts = { queries: [], words: [], limit: undefined, maxAgeDays: undefined, key: "", json: false, quiet: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") { opts.help = true; continue; }
    if (a === "--json") { opts.json = true; continue; }
    if (a === "--quiet") { opts.quiet = true; continue; }
    if (a === "-q" || a === "--query" || a.startsWith("--query=")) {
      const val = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      if (!val || !val.trim()) throw new Error("--query requires a search string.");
      opts.queries.push(val.trim());
      continue;
    }
    if (a === "-n" || a === "--limit" || a.startsWith("--limit=")) {
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid --limit value "${raw}".`);
      opts.limit = n;
      continue;
    }
    if (a === "--max-age-days" || a.startsWith("--max-age-days=")) {
      const raw = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid --max-age-days value "${raw}".`);
      opts.maxAgeDays = n;
      continue;
    }
    if (a === "--key" || a.startsWith("--key=")) {
      const val = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--key requires an API key.");
      opts.key = val.trim();
      continue;
    }
    if (a.startsWith("-")) {
      throw new Error(`Unknown option "${a}". See \`npx wikivectors search --help\`.`);
    }
    opts.words.push(a);
  }
  return opts;
}

function resolveQueries(opts) {
  const out = [...opts.queries];
  if (opts.words.length) {
    if (opts.queries.length === 0 && opts.words.length >= 2 && opts.words.every((w) => /\s/.test(w.trim()))) {
      for (const w of opts.words) out.push(w.trim());
    } else {
      const joined = opts.words.join(" ").trim();
      if (joined) out.push(joined);
    }
  }
  return out.filter(Boolean);
}

async function keylessSearch(base, query, { limit, maxAgeDays }) {
  const args = { query };
  if (limit !== undefined) args.limit = limit;
  if (maxAgeDays !== undefined) args.max_age_days = maxAgeDays;
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-WikiVectors-Keyless": "1",
      "User-Agent": `wikivectors-js/${VERSION}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_wikipedia", arguments: args } }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json();
  if (body?.error) throw new WikiVectorsError(400, "mcp_error", body.error.message || "The call failed.");
  const result = body?.result || {};
  if (result.isError || !result.structuredContent) {
    const msg = (result.content || []).map((c) => c.text || "").join(" ").trim() || "The call failed.";
    throw new WikiVectorsError(msg.includes("free tries") ? 429 : 400, "keyless", msg);
  }
  return result.structuredContent.results || [];
}

function formatWhere(x) {
  let s = x.title || "";
  if (x.description) s += ` (${x.description})`;
  if (x.section) s += ` › ${x.section}`;
  return s;
}

function formatSource(x) {
  const link = x.permalink || x.url || "";
  const notes = [];
  if (x.revised_at) notes.push(`edited ${String(x.revised_at).slice(0, 10)}`);
  if (x.license) notes.push(x.license);
  return notes.length ? `${link} (${notes.join(", ")})` : link;
}

function formatResults(results) {
  if (!results.length) return "No paragraphs found.";
  return results
    .map((x, i) => `[${i + 1}] ${formatWhere(x)}\n${x.text || ""}\n${formatSource(x)}`)
    .join("\n\n");
}

export async function runCliSearch(argv, { env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  let opts;
  try {
    opts = parseSearchArgs(argv);
  } catch (e) {
    stderr.write(`wikivectors search: ${e.message}\n`);
    return 2;
  }
  if (opts.help) {
    stdout.write(SEARCH_HELP);
    return 0;
  }
  const queries = resolveQueries(opts);
  if (!queries.length) {
    stderr.write('wikivectors search: say what to look for, e.g. npx wikivectors search "who designed the Eiffel Tower"\n');
    return 2;
  }
  if (queries.length > MAX_QUERIES) {
    stderr.write(`wikivectors search: at most ${MAX_QUERIES} queries at once (got ${queries.length}).\n`);
    return 2;
  }

  const key = _cleanApiKey(opts.key) || _envKey(env);
  const base = (env.WIKIVECTORS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const searchOpts = {};
  if (opts.limit !== undefined) searchOpts.limit = opts.limit;
  if (opts.maxAgeDays !== undefined) searchOpts.maxAgeDays = opts.maxAgeDays;

  let batches;
  try {
    const wv = key ? new WikiVectors({ apiKey: key, baseUrl: base }) : null;
    batches = await Promise.all(
      queries.map(async (q) => ({
        query: q,
        results: wv ? await wv.search(q, searchOpts) : await keylessSearch(base, q, searchOpts),
      }))
    );
  } catch (e) {
    if (e instanceof WikiVectorsError) {
      stderr.write(`wikivectors: ${e.detail || e.message}\n`);
    } else {
      stderr.write(`wikivectors: could not reach ${base}: ${_netReason(e)}\n`);
    }
    return 1;
  }

  if (opts.json) {
    const payload = batches.length === 1 ? batches[0].results : batches;
    stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } else if (batches.length === 1) {
    stdout.write(formatResults(batches[0].results) + "\n");
  } else {
    stdout.write(
      batches.map((b) => `## ${b.query}\n${formatResults(b.results)}`).join("\n\n") + "\n"
    );
  }

  if (!key && !opts.quiet && stdout.isTTY) {
    stderr.write(NO_KEY_NOTE + "\n");
  }
  return 0;
}
