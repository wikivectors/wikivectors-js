// WikiVectors: fresh English Wikipedia for AI apps. Zero dependencies; uses fetch (Node 18+, Deno, Bun, browsers, edge).
//
//   import { WikiVectors } from "wikivectors";
//   const wv = new WikiVectors(); // reads WIKIVECTORS_KEY
//   for (const p of await wv.search("who won the 2026 FIFA World Cup", { limit: 3 })) console.log(p.title, p.permalink);
//
// Docs: https://wikivectors.com/docs

export const VERSION = "0.33.1";
export const DEFAULT_BASE_URL = "https://wikivectors.com";

// Errors where the API did not run the call, so trying again is safe and free.
// Calls that never ran: our busy replies, a restart gap at the front server, a refused connection.
const RETRY_CODES = ["rate_limited", "search_unavailable", "unavailable", "cannot_connect"];
// Seconds to wait before trying again after a restart gap or a refused connection.
const RESTART_WAIT = 2;
// Longest wait (seconds) a retry may take inside one call.
const MAX_RETRY_WAIT = 10;

/**
 * The API said no. status is the HTTP code; code, message and requestId come from the error body.
 * retryable is true when the same call can work later, after retryAfter seconds.
 */
export class WikiVectorsError extends Error {
  constructor(status, code, message, requestId, retryable = false, retryAfter = null) {
    super(`${status} ${code}: ${message}${requestId ? ` (request ${requestId})` : ""}`);
    this.name = "WikiVectorsError";
    this.status = status;
    this.code = code;
    this.detail = message;
    this.requestId = requestId;
    this.retryable = retryable;
    this.retryAfter = retryAfter;
  }
}

export function _cleanApiKey(raw) {
  let s = typeof raw === "string" ? raw.trim() : "";
  if (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s.at(-1) === s[0]) s = s.slice(1, -1).trim();
  if (/^bearer\s+/i.test(s)) s = s.replace(/^bearer\s+/i, "").trim();
  if (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s.at(-1) === s[0]) s = s.slice(1, -1).trim();
  return s;
}

export function _envKey(env = typeof process !== "undefined" && process.env ? process.env : undefined) {
  if (!env) return "";
  return _cleanApiKey(env.WIKIVECTORS_KEY) || _cleanApiKey(env.WIKIVECTORS_API_KEY);
}

/**
 * One client per key. Every method returns the API's JSON. When we are busy (rate_limited,
 * search_unavailable) a call waits the few seconds the API asks and tries again, up to
 * maxRetries times (0 turns it off). Those calls never ran, so a retry is never charged twice.
 */
export class WikiVectors {
  constructor(opts = {}) {
    checkOpts("WikiVectors", opts, ["apiKey", "baseUrl", "timeout", "maxRetries", "sleep"]);
    const { apiKey, baseUrl = DEFAULT_BASE_URL, timeout = 30000, maxRetries = 2, sleep } = opts;
    this.apiKey = _cleanApiKey(apiKey) || _envKey();
    if (!this.apiKey) throw new Error("Pass apiKey or set WIKIVECTORS_KEY (or WIKIVECTORS_API_KEY). Get a free key at https://wikivectors.com/account");
    this.baseUrl = baseUrl.replace(/\/+$/, "");
    this.timeout = timeout;
    this.maxRetries = maxRetries;
    this._sleep = sleep || ((s) => new Promise((r) => setTimeout(r, s * 1000)));
    // A guessed method (wv.page, wv.ask) explains itself when called; other unknown names stay undefined.
    return new Proxy(this, {
      get(target, prop, receiver) {
        if (typeof prop !== "string" || prop in target) return Reflect.get(target, prop, receiver);
        const right = methodHint(prop);
        if (!right) return undefined;
        return () => {
          const ex = METHOD_EXAMPLES[right] ? ` ${METHOD_EXAMPLES[right]}` : "";
          throw new TypeError(`WikiVectors has no method "${prop}". Did you mean ${right}()?${ex} Docs: https://www.npmjs.com/package/wikivectors`);
        };
      },
    });
  }

