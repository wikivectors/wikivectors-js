// Full terminal CLI for WikiVectors (`npx wikivectors <command>`).
// Zero dependencies; works with WIKIVECTORS_KEY, WIKIVECTORS_API_KEY, --key,
// or keyless free tries (`search` and `page`, 500 an hour).
import { DEFAULT_BASE_URL, VERSION, WikiVectors, WikiVectorsError, _cleanApiKey, _envKey, _netReason } from "./index.js";

const MAX_QUERIES = 5;
const MAX_CHECKS = 10;
const CHECK_TYPES = new Set(["yes_no", "choice", "number", "text"]);
const IDENTIFY_KINDS = new Set(["person", "organization", "org", "company"]);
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
  check: `Check 1-10 claims against current English Wikipedia in parallel (needs a key).

  npx wikivectors check "Ada Lovelace was born in 1815"
  npx wikivectors check "Ada Lovelace was born in 1815" "The Eiffel Tower is in Lyon"
  npx wikivectors check -c "Eiffel Tower completion year" --type number

Options:
  -c, --claim <text>       Add a claim to check (repeatable, up to 10)
  --type <type>            yes_no (default), choice, number, or text
  --option <text>          Choice option (repeatable, for --type choice)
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
  identify: `Find which Wikipedia page a name means (needs a key).

  npx wikivectors identify "Michael Jordan" --hint "machine learning professor"
  npx wikivectors identify "Apple" --kind organization

Options:
  --hint <text>            Context clue to disambiguate the name
  --kind <kind>            Narrow to person or organization
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

${GET_KEY}
`,
  similar: `Find Wikipedia pages most like a page or passage by meaning (needs a key).

  npx wikivectors similar "Ada Lovelace" -n 5
  npx wikivectors similar --passage-id 42 -n 3

Options:
  --passage-id <N>         passage_id from a search result instead of a title
  -n, --limit <N>          How many similar pages (1-20)
  --key <key>              API key (default: WIKIVECTORS_KEY)
  --json                   Print JSON output
  --quiet                  Suppress informational notes on stderr
  -h, --help               Show this help

${GET_KEY}
`,
  changes: `List recent Wikipedia edits in our index (needs a key).

  npx wikivectors changes
  npx wikivectors changes --prefix "2026 in " -n 10
  npx wikivectors changes --page "Ada Lovelace" --page "Tokyo"

