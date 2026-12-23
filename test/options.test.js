// A wrong option name must say what to use, not be dropped without a word.
// These throw before any network call, so no fake server is needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { WikiVectors } from "../src/index.js";

const wv = new WikiVectors({ apiKey: "wv_test_x", baseUrl: "http://127.0.0.1:59999", maxRetries: 0 });
const says = (fn, re) => assert.rejects(async () => fn(), (e) => e instanceof TypeError && re.test(e.message));

test("snake_case options name their camelCase twin", async () => {
  await says(() => wv.search("Tokyo", { max_age_days: 3 }), /search\(\) has no option "max_age_days"\. Did you mean maxAgeDays\?/);
  await says(() => wv.search("Tokyo", { min_match: 0.5 }), /Did you mean minMatch\?/);
  await says(() => wv.search("Tokyo", { one_per_page: true }), /Did you mean onePerPage\?/);
  await says(() => wv.search("Tokyo", { max_chars: 1200 }), /Did you mean maxChars\?/);
  await says(() => wv.facts("Tokyo", { as_of: "2020-01-01" }), /facts\(\) has no option "as_of"\. Did you mean asOf\?/);
  await says(() => wv.pages(["Tokyo"], { as_of: "2020-01-01" }), /Did you mean asOf\?/);
  await says(() => wv.pages(null, { wikidata_ids: ["Q42"] }), /Did you mean wikidataIds\?/);
  await says(() => wv.similar({ passage_id: 7 }), /similar\(\) has no option "passage_id"\. Did you mean passageId\?/);
  await says(() => wv.watch({ callback_url: "https://x", page: "Tokyo" }), /Did you mean callbackUrl\?/);
});

test("guessed result-count names point to limit", async () => {
  for (const k of ["k", "topK", "top_k", "n", "maxResults", "max_results", "count"]) {
    await says(() => wv.search("Tokyo", { [k]: 5 }), /Did you mean limit\?/);
  }
  await says(() => wv.titles({ prefix: "Tok", max: 5 }), /titles\(\) has no option "max"\. Did you mean limit\?/);
});

test("an unknown option with no guess lists the real ones", async () => {
  await says(() => wv.answer("Who?", { limit: 3 }), /answer\(\) has no option "limit"\. Its options: options\./);
  await says(() => wv.tables("Tokyo", { section: "Climate" }), /Its options: table\./);
});

test("the key and the address have their own names in the constructor", () => {
  assert.throws(() => new WikiVectors({ api_key: "wv_x" }), /WikiVectors\(\) has no option "api_key"\. Did you mean apiKey\?/);
  assert.throws(() => new WikiVectors({ apiKey: "wv_x", key: "y" }), /Did you mean apiKey\?/);
  assert.throws(() => new WikiVectors({ apiKey: "wv_x", base_url: "http://x" }), /Did you mean baseUrl\?/);
});

test("the question goes first, as a string", async () => {
  await says(() => wv.search({ query: "Tokyo", limit: 3 }), /search\(\) takes the text first, then options: search\("Tokyo", \{ limit: 3 \}\)/);
  await says(() => wv.answer({ query: "Who?" }), /answer\(\) takes the text first/);
  await says(() => wv.facts({ title: "Tokyo" }), /facts\(\) takes the text first/);
});

test("right options and undefined values still pass", async () => {
  // Fails only at the network (port 59999 is closed), not at the option check.
  await assert.rejects(() => wv.search("Tokyo", { limit: 3, maxAgeDays: undefined }), (e) => !(e instanceof TypeError));
  await assert.rejects(() => wv.facts("Tokyo", { asOf: "2020-01-01" }), (e) => !(e instanceof TypeError));
  await assert.rejects(() => wv.similar("Tokyo", { limit: 2 }), (e) => !(e instanceof TypeError));
});