  /** Best-matching paragraphs, best first (POST /v1/search). Returns the results list. */
  async search(query, opts = {}) {
    needText("search", query);
    const { limit, maxAgeDays, minMatch, rerank, onePerPage, deep, maxChars } = checkOpts("search", opts, ["limit", "maxAgeDays", "minMatch", "rerank", "onePerPage", "deep", "maxChars"]);
    return (await this._request("POST", "/v1/search", clean({ query, limit, max_age_days: maxAgeDays, min_match: minMatch, rerank, one_per_page: onePerPage, deep, max_chars: maxChars }))).results;
  }

  /** A short answer that cites its paragraphs, or answered: false (POST /v1/answer). */
  async answer(query, opts = {}) {
    needText("answer", query);
    const { options } = checkOpts("answer", opts, ["options"]);
    return this._request("POST", "/v1/answer", clean({ query, options }));
  }

  /**
   * Several typed questions in one call, each a cited answer (POST /v1/answer with checks).
   * checks: a list of { name, question, type, options } or plain question strings, or an
   * object of name -> question. type ("yes_no", "choice", "number", "text") is the default
   * for checks without one. Up to 10; 5 searches each; a check that fails is not charged.
   *
   *   const r = await wv.checks({ alive: "Is Ada Lovelace alive?" }, { type: "yes_no" });
   *   r.checks[0].value; // false
   */
  async checks(checks, opts = {}) {
    const { type } = checkOpts("checks", opts, ["type"]);
    const list = Array.isArray(checks) ? checks : Object.entries(checks).map(([name, question]) => ({ name, question }));
    const body = list.map((c) => {
      const o = typeof c === "string" ? { question: c } : { ...c };
      if (type && o.type == null) o.type = type;
      return clean(o);
    });
    // 10 checks can take ~20-30 s on the server; wait longer than for one answer.
    const timeout = Math.max(this.timeout, 60000 + 6000 * body.length);
    return (await this._send("POST", this.baseUrl + "/v1/answer", { checks: body }, timeout)).json;
  }

  /**
   * Pages by title, one string or a list (POST /v1/pages). Returns the pages list.
   * { full: true } (1-5 titles) also gives sections and passages: every paragraph in order.
   * { asOf: "2020-06-01" } (1-5 titles) gives each page as Wikipedia had it then.
   * pages(null, { wikidataIds: ["Q42"] }) looks pages up by Wikidata item id instead.
   */
  async pages(titles, opts = {}) {
    const { full, asOf, wikidataIds } = checkOpts("pages", opts, ["full", "asOf", "wikidataIds"]);
    const list = (x) => (typeof x === "string" ? [x] : [...x]);
    if ((titles == null) === (wikidataIds == null)) throw new TypeError("pages() needs titles or wikidataIds, not both");
    const body = titles != null ? { titles: list(titles) } : { wikidata_ids: list(wikidataIds) };
    if (full) body.full = true;
    if (asOf) body.as_of = asOf;
    return (await this._request("POST", "/v1/pages", body)).pages;
  }

  /**
   * A page's infobox as structured facts (GET /v1/pages/{title}/facts).
   * { asOf: "2020-06-01" } gives the infobox as Wikipedia had it then.
   */
  async facts(title, opts = {}) {
    needText("facts", title);
    const { asOf } = checkOpts("facts", opts, ["asOf"]);
    return this._request("GET", `/v1/pages/${encodeURIComponent(title)}/facts`, undefined, { as_of: asOf });
  }

  /**
   * A page's tables as columns and rows (GET /v1/pages/{title}/tables).
   * Each table has section, caption, columns and rows (merged cells filled in);
   * rows_total shows when a table was cut at 1,000 rows. A page read for the
   * first time can come back with status "pending": retry shortly.
   * { table: 2 } gives only the second table (tables count from 1); tables_total says how many.
   */
  async tables(title, opts = {}) {
    needText("tables", title);
    const { table } = checkOpts("tables", opts, ["table"]);
    return this._request("GET", `/v1/pages/${encodeURIComponent(title)}/tables`, undefined, { table });
  }

