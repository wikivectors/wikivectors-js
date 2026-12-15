// TDD tests for `npx wikivectors init`: auto-detects installed AI coding tools,
// writes non-destructive MCP configs (OAuth /mcp/connect by default, or --key / --keyless),
// supports --dry-run, --client, --force, --workspace, and --json, and never echoes raw keys.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const BIN = fileURLToPath(new URL("../bin/wikivectors.js", import.meta.url));

function mkSandbox() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "wv-init-"));
  const home = path.join(base, "home");
  const appData = path.join(base, "appdata");
  const cwd = path.join(base, "workspace");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(appData, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  return {
    base,
    home,
    appData,
    cwd,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
  };
}

function runInit(args, sandbox, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, "init", ...args], {
      cwd: sandbox.cwd,
      env: {
        PATH: process.env.PATH,
        HOME: sandbox.home,
        USERPROFILE: sandbox.home,
        APPDATA: sandbox.appData,
        XDG_CONFIG_HOME: path.join(sandbox.home, ".config"),
        CODEX_HOME: path.join(sandbox.home, ".codex"),
        COPILOT_HOME: path.join(sandbox.home, ".copilot"),
        ...extraEnv,
      },
    });
    let out = "", err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("close", (code) => resolve({ code, out, err }));
    child.on("error", reject);
    child.stdin.end();
  });
}

test("init auto-detects installed tools and merges OAuth /mcp/connect non-destructively", async () => {
  const sb = mkSandbox();
  try {
    // Simulate Cursor, Claude Code, Codex, Copilot CLI, and OpenCode already installed with existing servers.
    fs.mkdirSync(path.join(sb.home, ".cursor"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".cursor", "mcp.json"),
      JSON.stringify({ mcpServers: { other: { url: "https://other.example/mcp" } } }, null, 2)
    );
    fs.writeFileSync(
      path.join(sb.home, ".claude.json"),
      JSON.stringify({ theme: "dark", mcpServers: { keepme: { type: "http", url: "https://keep.example" } } }, null, 2)
    );
    fs.mkdirSync(path.join(sb.home, ".codex"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".codex", "config.toml"),
      'model = "gpt-5"\n\n[mcp_servers.other]\nurl = "https://other.example/mcp"\n'
    );
    fs.mkdirSync(path.join(sb.home, ".copilot"), { recursive: true });
    fs.mkdirSync(path.join(sb.home, ".config", "opencode"), { recursive: true });

    const r = await runInit(["--json"], sb);
    assert.equal(r.code, 0, r.err);
    const report = JSON.parse(r.out);
    const byId = Object.fromEntries(report.results.map((x) => [x.client, x]));
    assert.equal(byId.cursor.status, "configured");
    assert.equal(byId["claude-code"].status, "configured");
    assert.equal(byId.codex.status, "configured");
    assert.equal(byId["copilot-cli"].status, "configured");
    assert.equal(byId.opencode.status, "configured");

    // Existing servers preserved, WikiVectors OAuth added.
    const cursorCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".cursor", "mcp.json"), "utf8"));
    assert.deepEqual(cursorCfg.mcpServers.other, { url: "https://other.example/mcp" });
    assert.deepEqual(cursorCfg.mcpServers.wikivectors, { url: "https://wikivectors.com/mcp/connect" });

    const claudeCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".claude.json"), "utf8"));
    assert.equal(claudeCfg.theme, "dark");
    assert.deepEqual(claudeCfg.mcpServers.keepme, { type: "http", url: "https://keep.example" });
    assert.deepEqual(claudeCfg.mcpServers.wikivectors, { type: "http", url: "https://wikivectors.com/mcp/connect" });

    const codexToml = fs.readFileSync(path.join(sb.home, ".codex", "config.toml"), "utf8");
    assert.match(codexToml, /model = "gpt-5"/);
    assert.match(codexToml, /\[mcp_servers\.other\]/);
    assert.match(codexToml, /\[mcp_servers\.wikivectors\]\s*\nurl = "https:\/\/wikivectors\.com\/mcp\/connect"/);

    const copilotCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".copilot", "mcp-config.json"), "utf8"));
    assert.deepEqual(copilotCfg.mcpServers.wikivectors, {
      type: "http",
      url: "https://wikivectors.com/mcp/connect",
      tools: ["*"],
    });

    const ocCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".config", "opencode", "opencode.json"), "utf8"));
    assert.deepEqual(ocCfg.mcp.wikivectors, {
      type: "remote",
      url: "https://wikivectors.com/mcp/connect",
      enabled: true,
    });

    // Running again without --force skips already-configured tools cleanly.
    const r2 = await runInit(["--json"], sb);
    assert.equal(r2.code, 0, r2.err);
    const report2 = JSON.parse(r2.out);
    for (const item of report2.results) {
      assert.equal(item.status, "skipped", `${item.client} should be skipped`);
    }
  } finally {
    sb.cleanup();
  }
});

test("init --dry-run reports planned changes without writing files", async () => {
  const sb = mkSandbox();
  try {
    const r = await runInit(["--client", "cursor,gemini-cli", "--dry-run"], sb);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /cursor/i);
    assert.match(r.out, /gemini-cli/i);
    assert.match(r.out, /dry run/i);
    assert.equal(fs.existsSync(path.join(sb.home, ".cursor", "mcp.json")), false);
    assert.equal(fs.existsSync(path.join(sb.home, ".gemini", "settings.json")), false);
  } finally {
    sb.cleanup();
  }
});

test("init --key writes Bearer auth config and never echoes the raw key to stdout or stderr", async () => {
  const sb = mkSandbox();
  try {
    const secret = "wv_live_supersecret99999";
    const r = await runInit(["--client", "cursor,vscode,claude-desktop,lm-studio", "--key", secret, "--workspace"], sb);
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.includes(secret), false, "stdout must never echo raw API key");
    assert.equal(r.err.includes(secret), false, "stderr must never echo raw API key");

    const vsCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, ".vscode", "mcp.json"), "utf8"));
    assert.deepEqual(vsCfg.servers.wikivectors, {
      type: "http",
      url: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
    });

    const lmCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".lmstudio", "mcp.json"), "utf8"));
    assert.deepEqual(lmCfg.mcpServers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
    });
  } finally {
    sb.cleanup();
  }
});

test("init --keyless and --force overwrite existing entry with keyless mode", async () => {
  const sb = mkSandbox();
  try {
    fs.mkdirSync(path.join(sb.home, ".cursor"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".cursor", "mcp.json"),
      JSON.stringify({ mcpServers: { wikivectors: { url: "https://old.example" } } })
    );
    const r = await runInit(["--client", "cursor,opencode", "--keyless", "--force", "--workspace"], sb);
    assert.equal(r.code, 0, r.err);
    const cursorCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".cursor", "mcp.json"), "utf8"));
    assert.deepEqual(cursorCfg.mcpServers.wikivectors, { command: "npx", args: ["-y", "wikivectors"] });

    const ocCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, "opencode.json"), "utf8"));
    assert.deepEqual(ocCfg.mcp.wikivectors, {
      type: "remote",
      url: "https://wikivectors.com/mcp",
      oauth: false,
      headers: { "X-WikiVectors-Keyless": "1" },
      enabled: true,
    });
  } finally {
    sb.cleanup();
  }
});

test("init rejects unknown client names with exit 2", async () => {
  const sb = mkSandbox();
  try {
    const r = await runInit(["--client", "not-a-tool"], sb);
    assert.equal(r.code, 2);
    assert.match(r.err, /unknown client/i);
    assert.match(r.err, /cursor/);
  } finally {
    sb.cleanup();
  }
});