Options:
  --page <title>           Watch a specific page title (repeatable, up to 50)
  --prefix <text>          Match titles starting with prefix
  --pattern <glob>         Match titles with * wildcards
  --since <time>           Changes since RFC3339 timestamp or YYYY-MM-DD
  --after <id>             Page on after a change_id (next_after)
  -n, --limit <N>          How many changes (1-500, default 100)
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
  check: '"Ada Lovelace was born in 1815"',
  page: '"Ada Lovelace"',
  facts: "Tokyo",
  tables: '"List of tallest buildings"',
  identify: '"Michael Jordan" --hint "professor"',
  similar: '"Ada Lovelace"',
  changes: '--prefix "2026 in "',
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
    claims: [],
    checkType: "yes_no",
    options: [],
    words: [],
    limit: undefined,
    maxAgeDays: undefined,
    full: false,
    asOf: undefined,
    rows: 20,
    table: undefined,
    csv: false,
    hint: undefined,
    kind: undefined,
    passageId: undefined,
    pages: [],
    prefix: undefined,
    pattern: undefined,
    since: undefined,
    after: undefined,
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

    if (cmd === "check") {
      if (a === "-c" || a === "--claim" || a.startsWith("--claim=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        if (!value || !value.trim()) throw new Error("--claim requires a claim string.");
        opts.claims.push(value.trim());
        i = nextIndex;
        continue;
      }
      if (a === "--type" || a.startsWith("--type=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        const t = value.trim();
        if (!CHECK_TYPES.has(t)) throw new Error(`Invalid --type "${t}". Use yes_no, choice, number, or text.`);
        opts.checkType = t;
        i = nextIndex;
        continue;
      }
      if (a === "--option" || a.startsWith("--option=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        if (!value || !value.trim()) throw new Error("--option requires a choice value.");
        opts.options.push(value.trim());
        i = nextIndex;
        continue;
      }
    }

    if (cmd === "identify") {
      if (a === "--hint" || a.startsWith("--hint=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.hint = value.trim();
        i = nextIndex;
        continue;
      }
      if (a === "--kind" || a.startsWith("--kind=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        const k = value.trim().toLowerCase();
        if (!IDENTIFY_KINDS.has(k)) throw new Error(`Invalid --kind "${value}". Use person or organization.`);
        opts.kind = k;
        i = nextIndex;
        continue;
      }
    }

    if (cmd === "similar") {
      if (a === "-n" || a === "--limit" || a.startsWith("--limit=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.limit = parseIntFlag("--limit", value);
        i = nextIndex;
        continue;
      }
      if (a === "--passage-id" || a.startsWith("--passage-id=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.passageId = parseIntFlag("--passage-id", value);
        i = nextIndex;
        continue;
      }
    }

    if (cmd === "changes") {
      if (a === "--page" || a.startsWith("--page=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        if (!value || !value.trim()) throw new Error("--page requires a title.");
        opts.pages.push(value.trim());
        i = nextIndex;
        continue;
      }
      if (a === "--prefix" || a.startsWith("--prefix=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.prefix = value;
        i = nextIndex;
        continue;
      }
      if (a === "--pattern" || a.startsWith("--pattern=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.pattern = value;
        i = nextIndex;
        continue;
      }
      if (a === "--since" || a.startsWith("--since=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.since = value.trim();
        i = nextIndex;
        continue;
      }
      if (a === "--after" || a.startsWith("--after=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.after = parseIntFlag("--after", value, true);
        i = nextIndex;
        continue;
      }
      if (a === "-n" || a === "--limit" || a.startsWith("--limit=")) {
        const { value, nextIndex } = takeFlagValue(a, argv, i);
        opts.limit = parseIntFlag("--limit", value);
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

function resolveList(flagItems, words) {
  const out = [...flagItems];
  if (words.length) {
    if (flagItems.length === 0 && words.length >= 2 && words.every((w) => /\s/.test(w.trim()))) {
      for (const w of words) out.push(w.trim());
    } else {
      const joined = words.join(" ").trim();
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

export function formatChecks(r) {
  const checks = r?.checks || [];
  if (!checks.length) return "No checks.";
  return checks
    .map((c, idx) => {
      let verdict;
      if (!c.answered) {
        verdict = c.no_answer_reason ? `No answer (${c.no_answer_reason})` : "No answer";
      } else if (typeof c.value === "boolean") {
        verdict = c.value ? "True" : "False";
      } else if (c.value != null && String(c.value) !== "") {
        verdict = String(c.value);
      } else {
        verdict = c.answer || "Answered";
      }
      const lines = [`[${idx + 1}] ${verdict} — ${c.question || ""}`];
      const detail = (c.detail || "").trim();
      const ans = (c.answer || "").trim();
      if (detail) {
        lines.push(`  ${detail}`);
      } else if (ans && ![verdict.toLowerCase(), "yes", "no"].includes(ans.toLowerCase())) {
        lines.push(`  ${ans}`);
      }
      const srcs = c.sources || [];
      if (srcs.length) {
        lines.push("  Sources:");
        srcs.forEach((s, j) => {
          const sec = s.section ? ` › ${s.section}` : "";
          lines.push(`    [${s.ref ?? j + 1}] ${s.title || ""}${sec}  ${formatSource(s)}`);
        });
      }
      return lines.join("\n");
    })
    .join("\n\n");
}

export function formatIdentify(r) {
  const m = r?.match;
  if (!m) return `${r?.query?.name || ""}: no match found.`;
  const status = r.sure ? "sure" : "ambiguous";
  const head = `${m.title || ""}${m.description ? ` (${m.description})` : ""} [${status}]`;
  const parts = [head];
  if (m.wikidata_id) parts.push(`Wikidata: ${m.wikidata_id}`);
  if (m.text) parts.push(m.text);
  parts.push(formatSource(m));
  const others = (r.candidates || []).filter((c) => c.page_id !== m.page_id);
  if (others.length) {
    parts.push("");
    parts.push("Other candidates:");
    for (const c of others) {
      const desc = c.description ? ` (${c.description})` : "";
      parts.push(`  ${c.title || ""}${desc} — ${formatSource(c)}`);
    }
  }
  return parts.join("\n");
}

export function formatSimilar(r) {
  const src = r?.source || {};
  let head = `Similar to ${src.title || ""}`;
  if (src.redirected_from) head += ` (redirected from ${src.redirected_from})`;
  return `${head}\n\n${formatResults(r?.results || [])}`;
}

export function formatChanges(r) {
  const items = r?.changes || [];
  if (!items.length) return "No changes found.";
  const marks = { added: "+", changed: "~", removed: "-" };
  const out = items.map((ch, idx) => {
    let kind = ch.kind || "edited";
    if (ch.old_title) kind += `, from ${ch.old_title}`;
    const ts = String(ch.changed_at || ch.recorded_at || "").slice(0, 16).replace("T", " ");
    const head = `[${idx + 1}] ${ch.title || ""} (${kind})${ts ? ` — ${ts}` : ""}`;
    const lines = [head];
    const paras = ch.paragraphs || [];
    for (const p of paras.slice(0, 3)) {
      const mark = marks[p.kind] || "~";
      const sec = p.section ? `[${p.section}] ` : "";
      let txt = String(p.text || "").replace(/\s+/g, " ").trim();
      if (txt.length > 180) txt = txt.slice(0, 177) + "...";
      lines.push(`  ${mark} ${sec}${txt}`);
    }
    const extra = Math.max(0, paras.length - 3) + (ch.paragraphs_more || 0);
    if (extra > 0) {
      lines.push(`  (+${extra} more paragraphs)`);
    } else if (!paras.length && ch.text_changed === false) {
      lines.push("  (no paragraph text changed)");
    }
    const link = ch.diff_url || ch.url || "";
    if (link) lines.push(`  ${link}`);
    return lines.join("\n");
  });
  let body = out.join("\n\n");
  if (r?.next_after) body += `\n\nNext page: --after ${r.next_after}`;
  return body;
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

  const queries = cmd === "search" ? resolveList(opts.queries, opts.words) : null;
  const claims = cmd === "check" ? resolveList(opts.claims, opts.words) : null;
  const text = queries ? queries[0] || "" : claims ? claims[0] || "" : opts.words.join(" ").trim();
  if (cmd === "search" && queries.length > MAX_QUERIES) {
    stderr.write(`wikivectors search: at most ${MAX_QUERIES} queries at once (got ${queries.length}).\n`);
    return 2;
  }
  if (cmd === "check") {
    if (claims.length > MAX_CHECKS) {
      stderr.write(`wikivectors check: at most ${MAX_CHECKS} claims at once (got ${claims.length}).\n`);
      return 2;
    }
    if (!claims.length) {
      stderr.write(`wikivectors check: say what claim to check, e.g. npx wikivectors check ${EXAMPLES.check}\n`);
      return 2;
    }
    if (opts.checkType === "choice" && opts.options.length < 2) {
      stderr.write("wikivectors check: --type choice needs at least 2 --option values.\n");
      return 2;
    }
  } else if (cmd === "similar") {
    if (text && opts.passageId !== undefined) {
      stderr.write("wikivectors similar: pass a page title or --passage-id, not both.\n");
      return 2;
    }
    if (!text && opts.passageId === undefined) {
      stderr.write(`wikivectors similar: say which page or pass --passage-id N, e.g. npx wikivectors similar ${EXAMPLES.similar}\n`);
      return 2;
    }
  } else if (cmd !== "changes" && !text) {
    const what = cmd === "search" || cmd === "answer" ? "what to look for" : cmd === "identify" ? "what name to look up" : "which page";
    stderr.write(`wikivectors ${cmd}: say ${what}, e.g. npx wikivectors ${cmd} ${EXAMPLES[cmd]}\n`);
    return 2;
  }

  const key = resolveKey(opts.key, env);
  const base = (env.WIKIVECTORS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");

  if (!key) {
    if (["answer", "check", "facts", "tables", "identify", "similar", "changes"].includes(cmd)) {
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
    } else if (cmd === "check") {
      const payload = claims.map((q) => (opts.options.length ? { question: q, options: opts.options } : { question: q }));
      data = await wv.checks(payload, { type: opts.checkType });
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
    } else if (cmd === "identify") {
      const idOpts = {};
      if (opts.hint !== undefined) idOpts.hint = opts.hint;
      if (opts.kind !== undefined) idOpts.kind = opts.kind;
      data = await wv.identify(text, idOpts);
    } else if (cmd === "similar") {
      const simArg = opts.passageId !== undefined
        ? { passageId: opts.passageId, ...(opts.limit !== undefined ? { limit: opts.limit } : {}) }
        : { title: text, ...(opts.limit !== undefined ? { limit: opts.limit } : {}) };
      data = await wv.similar(simArg);
    } else if (cmd === "changes") {
      const pages = [...opts.pages, ...(text ? [text] : [])];
      const chgOpts = {};
      if (pages.length) chgOpts.pages = pages;
      if (opts.prefix !== undefined) chgOpts.prefix = opts.prefix;
      if (opts.pattern !== undefined) chgOpts.pattern = opts.pattern;
      if (opts.since !== undefined) chgOpts.since = opts.since;
      if (opts.after !== undefined) chgOpts.after = opts.after;
      if (opts.limit !== undefined) chgOpts.limit = opts.limit;
      data = await wv.changes(chgOpts);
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
  } else if (cmd === "check") {
    stdout.write(formatChecks(data) + "\n");
  } else if (cmd === "page") {
    stdout.write(formatPages(data) + "\n");
  } else if (cmd === "facts") {
    stdout.write(formatFacts(data) + "\n");
  } else if (cmd === "tables") {
    stdout.write(formatTables(data, opts.rows) + "\n");
  } else if (cmd === "identify") {
    stdout.write(formatIdentify(data) + "\n");
  } else if (cmd === "similar") {
    stdout.write(formatSimilar(data) + "\n");
  } else if (cmd === "changes") {
    stdout.write(formatChanges(data) + "\n");
  }

  if (!key && !opts.quiet && stdout.isTTY) {
    stderr.write(NO_KEY_NOTE + "\n");
  }
  return 0;
}