  /**
   * One table as CSV text: the column names, then the rows (format=csv).
   * Resolves to { csv, revision_id, permalink, attribution, rows_total, tables_total };
   * keep the attribution with the data (CC BY-SA). A page we are still reading rejects
   * with WikiVectorsError code "pending" (not counted): retry in a minute.
   */
  async tableCsv(title, opts = {}) {
    needText("tableCsv", title);
    const { table = 1 } = checkOpts("tableCsv", opts, ["table"]);
    const q = new URLSearchParams({ table: String(table), format: "csv" });
    const url = `${this.baseUrl}/v1/pages/${encodeURIComponent(title)}/tables?${q}`;
    const { text, headers } = await this._send("GET", url, undefined, this.timeout, true);
    const num = (name) => (/^\d+$/.test(headers.get(name) || "") ? Number(headers.get(name)) : null);
    return {
      csv: text,
      revision_id: num("x-wikipedia-revision"),
      permalink: headers.get("x-wikipedia-permalink"),
      attribution: headers.get("x-attribution"),
      rows_total: num("x-rows-total"),
      tables_total: num("x-tables-total"),
    };
  }

  /** Which page a name means, e.g. identify("Michael Jordan", { hint: "professor" }) (POST /v1/identify). */
  async identify(name, opts = {}) {
    needText("identify", name);
    const { hint, kind } = checkOpts("identify", opts, ["hint", "kind"]);
    return this._request("POST", "/v1/identify", clean({ name, hint, kind }));
  }

  /**
   * Pages most like a page or a paragraph, by meaning (POST /v1/similar).
   * similar("Ada Lovelace") or similar({ title, limit }) or similar({ passageId, limit }) (passage_id from search).
   */
  similar(arg, opts = {}) {
    const o = typeof arg === "string" ? { ...checkOpts("similar", opts, ["limit"]), title: arg } : { ...checkOpts("similar", arg || {}, ["title", "passageId", "limit"]) };
    if ((o.title == null) === (o.passageId == null)) throw new Error("Pass title or passageId (one of them).");
    return this._request("POST", "/v1/similar", clean({ title: o.title, passage_id: o.passageId, limit: o.limit }));
  }

  /** Page titles by their start or a pattern (GET /v1/titles). */
  async titles(opts = {}) {
    const { prefix, pattern, sort, limit, offset } = checkOpts("titles", opts, ["prefix", "pattern", "sort", "limit", "offset"]);
    return this._request("GET", "/v1/titles", undefined, { prefix, pattern, sort, limit, offset });
  }

  /** Recent edits we have loaded (GET /v1/changes). Pass next_after back as after to page on. */
  async changes(opts = {}) {
    let { pages, prefix, pattern, since, after, limit } = checkOpts("changes", opts, ["pages", "prefix", "pattern", "since", "after", "limit"]);
    if (Array.isArray(pages)) pages = pages.join("|");
    return this._request("GET", "/v1/changes", undefined, { pages, prefix, pattern, since, after, limit });
  }

  /** Get a POST to callbackUrl when a page (or a family of pages) changes (POST /v1/watches). */
  async watch(opts) {
    const { callbackUrl, page, prefix, pattern } = checkOpts("watch", opts || {}, ["callbackUrl", "page", "prefix", "pattern"]);
    return this._request("POST", "/v1/watches", clean({ page, prefix, pattern, callback_url: callbackUrl }));
  }

  /** Your watches (GET /v1/watches). */
  watches() {
    return this._request("GET", "/v1/watches");
  }

  /** Stop a watch (DELETE /v1/watches/{id}). */
  unwatch(id) {
    return this._request("DELETE", `/v1/watches/${Number.parseInt(id, 10)}`);
  }

  async _request(method, path, body, params) {
    let url = this.baseUrl + path;
    const q = new URLSearchParams(clean(params || {}));
    if ([...q].length) url += "?" + q;
    return (await this._send(method, url, body, this.timeout)).json;
  }

  // call() with this key, retrying busy moments (RETRY_CODES) up to maxRetries times.
  async _send(method, url, body, timeout, asText = false) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call(method, url, body, timeout, this.apiKey, false, asText);
      } catch (e) {
        const wait = (e instanceof WikiVectorsError && e.retryAfter) || 1;
        if (!(e instanceof WikiVectorsError) || attempt >= this.maxRetries || !RETRY_CODES.includes(e.code) || wait > MAX_RETRY_WAIT) throw e;
        await this._sleep(wait);
      }
    }
  }
}

/**
 * Get a key for a person without them copying one: we email them a code and an Approve button.
 * Shows the code (onCode(code, message), default: console.log the message), waits until they
 * approve, and resolves to the new key. Rejects with WikiVectorsError code "denied", "expired"
 * or "timeout" if no key comes. No key is needed to ask.
 */
