// Clean-install regression tests: packing wikivectors and installing it alongside
// framework SDKs (especially Vercel AI SDK ai@7 and VoltAgent) must succeed in a
// fresh directory with zero --legacy-peer-deps / --force flags.
//
// Why: npm Arborist unconditionally loads transitive peerDependencies for every
// peerOptional entry in package.json (#loadPeerSet). Listing framework SDKs as
// optional peerDependencies caused `npm install ai && npm install wikivectors`
// to crash with ERESOLVE (@voltagent/core peer @ai-sdk/provider-utils@4.x vs
// ai@7's 5.x) and `@voltagent/core + wikivectors` to crash on @strands-agents/sdk's
// @opentelemetry/sdk-metrics peerOptional.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION } from "../src/index.js";

const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NPM = process.platform === "win32" ? "npm.cmd" : "npm";
const NODE = process.execPath;

function runNpm(args, cwd) {
  return execFileSync(NPM, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function packTarball(destDir) {
  const out = runNpm(["pack", "--silent", "--pack-destination", destDir], PKG_ROOT);
  const name = out.trim().split(/\r?\n/).pop();
  assert.ok(name && name.endsWith(".tgz"), `unexpected npm pack output: ${out}`);
  return path.join(destDir, name);
}

test("package.json declares zero dependencies and zero peerDependencies (prevents npm peerOptional ERESOLVE)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.version, VERSION, "package.json version must match src/index.js VERSION");
  assert.equal(pkg.dependencies, undefined, "wikivectors must have zero runtime dependencies");
  assert.equal(pkg.peerDependencies, undefined, "wikivectors must not declare peerDependencies (npm resolves peerOptional transitively and throws ERESOLVE across unrelated frameworks)");
  assert.equal(pkg.peerDependenciesMeta, undefined, "peerDependenciesMeta should be omitted when peerDependencies is absent");
});

test("packed tarball installs standalone, alongside ai@7, and alongside @voltagent/core without ERESOLVE", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "wv-install-test-"));
  try {
    const tarball = packTarball(work);

    // 1. Standalone clean install: must install only wikivectors (zero deps) and import cleanly.
    const standalone = path.join(work, "standalone");
    fs.mkdirSync(standalone);
    runNpm(["init", "-y"], standalone);
    runNpm(["install", "--no-audit", "--no-fund", tarball], standalone);

    const topLevel = fs.readdirSync(path.join(standalone, "node_modules")).filter((n) => !n.startsWith("."));
    assert.deepEqual(topLevel, ["wikivectors"], `standalone install should only add wikivectors, got: ${topLevel.join(", ")}`);

    const verOut = execFileSync(NODE, ["--input-type=module", "-e", 'import { VERSION } from "wikivectors"; console.log(VERSION);'], {
      cwd: standalone,
      encoding: "utf8",
    }).trim();
    assert.equal(verOut, VERSION);

    // 2. Existing Vercel AI SDK ai@7 project -> `npm install wikivectors` must succeed without --legacy-peer-deps.
    const aiApp = path.join(work, "ai-app");
    fs.mkdirSync(aiApp);
    runNpm(["init", "-y"], aiApp);
    runNpm(["install", "--no-audit", "--no-fund", "ai@7"], aiApp);
    runNpm(["install", "--no-audit", "--no-fund", tarball], aiApp);

    const toolsOut = execFileSync(
      NODE,
      [
        "--input-type=module",
        "-e",
        'import { wikipediaTools } from "wikivectors/ai"; const t = wikipediaTools({ apiKey: "wv_test_x" }); console.log(JSON.stringify(Object.keys(t).sort()));',
      ],
      { cwd: aiApp, encoding: "utf8" },
    ).trim();
    assert.deepEqual(JSON.parse(toolsOut), [
      "answerQuestion",
      "checkClaims",
      "getPageFacts",
      "getPages",
      "searchWikipedia",
    ]);

    // 3. Existing VoltAgent + ai@6 project -> `npm install wikivectors` must also succeed without ERESOLVE.
    const voltApp = path.join(work, "volt-app");
    fs.mkdirSync(voltApp);
    runNpm(["init", "-y"], voltApp);
    runNpm(["install", "--no-audit", "--no-fund", "@voltagent/core", "ai@6", "zod"], voltApp);
    runNpm(["install", "--no-audit", "--no-fund", tarball], voltApp);

    const voltOut = execFileSync(
      NODE,
      [
        "--input-type=module",
        "-e",
        'import { wikivectorsTools } from "wikivectors/voltagent"; const t = wikivectorsTools({ apiKey: "wv_test_x" }); console.log(t.length);',
      ],
      { cwd: voltApp, encoding: "utf8" },
    ).trim();
    assert.equal(voltOut, "5");
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});
