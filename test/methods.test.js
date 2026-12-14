// A guessed method name (wv.page, wv.ask, wv.getFacts) must say which one to use,
// not "wv.page is not a function". No network call is made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WikiVectors } from "../src/index.js";

const wv = new WikiVectors({ apiKey: "wv_test_x", baseUrl: "http://127.0.0.1:59999", maxRetries: 0 });
const says = (name, re) =>
  assert.throws(() => wv[name]("Tokyo"), (e) => e instanceof TypeError && re.test(e.message), name);

test("page guesses point to pages()", () => {
  for (const n of ["page", "getPage", "get_page", "article", "getArticle", "lookup", "fetch", "read"]) {
    says(n, new RegExp(`WikiVectors has no method "${n}"\\. Did you mean pages\\(\\)\\? wv\\.pages\\("Tokyo"\\)`));
  }
});

test("MCP tool names and other API names point to ours", () => {
  says("search_wikipedia", /Did you mean search\(\)\?/);
  says("searchWikipedia", /Did you mean search\(\)\?/);
  says("answer_question", /Did you mean answer\(\)\?/);
  says("ask", /Did you mean answer\(\)\?/);
  says("query", /Did you mean search\(\)\?/);
  says("getFacts", /Did you mean facts\(\)\?/);
  says("infobox", /Did you mean facts\(\)\?/);
  says("getPageTables", /Did you mean tables\(\)\?/);
  says("findSimilar", /Did you mean similar\(\)\?/);
  says("changes_since", /Did you mean changes\(\)\?/);
  says("factCheck", /Did you mean checks\(\)\?/);
  says("resolve", /Did you mean identify\(\)\?/);
  says("autocomplete", /Did you mean titles\(\)\?/);
});

test("Python names on JS point to the camelCase one", () => {
  says("table_csv", /Did you mean tableCsv\(\)\?/);
  says("Search", /Did you mean search\(\)\?/);
});

test("unknown names stay undefined, so duck-typing still works", async () => {
  assert.equal(wv.frobnicate, undefined);
  assert.equal(wv.then, undefined);
  assert.equal(wv.toJSON, undefined);
  assert.equal("page" in wv, false);
  assert.equal(typeof wv.page, "function"); // only so calling it can explain itself
  assert.equal(await Promise.resolve(wv), wv); // not mistaken for a promise
  assert.ok(wv instanceof WikiVectors);
  assert.equal(wv.apiKey, "wv_test_x");
  assert.equal(typeof wv.pages, "function");
});
