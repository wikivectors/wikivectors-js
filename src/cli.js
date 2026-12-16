// Full terminal CLI for WikiVectors (`npx wikivectors <command>`).
// Zero dependencies; works with WIKIVECTORS_KEY, WIKIVECTORS_API_KEY, --key,
// or keyless free tries (`search` and `page`, 500 an hour).
import { DEFAULT_BASE_URL, VERSION, WikiVectors, WikiVectorsError, _cleanApiKey, _envKey, _netReason } from "./index.js";

const MAX_QUERIES = 5;
const GET_KEY = "Get a free key (1,000 searches a month) at https://wikivectors.com/account, then set WIKIVECTORS_KEY.";
const NO_KEY_NOTE = `(No key: free tries, 500 an hour. ${GET_KEY})`;

const COMMAND_HELP = {
  search: `Search current English Wikipedia from your terminal (up to 5 queries in parallel).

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
`,
  answer: `Get a short cited answer from current English Wikipedia (needs a key).

  npx wikivectors answer "who designed the Eiffel Tower"

Options:
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

${GET_KEY}
`,
  page: `Look up a Wikipedia page by title.

  npx wikivectors page "Ada Lovelace"
  npx wikivectors page "Ada Lovelace" --full
  npx wikivectors page "Joe Biden" --as-of 2020-06-01

Options:
  --full                   Every paragraph, by section (needs a key)
  --as-of <YYYY-MM-DD>     Page as Wikipedia had it on that date (needs a key)
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

With no key, opening paragraph lookup works as free tries (500/hour). ${GET_KEY}
`,
  facts: `Get a page's infobox as structured facts (needs a key).

  npx wikivectors facts Tokyo
  npx wikivectors facts "Joe Biden" --as-of 2020-06-01

Options:
  --as-of <YYYY-MM-DD>     Infobox as Wikipedia had it on that date
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

${GET_KEY}
`,
  tables: `Get a page's data tables as columns and rows (needs a key).

  npx wikivectors tables "List of tallest buildings"
  npx wikivectors tables Tokyo --table 2 --rows 10
  npx wikivectors tables Tokyo --table 1 --csv > tokyo.csv

Options:
  --rows <N>               Rows to print per table (default 20; -1 for all)
  --table <N>              Only table N (1 is the first)
  --csv                    Print one table as CSV (table 1 unless --table)
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

${GET_KEY}
`,
};

const EXAMPLES = {
  search: '"who designed the Eiffel Tower"',
  answer: '"who designed the Eiffel Tower"',
  page: '"Ada Lovelace"',
  facts: "Tokyo",
  tables: '"List of tallest buildings"',
};

function takeFlagValue(flag, argv, index) {
  if (flag.includes("=")) return { value: flag.slice(flag.indexOf("=") + 1), nextIndex: index };
  if (index + 1 >= argv.length) throw new Error(`${flag} requires a value.`);
  return { value: argv[index + 1], nextIndex: index + 1 };
}

function parseIntFlag(flag, raw, allowNegative = false) {
  const n = Number(raw);
  if (!Number.isInteger(n) || (!allowNegative && n < 1)) {
    throw new Error(`Invalid ${flag} value "${raw}".`);
  }
  return n;
}