export async function requestKey(email, app, { onCode, baseUrl = DEFAULT_BASE_URL, wait = 900, timeout = 30000, sleep } = {}) {
  baseUrl = baseUrl.replace(/\/+$/, "");
  sleep = sleep || ((s) => new Promise((r) => setTimeout(r, s * 1000)));
  const start = (await call("POST", baseUrl + "/v1/keys/agent", { email, app }, timeout)).json;
  if (onCode) onCode(start.code, start.message || "");
  else console.log(start.message || `Check your email and approve code ${start.code}.`);
  const interval = start.interval || 5;
  const poll = `${baseUrl}/v1/keys/agent/${encodeURIComponent(start.request)}`;
  let waited = 0;
  for (;;) {
    await sleep(interval);
    waited += interval;
    const { status, json } = await call("GET", poll, undefined, timeout, undefined, true);
    const state = json && json.status;
    if (state === "approved" && json.key) return json.key;
    if (state !== "pending") throw new WikiVectorsError(status, state || "http_error", (json && json.message) || "No key was made.");
    if (waited >= wait) throw new WikiVectorsError(408, "timeout", `No approval after ${waited} seconds. Ask again with requestKey.`);
  }
}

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

/** @internal Plain words for a failed fetch (shared with bin/wikivectors.js). */
export function _netReason(e) {
  const c = e && e.cause;
  const code = c && (c.code || (c.errors && c.errors[0] && c.errors[0].code));
  return NET[code] || (code ? code : (c && c.message) || (e && e.message) || "unknown error");
}

// One HTTP call. Resolves to { status, json }. Errors reject with WikiVectorsError, unless raw: then a JSON error body comes back.
// asText: resolves to { status, text, headers } instead (CSV).
async function call(method, url, body, timeout, apiKey, raw = false, asText = false) {
  const headers = { Accept: asText ? "text/csv, application/json" : "application/json", "User-Agent": `wikivectors-js/${VERSION}` };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const host = new URL(url).host;
  let res, text;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
    text = await res.text();
  } catch (e) {
    // No reply came: status 0, with a code that says what happened.
    if (e && (e.name === "TimeoutError" || e.name === "AbortError")) {
      throw new WikiVectorsError(0, "timeout", `No reply from ${host} in ${timeout / 1000} s. The call may have run; try again, or pass a bigger timeout.`, undefined, true, null);
    }
    const cause = (e && e.cause) || {};
    if (cause.code === "ECONNREFUSED") {
      throw new WikiVectorsError(0, "cannot_connect", `Could not connect to ${host} (refused). Try again in a few seconds.`, undefined, true, RESTART_WAIT);
    }
    throw new WikiVectorsError(0, "connection_error", `Could not reach ${host}: ${_netReason(e)}. Check this computer's internet connection, proxy or firewall, then try again. Status: https://wikivectors.com/health`, undefined, false, null);
  }
  if (asText && res.ok) return { status: res.status, text, headers: res.headers };
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = undefined; }
  if (res.ok) return { status: res.status, json: parsed };
  if (raw && parsed && typeof parsed === "object") return { status: res.status, json: parsed };
  const err = (parsed && typeof parsed === "object" && parsed.error) || {};
  const header = res.headers.get("retry-after");
  const retryAfter = Number.isInteger(err.retry_after) ? err.retry_after : /^\d+$/.test(header || "") ? Number(header) : null;
  if (!err.code && (res.status === 502 || res.status === 503)) {
    // The front server answered for us (we are restarting): the call never ran.
    throw new WikiVectorsError(res.status, "unavailable", `WikiVectors is restarting (${res.status}). Try again in a few seconds.`, undefined, true, retryAfter ?? RESTART_WAIT);
  }
  if (!err.code && res.status === 504) {
    throw new WikiVectorsError(504, "timeout", "No reply in time (504). The call may have run; try again if you need it.", undefined, true, retryAfter);
  }
  throw new WikiVectorsError(res.status, err.code || "http_error", err.message || text.slice(0, 200) || res.statusText, err.request_id, err.retryable === true, retryAfter);
}

