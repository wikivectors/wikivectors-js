// TDD tests for full `npx wikivectors` CLI parity: answer, page, facts, tables, mcp,
// Rule 3 key handling (WIKIVECTORS_KEY > WIKIVECTORS_API_KEY, quote/Bearer cleanup),
// leading global flags, exit codes (0/1/2), and zero ANSI/box-drawing characters.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/wikivectors.js", import.meta.url));
const CSV_BODY = 'Name,Population\r\nAdachi,"674,067"\r\n';

const PASSAGE = {
  passage_id: 7,
  title: "Eiffel Tower",
  description: "Tower in Paris, France",
  section: "Origin",
  text: "Koechlin and Nouguier designed it.",
  url: "https://en.wikipedia.org/wiki/Eiffel_Tower",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=11",
  revision_id: 11,
  revised_at: "2026-11-27T10:00:00Z",
  license: "CC BY-SA 4.0",
};

const PAGE = {
  query: "Ada Lovelace",
  found: true,
  title: "Ada Lovelace",
  description: "English mathematician",
  text: "Ada was a mathematician.",
  url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
  permalink: "https://en.wikipedia.org/w/index.php?oldid=22",
  revision_id: 22,
  revised_at: "2026-11-18T12:08:56Z",
  license: "CC BY-SA 4.0",
};

let server, base, calls = [];