function parseCmdArgs(cmd, argv) {
  const opts = {
    queries: [],
    words: [],
    limit: undefined,
    maxAgeDays: undefined,
    full: false,
    asOf: undefined,
    rows: 20,
    table: undefined,
    csv: false,
    key: "",
    json: false,
    quiet: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") { opts.help = true; continue; }
    if (a === "--json") { opts.json = true; continue; }
    if (a === "--quiet") { opts.quiet = true; continue; }

    if (a === "--key" || a.startsWith("--key=")) {
      const { value, nextIndex } = takeFlagValue(a, argv, i);
      if (!value) throw new Error("--key requires an API key.");
      opts.key = value.trim();
      i = nextIndex;
      continue;
    }

    if (cmd === "search") {
      if (a === "-q" || a === "--query" || a.startsWith("--query=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        if (!value || !value.trim()) throw new Error("--query requires a search string.");
        opts.queries.push(value.trim());
        i = nextIndex;
        continue;
      }
      if (a === "-n" || a === "--limit" || a.startsWith("--limit=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.limit = parseIntFlag("--limit", value);
        i = nextIndex;
        continue;
      }
      if (a === "--max-age-days" || a.startsWith("--max-age-days=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.maxAgeDays = parseIntFlag("--max-age-days", value);
        i = nextIndex;
        continue;
      }
    }

    if (cmd === "page" && a === "--full") {
      opts.full = true;
      continue;
    }

    if ((cmd === "page" || cmd === "facts") && (a === "--as-of" || a.startsWith("--as-of="))) {
      const { value, nextIndex } = takeFlagValue(a, argv, i);
      if (!value || !value.trim()) throw new Error("--as-of requires a date (YYYY-MM-DD).");
      opts.asOf = value.trim();
      i = nextIndex;
      continue;
    }

    if (cmd === "tables") {
      if (a === "--csv") { opts.csv = true; continue; }
      if (a === "--rows" || a.startsWith("--rows=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.rows = parseIntFlag("--rows", value, true);
        i = nextIndex;
        continue;
      }
      if (a === "--table" || a.startsWith("--table=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.table = parseIntFlag("--table", value);
        i = nextIndex;
        continue;
      }
    }

    if (a.startsWith("-")) {
      throw new Error(`Unknown option "${a}". See \`npx wikivectors ${cmd} --help\`.`);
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

export function resolveKey(flagKey, env = process.env) {
  return _cleanApiKey(flagKey) || _envKey(env);
}

export async function keylessCall(base, tool, args) {
  const res = await fetch(`${base}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-WikiVectors-Keyless": "1",
      "User-Agent": `wikivectors-js/${VERSION}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }),
    signal: AbortSignal.timeout(30000),
  });
  const body = await res.json();
  if (body?.error) throw new WikiVectorsError(400, "mcp_error", body.error.message || "The call failed.");
  const result = body?.result || {};
  if (result.isError || !result.structuredContent) {
    const msg = (result.content || []).map((c) => c.text || "").join(" ").trim() || "The call failed.";
    throw new WikiVectorsError(msg.includes("free tries") ? 429 : 400, "keyless", msg);
  }
  return result.structuredContent;
}

export function formatWhere(x) {
  let s = x.title || "";
  if (x.description) s += ` (${x.description})`;
  if (x.section) s += ` › ${x.section}`;
  return s;
}

export function formatSource(x) {
  const link = x.permalink || x.url || "";
  const notes = [];
  if (x.revised_at) notes.push(`edited ${String(x.revised_at).slice(0, 10)}`);
  if (x.license) notes.push(x.license);
  return notes.length ? `${link} (${notes.join(", ")})` : link;
}

export function formatResults(results) {
  if (!results.length) return "No paragraphs found.";
  return results
    .map((x, i) => `[${i + 1}] ${formatWhere(x)}\n${x.text || ""}\n${formatSource(x)}`)
    .join("\n\n");
}

export function formatAnswer(a) {
  let out;
  if (!a.answered) {
    out = "No answer.";
    if (a.no_answer_reason) out += ` ${a.no_answer_reason}`;
  } else {
    out = a.answer || "";
    if (a.detail) out += `\n\n${a.detail}`;
  }
  const srcs = a.sources || [];
  if (srcs.length) {
    out += "\n\nSources:\n" + srcs
      .map((s, i) => {
        const sec = s.section ? ` › ${s.section}` : "";
        return `[${s.ref ?? i + 1}] ${s.title || ""}${sec}  ${formatSource(s)}`;
      })
      .join("\n");
  }
  return out;
}

export function formatPages(pages) {
  const out = [];
  for (const p of pages) {
    if (p.found === false) {
      out.push(`${p.query || ""}: no such page.`);
      continue;
    }
    let head = p.title || "";
    if (p.description) head += ` (${p.description})`;
    const parts = [head];
    if (Array.isArray(p.passages) && p.passages.length) {
      let section = null;
      for (const x of p.passages) {
        if (x.section && x.section !== section) {
          section = x.section;
          parts.push(`\n== ${section} ==`);
        }
        parts.push(x.text || "");
      }
    } else {
      parts.push(p.text || "");
    }
    parts.push(formatSource(p));
    out.push(parts.join("\n"));
  }
  return out.join("\n\n") || "No pages.";
}

export function formatFacts(f) {
  if (f.found === false) return `${f.query || ""}: no such page.`;
  const box = f.infobox;
  if (!box || !Array.isArray(box.facts) || !box.facts.length) {
    const suffix = f.status && f.status !== "ok" ? ` (${f.status}).` : ".";
    return `${f.title || ""}: no infobox${suffix}`;
  }
  const lines = [f.title || ""];
  let section = null;
  for (const x of box.facts) {
    const s = x.section ?? null;
    if (s !== section) {
      section = s;
      if (s) lines.push(s);
    }
    const pad = s ? "  " : "";
    lines.push(`${pad}${x.label || ""}: ${x.value || ""}`);
  }
  lines.push(formatSource(f));
  return lines.join("\n");
}

export function formatTables(t, maxRows = 20) {
  if (t.found === false) return `${t.query || ""}: no such page.`;
  const tables = t.tables || [];
  if (!tables.length) {
    const suffix = t.status && t.status !== "ok" && t.status !== "none" ? ` (${t.status}).` : ".";
    return `${t.title || ""}: no tables${suffix}`;
  }
  const start = t.table || 1;
  const out = [];
  for (let idx = 0; idx < tables.length; idx++) {
    const x = tables[idx];
    const head = [x.caption, x.section].filter(Boolean).join(" › ");
    const lines = [`[${start + idx}] ${head}`.trimEnd()];
    if (Array.isArray(x.columns) && x.columns.length) {
      lines.push(x.columns.join(" | "));
    }
    const rows = x.rows || [];
    const shown = maxRows == null || maxRows < 0 ? rows : rows.slice(0, maxRows);
    for (const r of shown) lines.push(r.join(" | "));
    const total = x.rows_total || rows.length;
    if (shown.length < total) {
      lines.push(`(${shown.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} rows)`);
    }
    out.push(lines.join("\n"));
  }
  out.push(formatSource(t));
  return out.join("\n\n");
}

export function cliErrorMessage(e, text) {
  const msg = e.detail || e.message;
  if (e.code === "page_not_found") {
    return `${msg.split(" Check the spelling")[0]} Check the spelling. Find it with: npx wikivectors search "${text}"`;
  }
  if (e.code === "table_not_found") {
    return msg.replace(/\btable=(\d+)/g, "--table $1").replace("leave table out", "leave --table out");
  }
  return msg;
}

export async function runCliCommand(cmd, argv, { env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  let opts;
  try {
    opts = parseCmdArgs(cmd, argv);
  } catch (e) {
    stderr.write(`wikivectors ${cmd}: ${e.message}\n`);
    return 2;
  }
  if (opts.help) {
    stdout.write(COMMAND_HELP[cmd]);
    return 0;
  }

  const queries = cmd === "search" ? resolveQueries(opts) : null;
  const text = queries ? queries[0] || "" : opts.words.join(" ").trim();
  if (cmd === "search" && queries.length > MAX_QUERIES) {
    stderr.write(`wikivectors search: at most ${MAX_QUERIES} queries at once (got ${queries.length}).\n`);
    return 2;
  }
  if (!text) {
    const what = cmd === "search" || cmd === "answer" ? "what to look for" : "which page";
    stderr.write(`wikivectors ${cmd}: say ${what}, e.g. npx wikivectors ${cmd} ${EXAMPLES[cmd]}\n`);
    return 2;
  }

  const key = resolveKey(opts.key, env);
  const base = (env.WIKIVECTORS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");

  if (!key) {
    if (cmd === "answer" || cmd === "facts" || cmd === "tables") {
      stderr.write(`wikivectors ${cmd} needs a key. ${GET_KEY}\n`);
      return 2;
    }
    if (cmd === "page" && (opts.full || opts.asOf)) {
      const flag = opts.full ? "--full" : "--as-of";
      stderr.write(`wikivectors page ${flag} needs a key. ${GET_KEY}\n`);
      return 2;
    }
  }

  let data;
  try {
    const wv = key ? new WikiVectors({ apiKey: key, baseUrl: base }) : null;
    if (cmd === "search") {
      const searchOpts = {};
      if (opts.limit !== undefined) searchOpts.limit = opts.limit;
      if (opts.maxAgeDays !== undefined) searchOpts.maxAgeDays = opts.maxAgeDays;
      const batches = await Promise.all(
        queries.map(async (q) => ({
          query: q,
          results: wv
            ? await wv.search(q, searchOpts)
            : (await keylessCall(base, "search_wikipedia", {
              query: q,
              ...(opts.limit !== undefined ? { limit: opts.limit } : {}),
              ...(opts.maxAgeDays !== undefined ? { max_age_days: opts.maxAgeDays } : {}),
            })).results || [],
        }))
      );
      data = batches;
    } else if (cmd === "answer") {
      data = await wv.answer(text);
    } else if (cmd === "page") {
      if (!wv) {
        data = (await keylessCall(base, "get_pages", { titles: [text] })).pages || [];
      } else {
        const pageOpts = {};
        if (opts.full) pageOpts.full = true;
        if (opts.asOf) pageOpts.asOf = opts.asOf;
        data = await wv.pages(text, pageOpts);
      }
    } else if (cmd === "facts") {
      data = await wv.facts(text, opts.asOf ? { asOf: opts.asOf } : {});
    } else if (cmd === "tables") {
      if (opts.csv) {
        data = await wv.tableCsv(text, { table: opts.table || 1 });
      } else {
        data = await wv.tables(text, opts.table !== undefined ? { table: opts.table } : {});
      }
    }
  } catch (e) {
    if (e instanceof WikiVectorsError) {
      stderr.write(`wikivectors: ${cliErrorMessage(e, text)}\n`);
    } else {
      stderr.write(`wikivectors: could not reach ${base}: ${_netReason(e)}\n`);
    }
    return 1;
  }

  if (cmd === "tables" && opts.csv) {
    stdout.write(data.csv);
    if (data.attribution && !opts.quiet) {
      stderr.write(`Source: ${data.attribution}\n`);
    }
    return 0;
  }

  if (cmd === "page" && Array.isArray(data) && data.length && !data.some((p) => p.found !== false)) {
    stderr.write(`${formatPages(data)} Find it with: npx wikivectors search "${text}"\n`);
    return 1;
  }

  if (opts.json) {
    const payload = cmd === "search" && data.length === 1 ? data[0].results : data;
    stdout.write(JSON.stringify(payload, null, 2) + "\n");
  } else if (cmd === "search") {
    if (data.length === 1) {
      stdout.write(formatResults(data[0].results) + "\n");
    } else {
      stdout.write(data.map((b) => `## ${b.query}\n${formatResults(b.results)}`).join("\n\n") + "\n");
    }
  } else if (cmd === "answer") {
    stdout.write(formatAnswer(data) + "\n");
  } else if (cmd === "page") {
    stdout.write(formatPages(data) + "\n");
  } else if (cmd === "facts") {
    stdout.write(formatFacts(data) + "\n");
  } else if (cmd === "tables") {
    stdout.write(formatTables(data, opts.rows) + "\n");
  }

  if (!key && !opts.quiet && stdout.isTTY) {
    stderr.write(NO_KEY_NOTE + "\n");
  }
  return 0;
}
