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

      if (req.method === "POST" && url.pathname === "/v1/answer") {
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
});