// Method names people guess: our CLI and MCP tool names, other Wikipedia and search APIs.
// Keys are lowercase with no underscores. Same list as METHOD_GUESSES in the Python SDK.
const METHOD_GUESSES = {
  pages: ["page", "getpage", "getpages", "article", "getarticle", "articles", "lookup", "fetch", "read", "get", "summary", "content", "pagetext", "wiki"],
  search: ["searchwikipedia", "query", "find", "retrieve", "searchpassages", "vectorsearch"],
  answer: ["ask", "answerquestion", "qa", "question", "chat", "complete"],
  facts: ["fact", "getfacts", "infobox", "getinfobox", "pagefacts", "getpagefacts"],
  tables: ["table", "gettables", "getpagetables", "pagetables", "gettable"],
  tableCsv: ["csv", "tablecsv", "tabletocsv", "getcsv"],
  similar: ["findsimilar", "related", "morelikethis", "getsimilar"],
  changes: ["changessince", "recentchanges", "getchanges", "feed", "edits"],
  identify: ["resolve", "entity", "getentity", "disambiguate", "identifyentity", "link"],
  titles: ["autocomplete", "suggest", "listtitles", "prefix", "gettitles", "completetitle"],
  checks: ["check", "factcheck", "verify", "verifyclaims", "runchecks"],
  watch: ["subscribe", "webhook", "addwatch"],
  watches: ["listwatches", "getwatches", "subscriptions"],
  unwatch: ["unsubscribe", "removewatch", "deletewatch"],
};
const METHOD_EXAMPLES = {
  pages: 'wv.pages("Tokyo")', search: 'wv.search("Tokyo", { limit: 3 })', answer: 'wv.answer("How tall is Mount Fuji?")',
  facts: 'wv.facts("Tokyo")', tables: 'wv.tables("Tokyo")', tableCsv: 'wv.tableCsv("Tokyo", { table: 1 })',
  similar: 'wv.similar("Tokyo")', identify: 'wv.identify("Paris")', titles: 'wv.titles({ prefix: "Tok" })',
};

// The right method for a guessed name (snake_case, other case, or a known guess), or null.
function methodHint(name) {
  const plain = name.toLowerCase().replace(/_/g, "");
  const methods = Object.getOwnPropertyNames(WikiVectors.prototype).filter((n) => n !== "constructor" && !n.startsWith("_"));
  const same = methods.find((m) => m.toLowerCase() === plain);
  if (same) return same;
  for (const [right, guesses] of Object.entries(METHOD_GUESSES)) if (guesses.includes(plain)) return right;
  return null;
}

// Names people guess for "how many results", from other search APIs.
const LIMIT_GUESSES = ["k", "n", "topK", "top_k", "topN", "top_n", "count", "max", "maxResults", "max_results", "numResults", "num_results", "size", "results"];
const KEY_GUESSES = ["key", "api_key", "apikey", "apiKEY", "token", "wikivectorsKey"];

// Throws a TypeError naming the right option when a name is wrong (snake_case from the REST docs,
// or a guess like topK), instead of dropping it without a word. Returns opts.
export function _checkOpts(method, opts, allowed) { return checkOpts(method, opts, allowed); }
export const _LIMIT_GUESSES = LIMIT_GUESSES;

function checkOpts(method, opts, allowed) {
  if (opts == null) return {};
  if (typeof opts !== "object" || Array.isArray(opts)) throw new TypeError(`${method}() options must be an object, like { ${allowed[0]}: ... }.`);
  for (const [k, v] of Object.entries(opts)) {
    if (v === undefined || allowed.includes(k)) continue;
    const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    let guess = allowed.find((a) => a === camel || a.toLowerCase() === k.toLowerCase().replace(/_/g, ""));
    if (!guess && LIMIT_GUESSES.includes(k) && allowed.includes("limit")) guess = "limit";
    if (!guess && KEY_GUESSES.includes(k) && allowed.includes("apiKey")) guess = "apiKey";
    if (!guess && ["url", "base", "endpoint", "host"].includes(k) && allowed.includes("baseUrl")) guess = "baseUrl";
    throw new TypeError(`${method}() has no option "${k}". ${guess ? `Did you mean ${guess}?` : `Its options: ${allowed.join(", ")}.`} Docs: https://www.npmjs.com/package/wikivectors`);
  }
  return opts;
}

// The question or title goes first, as a string: search("Tokyo", { limit: 3 }), not search({ query: "Tokyo" }).
function needText(method, v) {
  if (typeof v === "string") return;
  throw new TypeError(`${method}() takes the text first, then options: ${method === "search" ? 'search("Tokyo", { limit: 3 })' : `${method}("Tokyo")`}.`);
}

function clean(o) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
}