before(async () => {
  server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://127.0.0.1");
      let body = null;
      if (raw) {
        try { body = JSON.parse(raw); } catch { body = raw; }
      }
      calls.push({
        method: req.method,
        path: url.pathname + url.search,
        pathname: url.pathname,
        searchParams: Object.fromEntries(url.searchParams.entries()),
        auth: req.headers.authorization,
        keyless: req.headers["x-wikivectors-keyless"],
        body,
      });

      const reply = (s, b, extra = {}) => {
        res.writeHead(s, { "Content-Type": "application/json", ...extra });
        res.end(JSON.stringify(b));
      };

      if (req.method === "GET" && url.pathname.startsWith("/v1/pages/Nope/")) {
        return reply(404, {
          error: {
            code: "page_not_found",
            message: "No English Wikipedia page has that title. Check the spelling, or find it with /v1/search or /v1/titles.",
          },
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/pages/Tokyo/facts") {
        return reply(200, {
          title: "Tokyo",
          found: true,
          status: "ok",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=33",
          revised_at: "2026-12-01T10:00:00Z",
          license: "CC BY-SA 4.0",
          infobox: {
            type: "settlement",
            facts: [
              { label: "Country", value: "Japan" },
              { section: "Area", label: "Total", value: "2,194 km2" },
              { section: "Area", label: "Metro", value: "13,452 km2" },
              { label: "Demonym", value: "Tokyoite" },
            ],
          },
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/pages/Plain/facts") {
        return reply(200, {
          title: "Plain",
          found: true,
          status: "none",
          infobox: null,
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/pages/Tokyo/tables") {
        if (url.searchParams.get("table") === "99") {
          return reply(404, {
            error: {
              code: "table_not_found",
              message: "Tokyo has 4 tables. Ask for table=1 to table=4, or leave table out to get them all.",
            },
          });
        }
        if (url.searchParams.get("format") === "csv") {
          res.writeHead(200, {
            "Content-Type": "text/csv; charset=utf-8",
            "X-Wikipedia-Revision": "33",
            "X-Wikipedia-Permalink": "https://en.wikipedia.org/w/index.php?oldid=33",
            "X-Attribution": "Wikipedia contributors, CC BY-SA 4.0, https://en.wikipedia.org/w/index.php?oldid=33",
            "X-Rows-Total": "1500",
            "X-Tables-Total": "2",
          });
          return res.end(CSV_BODY);
        }
        if (url.searchParams.get("table") === "2") {
          return reply(200, {
            title: "Tokyo",
            found: true,
            status: "ok",
            permalink: "https://en.wikipedia.org/w/index.php?oldid=33",
            table: 2,
            tables_total: 2,
            tables: [{ section: "Climate", columns: [], rows: [["Jan", "10"]] }],
          });
        }
        return reply(200, {
          title: "Tokyo",
          found: true,
          status: "ok",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=33",
          tables: [
            {
              section: "Municipalities",
              caption: "Municipalities in Tokyo",
              columns: ["Name", "Population"],
              rows: [
                ["Adachi", "674,067"],
                ["Arakawa", "213,648"],
                ["Bunkyō", "223,389"],
              ],
              rows_total: 1500,
            },
            { section: "Climate", columns: [], rows: [["Jan", "10"]] },
          ],
        });
      }

      if (req.method === "GET" && url.pathname === "/v1/titles") {
        if (url.searchParams.get("prefix") === "Empty") {
          return reply(200, { titles: [], more: false, query: { prefix: "Empty", sort: "popular", limit: 10, offset: 0 }, request_id: "r_t0" });
        }
        return reply(200, {
          titles: [
            {
              page_id: 100,
              title: "2026 in film",
              description: "Overview of film events in 2026",
              url: "https://en.wikipedia.org/wiki/2026_in_film",
              revision_id: 1391300001,
            },
            {
              page_id: 101,
              title: "2026 in music",
              url: "https://en.wikipedia.org/wiki/2026_in_music",
              revision_id: 1391300002,
            },
          ],
          more: true,
          next_offset: 2,
          query: {
            prefix: url.searchParams.get("prefix") || "",
            pattern: url.searchParams.get("pattern") || "",
            sort: url.searchParams.get("sort") || "popular",
            limit: Number(url.searchParams.get("limit") || 10),
            offset: Number(url.searchParams.get("offset") || 0),
          },
          request_id: "r_t1",
        });
      }

      if (req.method === "GET" && url.pathname === "/v1/watches") {
        if (url.searchParams.get("empty") === "1" || calls.some((c) => c.method === "DELETE")) {
          return reply(200, { watches: [], request_id: "r_w0" });
        }
        return reply(200, {
          watches: [
            {
              id: 12,
              page_id: 22,
              title: "Ada Lovelace",
              url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
              callback_url: "https://example.com/hook",
              status: "active",
              created_at: "2026-12-10T10:00:00Z",
              last_sent_at: null,
            },
            {
              id: 13,
              prefix: "2026 in ",
              callback_url: "https://example.com/prefix",
              status: "active",
              created_at: "2026-12-11T10:00:00Z",
              last_sent_at: "2026-12-15T12:00:00Z",
            },
            {
              id: 14,
              pattern: "* in film",
              callback_url: "https://example.com/pattern",
              status: "held",
              created_at: "2026-12-12T10:00:00Z",
              last_sent_at: null,
            },
          ],
          request_id: "r_w1",
        });
      }
      if (req.method === "POST" && url.pathname === "/v1/watches") {
        return reply(201, {
          watch: {
            id: 55,
            ...(body?.page ? { page_id: 22, title: body.page, url: "https://en.wikipedia.org/wiki/Ada_Lovelace" } : {}),
            ...(body?.prefix ? { prefix: body.prefix } : {}),
            ...(body?.pattern ? { pattern: body.pattern } : {}),
            callback_url: body?.callback_url,
            secret: "whsec_test_secret_123",
            status: "active",
            created_at: "2026-12-16T04:00:00Z",
            last_sent_at: null,
          },
          request_id: "r_w2",
        });
      }
      if (req.method === "DELETE" && url.pathname.startsWith("/v1/watches/")) {
        const id = url.pathname.slice("/v1/watches/".length);
        if (id === "999") {
          return reply(404, { error: { code: "watch_not_found", message: "This key has no watch with that id." } });
        }
        res.writeHead(204);
        return res.end();
      }

      if (req.method === "POST" && url.pathname === "/v1/keys/agent") {
        return reply(200, {
          request: "req_tok_abc",
          code: "ABCD23",
          poll_url: `${base}/v1/keys/agent/req_tok_abc`,
          expires_in: 900,
          interval: 0.01,
          message: `We emailed ${body?.email} an Approve button. Code ABCD23.`,
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/keys/agent/req_tok_abc") {
        const polls = calls.filter((c) => c.method === "GET" && c.pathname === "/v1/keys/agent/req_tok_abc").length;
        if (polls === 1) {
          return reply(202, { status: "pending", message: "Waiting for approval of code ABCD23." });
        }
        return reply(200, {
          status: "approved",
          key: "wv_live_issued_999",
          email: "ada@example.com",
          message: "Here is the key.",
        });
      }
      if (req.method === "GET" && url.pathname === "/v1/keys/agent/req_pending") {
        return reply(202, { status: "pending", message: "Waiting for ada@example.com to approve code EFGH45." });
      }
      if (req.method === "GET" && url.pathname === "/v1/keys/agent/req_denied") {
        return reply(403, { status: "denied", message: "ada@example.com said no. No key was made." });
      }

      if (req.method === "GET" && url.pathname === "/v1/changes") {
        if (url.searchParams.get("since") === "empty") {
          return reply(200, { changes: [], next_after: 0, request_id: "r1" });
        }
        return reply(200, {
          changes: [
            {
              change_id: 2298383,
              page_id: 10,
              title: "2026 in spaceflight",
              kind: "edited",
              changed_at: "2026-12-15T14:22:00Z",
              url: "https://en.wikipedia.org/wiki/2026_in_spaceflight",
              diff_url: "https://en.wikipedia.org/w/index.php?diff=1391370001&oldid=1391369000",
              text_changed: true,
              paragraphs: [
                { kind: "added", section: "March", text: "The crewed test flight launched on March 14." },
                { kind: "changed", section: "Summary", text: "Orbital launch count reached 42." },
                { kind: "removed", section: "Notes", text: "Previously scheduled for February." },
                { kind: "added", section: "Extra", text: "Fourth paragraph should be summarized." },
              ],
              paragraphs_more: 2,
            },
            {
              change_id: 2298380,
              page_id: 11,
              title: "Ada Lovelace",
              kind: "moved",
              old_title: "Augusta Ada King",
              changed_at: "2026-12-15T12:00:00Z",
              url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
              text_changed: false,
            },
          ],
          next_after: 2298383,
          request_id: "r1",
        });
      }

      if (req.method === "POST" && url.pathname === "/v1/answer") {
        if (Array.isArray(body?.checks)) {
          const outChecks = body.checks.map((c, i) => {
            const q = c.question || "";
            const t = c.type || "yes_no";
            if (q.includes("Lyon")) {
              return {
                name: c.name || `check_${i + 1}`,
                question: q,
                type: t,
                answered: true,
                value: false,
                answer: "No",
                detail: "The Eiffel Tower is in Paris [1].",
                no_answer_reason: null,
                sources: [{ ...PASSAGE, ref: 1 }],
              };
            }
            if (q.includes("unknown")) {
              return {
                name: c.name || `check_${i + 1}`,
                question: q,
                type: t,
                answered: false,
                value: null,
                answer: null,
                detail: null,
                no_answer_reason: "Wikipedia does not state this.",
                sources: [],
              };
            }
            if (t === "number") {
              return {
                name: c.name || `check_${i + 1}`,
                question: q,
                type: t,
                answered: true,
                value: 1889,
                answer: "1889",
                detail: "Completed in 1889 [1].",
                no_answer_reason: null,
                sources: [{ ...PASSAGE, ref: 1 }],
              };
            }
            if (t === "choice") {
              return {
                name: c.name || `check_${i + 1}`,
                question: q,
                type: t,
                answered: true,
                value: "Paris",
                answer: "Paris",
                detail: "Located in Paris [1].",
                no_answer_reason: null,
                sources: [{ ...PASSAGE, ref: 1 }],
              };
            }
            return {
              name: c.name || `check_${i + 1}`,
              question: q,
              type: t,
              answered: true,
              value: t === "yes_no" ? true : "Ada Lovelace",
              answer: t === "yes_no" ? "Yes" : "Ada Lovelace",
              detail: "Born in 1815 [1].",
              no_answer_reason: null,
              sources: [{ ...PAGE, ref: 1 }],
            };
          });
          return reply(200, {
            checks: outChecks,
            answered: outChecks.filter((c) => c.answered).length,
            searches_charged: 5 * outChecks.length,
            mode: "fast",
            request_id: "req_chk",
          });
        }
        if (body?.query === "unanswered") {
          return reply(200, {
            answered: false,
            no_answer_reason: "Wikipedia does not state this.",
            sources: [],
          });
        }
        return reply(200, {
          answer: "Koechlin and Nouguier",
          detail: "They designed it [1].",
          answered: true,
          sources: [{ ...PASSAGE, ref: 1 }],
        });
      }

      if (req.method === "POST" && url.pathname === "/v1/identify") {
        if (body?.name === "NobodyHere") {
          return reply(200, { query: body, match: null, sure: false, candidates: [], request_id: "r_id" });
        }
        const m = {
          page_id: 42,
          title: "Michael I. Jordan",
          description: "American computer scientist and statistician",
          wikidata_id: "Q3308285",
          is_person: true,
          score: 0.95,
          why: ["hint match"],
          text: "Michael Irwin Jordan is a professor at UC Berkeley.",
          url: "https://en.wikipedia.org/wiki/Michael_I._Jordan",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=99",
          revision_id: 99,
          license: "CC BY-SA 4.0",
          attribution: "Wikipedia contributors",
        };
        const c2 = {
          ...m,
          page_id: 43,
          title: "Michael Jordan",
          description: "American basketball player",
          permalink: "https://en.wikipedia.org/w/index.php?oldid=100",
        };
        return reply(200, {
          query: body,
          match: m,
          sure: Boolean(body?.hint),
          candidates: [m, c2],
          request_id: "r_id",
        });
      }

      if (req.method === "POST" && url.pathname === "/v1/similar") {
        const src = {
          page_id: 22,
          title: body?.title || "Eiffel Tower",
          url: "https://en.wikipedia.org/wiki/Ada_Lovelace",
          ...(body?.title === "Lovelace" ? { redirected_from: "Lovelace" } : {}),
        };
        return reply(200, { source: src, results: [PASSAGE] });
      }

      if (req.method === "POST" && url.pathname === "/v1/pages") {
        if (Array.isArray(body?.titles) && body.titles[0] === "Nope") {
          return reply(200, { pages: [{ query: "Nope", found: false }] });
        }
        if (body?.full) {
          return reply(200, {
            pages: [{
              ...PAGE,
              sections: ["Early life"],
              passages: [
                { section: "", text: "Ada was a mathematician." },
                { section: "Early life", text: "She was born in 1815." },
              ],
            }],
          });
        }
        return reply(200, { pages: [PAGE] });
      }

      if (req.method === "POST" && url.pathname === "/mcp") {
        const name = body?.params?.name;
        if (req.headers["x-wikivectors-keyless"] === "1" && name === "get_pages") {
          return reply(200, {
            jsonrpc: "2.0",
            id: body.id,
            result: {
              isError: false,
              content: [{ type: "text", text: "text form" }],
              structuredContent: {
                pages: body?.params?.arguments?.titles?.[0] === "Nope"
                  ? [{ query: "Nope", found: false }]
                  : [PAGE],
              },
            },
          });
        }
        if (body?.method === "tools/list") {
          return reply(200, { jsonrpc: "2.0", id: body.id, result: { tools: [{ name: "search_wikipedia" }] } });
        }
        return reply(200, { jsonrpc: "2.0", id: body.id, result: { echo: body?.method } });
      }

      reply(404, { error: { code: "not_found", message: "no" } });
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

function runCli(args, env = {}, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { PATH: process.env.PATH, WIKIVECTORS_BASE_URL: base, ...env },
    });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill(), 5000);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, out, err });
    });
    child.on("error", reject);
    if (input !== null) child.stdin.write(input);
    child.stdin.end();
  });
}

function assertCleanPlainText(text) {
  assert.equal(/\x1b\[/.test(text), false, "must not contain ANSI escapes");
  assert.equal(/[┌┐└┘│─]/.test(text), false, "must not contain box-drawing chars");
}

test("answer: keyed call prints answer, detail, and Sources; handles unanswered, --json, missing key, and --key placement", async () => {
  calls = [];
  let r = await runCli(["answer", "who designed the Eiffel Tower"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/answer");
  assert.equal(calls[0].auth, "Bearer wv_live_ok");
  assert.match(r.out, /Koechlin and Nouguier/);
  assert.match(r.out, /They designed it \[1\]\./);
  assert.match(r.out, /Sources:/);
  assert.match(r.out, /\[1\] Eiffel Tower › Origin/);
  assert.match(r.out, /oldid=11.*CC BY-SA 4\.0/);
  assertCleanPlainText(r.out);

  r = await runCli(["answer", "unanswered"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /No answer\. Wikipedia does not state this\./);

  r = await runCli(["--key", "wv_live_front", "--json", "answer", "test"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).auth, "Bearer wv_live_front");
  assert.equal(JSON.parse(r.out).answered, true);

  r = await runCli(["answer", "test", "--key", "wv_live_after"], { WIKIVECTORS_KEY: "wv_live_env" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).auth, "Bearer wv_live_after");

  calls = [];
  r = await runCli(["answer", "who designed the Eiffel Tower"]);
  assert.equal(r.code, 2);
  assert.equal(calls.length, 0);
  assert.match(r.err, /needs a key/i);
  assert.match(r.err, /WIKIVECTORS_KEY/);
});

test("page: keyless opening paragraph, keyed --full and --as-of, missing page exit 1, --json, --quiet", async () => {
  calls = [];
  let r = await runCli(["page", "Ada Lovelace"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/mcp");
  assert.equal(calls[0].keyless, "1");
  assert.deepEqual(calls[0].body.params.arguments.titles, ["Ada Lovelace"]);
  assert.match(r.out, /Ada Lovelace \(English mathematician\)/);
  assert.match(r.out, /Ada was a mathematician\./);
  assert.match(r.out, /oldid=22/);
  assertCleanPlainText(r.out);

  r = await runCli(["page", "Ada Lovelace", "--full"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).pathname, "/v1/pages");
  assert.equal(calls.at(-1).body.full, true);
  assert.match(r.out, /== Early life ==/);
  assert.match(r.out, /She was born in 1815\./);

  r = await runCli(["page", "Ada Lovelace", "--as-of", "2020-06-01"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).body.as_of, "2020-06-01");

  r = await runCli(["page", "Ada Lovelace", "--full"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["page", "Ada Lovelace", "--as-of", "2020-06-01"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["page", "Nope"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 1);
  assert.equal(r.out, "");
  assert.match(r.err, /no such page/i);
  assert.match(r.err, /npx wikivectors search "Nope"/);

  r = await runCli(["--json", "page", "Ada Lovelace", "--quiet"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, "");
  assert.equal(JSON.parse(r.out)[0].title, "Ada Lovelace");
});

test("facts: keyed + --as-of formatting, no infobox, missing key exit 2, page_not_found exit 1, --json", async () => {
  calls = [];
  let r = await runCli(["facts", "Tokyo", "--as-of", "2020-06-01"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/pages/Tokyo/facts");
  assert.equal(calls[0].searchParams.as_of, "2020-06-01");
  assert.match(r.out, /^Tokyo\r?\nCountry: Japan\r?\nArea\r?\n  Total: 2,194 km2\r?\n  Metro: 13,452 km2\r?\nDemonym: Tokyoite/m);
  assert.match(r.out, /oldid=33/);
  assertCleanPlainText(r.out);

  r = await runCli(["facts", "Plain"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Plain: no infobox/);

  r = await runCli(["facts", "Nope"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 1);
  assert.match(r.err, /Find it with: npx wikivectors search "Nope"/);

  r = await runCli(["facts", "Tokyo"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["facts", "Tokyo", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).title, "Tokyo");
});

test("tables: formatting, --rows, --table, --csv + --quiet, table_not_found exit 1, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["tables", "Tokyo", "--rows", "2"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/pages/Tokyo/tables");
  assert.match(r.out, /\[1\] Municipalities in Tokyo › Municipalities/);
  assert.match(r.out, /Name \| Population/);
  assert.match(r.out, /Adachi \| 674,067/);
  assert.doesNotMatch(r.out, /Bunkyō/);
  assert.match(r.out, /\(2 of 1,500 rows\)/);
  assert.match(r.out, /\[2\] Climate/);
  assertCleanPlainText(r.out);

  r = await runCli(["tables", "Tokyo", "--rows", "-1"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Bunkyō \| 223,389/);

  r = await runCli(["tables", "Tokyo", "--table", "2"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).searchParams.table, "2");
  assert.match(r.out, /\[2\] Climate/);

  r = await runCli(["tables", "Tokyo", "--csv"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).searchParams.table, "1");
  assert.equal(calls.at(-1).searchParams.format, "csv");
  assert.equal(r.out, CSV_BODY);
  assert.match(r.err, /^Source: Wikipedia contributors, CC BY-SA 4\.0/);

  r = await runCli(["tables", "Tokyo", "--csv", "--quiet"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, CSV_BODY);
  assert.equal(r.err, "");

  r = await runCli(["tables", "Tokyo", "--table", "99"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 1);
  assert.match(r.err, /--table 1 to --table 4/);
  assert.match(r.err, /leave --table out/);

  r = await runCli(["tables", "Tokyo"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["tables", "Tokyo", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).tables.length, 2);
});

test("mcp subcommand: forwards JSON-RPC with empty stderr, supports --key and --help, and hints on TTY", async () => {
  calls = [];
  let r = await runCli(
    ["mcp", "--key", ' "Bearer wv_live_flag" '],
    { WIKIVECTORS_KEY: "wv_live_env" },
    JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/list" }) + "\n"
  );
  assert.equal(r.code, 0, r.err);
  assert.equal(r.err, "", "explicit mcp subcommand must not print ignored-words warning");
  assert.equal(JSON.parse(r.out.trim()).id, 5);
  assert.equal(calls[0].pathname, "/mcp");
  assert.equal(calls[0].auth, "Bearer wv_live_flag");

  r = await runCli(["mcp", "--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out + r.err, /wikivectors mcp/i);

  r = await runCli(["mcp"], { WIKIVECTORS_ASSUME_TTY: "1" });
  assert.equal(r.code, 0);
  assert.equal(r.out, "");
  assert.match(r.err, /waiting for an MCP app/i);
});

test("Rule 3 key handling across commands: WIKIVECTORS_API_KEY fallback, WIKIVECTORS_KEY precedence, and quote/Bearer cleanup", async () => {
  calls = [];
  let r = await runCli(["facts", "Tokyo"], { WIKIVECTORS_API_KEY: ' "Bearer wv_live_alias" ' });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].auth, "Bearer wv_live_alias");

  calls = [];
  r = await runCli(["answer", "hi"], {
    WIKIVECTORS_KEY: "'wv_live_primary'",
    WIKIVECTORS_API_KEY: "wv_live_alias",
  });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].auth, "Bearer wv_live_primary");

  calls = [];
  r = await runCli(["--key=Bearer wv_live_eq", "tables", "Tokyo"], { WIKIVECTORS_KEY: "wv_live_env" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].auth, "Bearer wv_live_eq");

  calls = [];
  r = await runCli(["identify", "Michael Jordan"], { WIKIVECTORS_API_KEY: "wv_live_alias" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].auth, "Bearer wv_live_alias");
});

test("check: single, multi, -c/--claim, --type, --option, validation, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["check", "Ada Lovelace was born in 1815"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/answer");
  assert.deepEqual(calls[0].body, { checks: [{ question: "Ada Lovelace was born in 1815", type: "yes_no" }] });
  assert.match(r.out, /\[1\] True — Ada Lovelace was born in 1815/);
  assert.match(r.out, /Born in 1815 \[1\]\./);
  assert.match(r.out, /Sources:/);
  assertCleanPlainText(r.out);

  r = await runCli(["check", "Ada Lovelace was born in 1815", "The Eiffel Tower is in Lyon"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).body.checks.length, 2);
  assert.match(r.out, /\[1\] True — Ada Lovelace was born in 1815/);
  assert.match(r.out, /\[2\] False — The Eiffel Tower is in Lyon/);

  r = await runCli(["check", "-c", "Eiffel Tower completion year", "-c", "unknown fact", "--type", "number"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\[1\] 1889 — Eiffel Tower completion year/);
  assert.match(r.out, /\[2\] No answer \(Wikipedia does not state this\.\) — unknown fact/);

  r = await runCli(["check", "Which city?", "--type", "choice", "--option", "Paris", "--option", "Lyon"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(calls.at(-1).body.checks[0].options, ["Paris", "Lyon"]);
  assert.match(r.out, /\[1\] Paris — Which city\?/);

  r = await runCli(["check", "Which city?", "--type", "choice", "--option", "Paris"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /at least 2 --option/);

  const eleven = Array.from({ length: 11 }, (_, i) => `claim ${i} test`);
  r = await runCli(["check", ...eleven], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /at most 10/);

  r = await runCli(["check"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["check", "Ada Lovelace was born in 1815"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["check", "Ada Lovelace was born in 1815", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).answered, 1);
});

test("identify: --hint, --kind, sure/ambiguous/no-match, candidates, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["identify", "Michael Jordan", "--hint", "machine learning", "--kind", "person"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/identify");
  assert.deepEqual(calls[0].body, { name: "Michael Jordan", hint: "machine learning", kind: "person" });
  assert.match(r.out, /Michael I\. Jordan \(American computer scientist and statistician\) \[sure\]/);
  assert.match(r.out, /Wikidata: Q3308285/);
  assert.match(r.out, /Other candidates:/);
  assert.match(r.out, /Michael Jordan \(American basketball player\)/);
  assertCleanPlainText(r.out);

  r = await runCli(["identify", "Michael Jordan"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /\[ambiguous\]/);

  r = await runCli(["identify", "NobodyHere"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /NobodyHere: no match found\./);

  r = await runCli(["identify", "Michael Jordan"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["identify", "Michael Jordan", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).match.title, "Michael I. Jordan");
});

test("similar: title + -n, --passage-id, validation, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["similar", "Lovelace", "-n", "3"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/similar");
  assert.deepEqual(calls[0].body, { title: "Lovelace", limit: 3 });
  assert.match(r.out, /Similar to Lovelace \(redirected from Lovelace\)/);
  assert.match(r.out, /\[1\] Eiffel Tower \(Tower in Paris, France\) › Origin/);
  assertCleanPlainText(r.out);

  r = await runCli(["similar", "--passage-id", "42", "-n", "2"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(calls.at(-1).body, { passage_id: 42, limit: 2 });

  r = await runCli(["similar", "Ada Lovelace", "--passage-id", "42"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /not both/);

  r = await runCli(["similar"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["similar", "Ada Lovelace"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["similar", "Ada Lovelace", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).source.title, "Ada Lovelace");
});

test("changes: no args, positional + flags, paragraph diff + metadata-only, empty, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["changes"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/changes");
  assert.match(r.out, /\[1\] 2026 in spaceflight \(edited\) — 2026-12-15 14:22/);
  assert.match(r.out, /  \+ \[March\] The crewed test flight launched on March 14\./);
  assert.match(r.out, /  ~ \[Summary\] Orbital launch count reached 42\./);
  assert.match(r.out, /  - \[Notes\] Previously scheduled for February\./);
  assert.match(r.out, /  \(\+3 more paragraphs\)/);
  assert.match(r.out, /\[2\] Ada Lovelace \(moved, from Augusta Ada King\) — 2026-12-15 12:00/);
  assert.match(r.out, /  \(no paragraph text changed\)/);
  assert.match(r.out, /Next page: --after 2298383/);
  assertCleanPlainText(r.out);

  r = await runCli(
    ["changes", "Ada Lovelace", "--page", "Tokyo", "--prefix", "2026 in ", "--pattern", "* in film", "--since", "2026-12-15", "--after", "100", "-n", "5"],
    { WIKIVECTORS_KEY: "wv_live_ok" }
  );
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).searchParams.pages, "Tokyo|Ada Lovelace");
  assert.equal(calls.at(-1).searchParams.prefix, "2026 in ");
  assert.equal(calls.at(-1).searchParams.pattern, "* in film");
  assert.equal(calls.at(-1).searchParams.since, "2026-12-15");
  assert.equal(calls.at(-1).searchParams.after, "100");
  assert.equal(calls.at(-1).searchParams.limit, "5");

  r = await runCli(["changes", "--since", "empty"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /No changes found\./);

  r = await runCli(["changes"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["changes", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).next_after, 2298383);
});

test("titles: prefix (preserving trailing space), --pattern, --sort, -n, --offset, Next page, empty, validation, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["titles", "2026 in ", "-n", "2", "--sort", "newest", "--offset", "0"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].pathname, "/v1/titles");
  assert.equal(calls[0].searchParams.prefix, "2026 in ");
  assert.equal(calls[0].searchParams.limit, "2");
  assert.equal(calls[0].searchParams.sort, "newest");
  assert.equal(calls[0].searchParams.offset, "0");
  assert.match(r.out, /\[1\] 2026 in film \(Overview of film events in 2026\)/);
  assert.match(r.out, /  https:\/\/en\.wikipedia\.org\/wiki\/2026_in_film/);
  assert.match(r.out, /\[2\] 2026 in music/);
  assert.match(r.out, /Next page: --offset 2/);
  assertCleanPlainText(r.out);

  r = await runCli(["titles", "--pattern", "* in film", "-n", "5"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).searchParams.pattern, "* in film");

  r = await runCli(["titles", "--prefix", "Empty"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /No matching titles\./);

  r = await runCli(["titles", "2026 in ", "--pattern", "* in film"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /not both/);

  r = await runCli(["titles"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["titles", "2026 in ", "--sort", "bogus"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /popular, newest, or title/);

  r = await runCli(["titles", "2026 in "]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["titles", "2026 in ", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).titles.length, 2);

  r = await runCli(["titles", "--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out + r.err, /wikivectors titles/);
});

test("watches: list, add (--page, --prefix, --pattern, positional), delete/rm, validation, missing key exit 2, --json", async () => {
  calls = [];
  let r = await runCli(["watches"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].method, "GET");
  assert.equal(calls[0].pathname, "/v1/watches");
  assert.match(r.out, /\[12\] Ada Lovelace \(active\)/);
  assert.match(r.out, /  -> https:\/\/example\.com\/hook/);
  assert.match(r.out, /\[13\] prefix "2026 in " \(active\)/);
  assert.match(r.out, /\[14\] pattern "\* in film" \(held\)/);
  assertCleanPlainText(r.out);

  r = await runCli(["watches", "list", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).watches.length, 3);

  r = await runCli(["watches", "add", "Ada Lovelace", "--callback", "https://example.com/hook"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).method, "POST");
  assert.deepEqual(calls.at(-1).body, { page: "Ada Lovelace", callback_url: "https://example.com/hook" });
  assert.match(r.out, /Watch 55 created for Ada Lovelace/);
  assert.match(r.out, /Signing secret \(shown once\): whsec_test_secret_123/);
  assertCleanPlainText(r.out);

  r = await runCli(["watches", "add", "--prefix", "2026 in ", "--callback", "https://example.com/p"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(calls.at(-1).body, { prefix: "2026 in ", callback_url: "https://example.com/p" });

  r = await runCli(["watches", "add", "--pattern", "* in film", "--callback", "https://example.com/g"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(calls.at(-1).body, { pattern: "* in film", callback_url: "https://example.com/g" });

  r = await runCli(["watches", "delete", "12"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.at(-1).method, "DELETE");
  assert.equal(calls.at(-1).pathname, "/v1/watches/12");
  assert.match(r.out, /Watch 12 deleted\./);

  r = await runCli(["watches", "rm", "12", "--json"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), { deleted: true, id: 12 });

  r = await runCli(["watches", "delete", "999"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 1);
  assert.match(r.err, /no watch with that id/i);

  r = await runCli(["watches", "add", "Ada Lovelace"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);
  assert.match(r.err, /--callback/);

  r = await runCli(["watches", "add", "--page", "A", "--prefix", "B", "--callback", "https://example.com/h"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["watches", "delete", "abc"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["watches", "bogus"], { WIKIVECTORS_KEY: "wv_live_ok" });
  assert.equal(r.code, 2);

  r = await runCli(["watches"]);
  assert.equal(r.code, 2);
  assert.match(r.err, /WIKIVECTORS_KEY/);

  r = await runCli(["watches", "--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out + r.err, /wikivectors watches/);
});

test("get-key: blocking approval (no key needed, no NO_KEY_NOTE), --no-wait, --poll pending/denied/approved, validation, --json", async () => {
  calls = [];
  let r = await runCli(["get-key", "ada@example.com", "--app", "My Script"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].pathname, "/v1/keys/agent");
  assert.deepEqual(calls[0].body, { email: "ada@example.com", app: "My Script" });
  assert.equal(r.out.trim(), "wv_live_issued_999");
  assert.match(r.err, /ABCD23/);
  assert.match(r.err, /WIKIVECTORS_KEY/);
  assert.equal(r.err.includes("wv_live_issued_999"), false, "key must not appear in stderr");
  assert.equal(r.err.includes("No key: free tries"), false, "get-key must not print NO_KEY_NOTE");

  calls = [];
  r = await runCli(["get-key", "ada@example.com", "--json"]);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), { status: "approved", key: "wv_live_issued_999" });

  calls = [];
  r = await runCli(["get-key", "ada@example.com", "--no-wait"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(calls.length, 1);
  assert.match(r.out, /Code: ABCD23/);
  assert.match(r.out, /Request: req_tok_abc/);
  assert.match(r.out, /--poll req_tok_abc/);
  assertCleanPlainText(r.out);

  r = await runCli(["get-key", "ada@example.com", "--no-wait", "--json"]);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).request, "req_tok_abc");

  r = await runCli(["get-key", "--poll", "req_pending"]);
  assert.equal(r.code, 1);
  assert.equal(r.out, "");
  assert.match(r.err, /EFGH45/);

  r = await runCli(["get-key", "--poll", "req_pending", "--json"]);
  assert.equal(r.code, 1);
  assert.equal(JSON.parse(r.out).status, "pending");

  r = await runCli(["get-key", "--poll", "req_denied"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /said no/);

  r = await runCli(["get-key"]);
  assert.equal(r.code, 2);

  r = await runCli(["get-key", "not-an-email"]);
  assert.equal(r.code, 2);

  r = await runCli(["get-key", "ada@example.com", "--poll", "req_tok_abc"]);
  assert.equal(r.code, 2);

  r = await runCli(["get-key", "--help"]);
  assert.equal(r.code, 0);
  assert.match(r.out + r.err, /wikivectors get-key/);
});
