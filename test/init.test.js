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
        PI_CODING_AGENT_DIR: path.join(sandbox.home, ".pi", "agent"),
        OPENCLAW_STATE_DIR: path.join(sandbox.home, ".openclaw"),
        HERMES_HOME: path.join(sandbox.home, ".hermes"),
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
    assert.match(r.err, /openclaw/);
    assert.match(r.err, /hermes/);
    assert.match(r.err, /pi/);
    assert.match(r.err, /windsurf/);
    assert.match(r.err, /kiro/);
  } finally {
    sb.cleanup();
  }
});

test("init auto-detects and merges Pi, OpenClaw, Hermes, Windsurf, and Kiro non-destructively", async () => {
  const sb = mkSandbox();
  try {
    // Pi Coding Agent
    fs.mkdirSync(path.join(sb.home, ".pi", "agent"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".pi", "agent", "mcp.json"),
      JSON.stringify({
        $schema: "https://pi.dev/schemas/mcp.schema.json",
        mcpServers: { other: { url: "https://other.example/mcp" } },
      }, null, 2)
    );

    // OpenClaw (nested mcp.servers inside openclaw.json)
    fs.mkdirSync(path.join(sb.home, ".openclaw"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".openclaw", "openclaw.json"),
      JSON.stringify({
        gateway: { mode: "local" },
        mcp: {
          servers: {
            docs: { url: "https://docs.example/mcp", transport: "streamable-http", enabled: true },
          },
        },
      }, null, 2)
    );

    // Hermes Agent (config.yaml with existing mcp_servers and trailing top-level section)
    fs.mkdirSync(path.join(sb.home, ".hermes"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".hermes", "config.yaml"),
      [
        "# Hermes config",
        "model: claude-sonnet",
        "mcp_servers:",
        "  existing_tool:",
        '    url: "https://existing.example/mcp"',
        "terminal:",
        "  backend: local",
        "",
      ].join("\n")
    );

    // Windsurf
    fs.mkdirSync(path.join(sb.home, ".codeium", "windsurf"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".codeium", "windsurf", "mcp_config.json"),
      JSON.stringify({ mcpServers: { keep: { serverUrl: "https://keep.example/mcp" } } }, null, 2)
    );

    // Kiro
    fs.mkdirSync(path.join(sb.home, ".kiro", "settings"), { recursive: true });
    fs.writeFileSync(
      path.join(sb.home, ".kiro", "settings", "mcp.json"),
      JSON.stringify({ mcpServers: { keep: { url: "https://keep.example/mcp" } } }, null, 2)
    );

    const r = await runInit(["--json"], sb);
    assert.equal(r.code, 0, r.err);
    const report = JSON.parse(r.out);
    const byId = Object.fromEntries(report.results.map((x) => [x.client, x]));
    for (const id of ["pi", "openclaw", "hermes", "windsurf", "kiro"]) {
      assert.equal(byId[id]?.status, "configured", `${id} should be configured`);
    }

    // Pi preserves $schema & sibling server, adds OAuth /mcp/connect
    const piCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".pi", "agent", "mcp.json"), "utf8"));
    assert.equal(piCfg.$schema, "https://pi.dev/schemas/mcp.schema.json");
    assert.deepEqual(piCfg.mcpServers.other, { url: "https://other.example/mcp" });
    assert.equal(piCfg.mcpServers.wikivectors.url, "https://wikivectors.com/mcp/connect");
    assert.equal(typeof piCfg.mcpServers.wikivectors.description, "string");

    // OpenClaw preserves gateway & sibling server under mcp.servers
    const clawCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".openclaw", "openclaw.json"), "utf8"));
    assert.deepEqual(clawCfg.gateway, { mode: "local" });
    assert.deepEqual(clawCfg.mcp.servers.docs, {
      url: "https://docs.example/mcp",
      transport: "streamable-http",
      enabled: true,
    });
    assert.deepEqual(clawCfg.mcp.servers.wikivectors, {
      url: "https://wikivectors.com/mcp/connect",
      transport: "streamable-http",
      auth: "oauth",
      enabled: true,
    });

    // Hermes preserves comment, model, existing_tool, and trailing terminal block
    const hermesYaml = fs.readFileSync(path.join(sb.home, ".hermes", "config.yaml"), "utf8");
    assert.match(hermesYaml, /# Hermes config/);
    assert.match(hermesYaml, /model: claude-sonnet/);
    assert.match(hermesYaml, /  existing_tool:\n    url: "https:\/\/existing\.example\/mcp"/);
    assert.match(hermesYaml, /  wikivectors:\n    url: "https:\/\/wikivectors\.com\/mcp\/connect"\n    auth: "oauth"/);
    assert.match(hermesYaml, /\nterminal:\n  backend: local/);

    // Windsurf uses serverUrl and preserves sibling
    const wsCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".codeium", "windsurf", "mcp_config.json"), "utf8"));
    assert.deepEqual(wsCfg.mcpServers.keep, { serverUrl: "https://keep.example/mcp" });
    assert.deepEqual(wsCfg.mcpServers.wikivectors, { serverUrl: "https://wikivectors.com/mcp/connect" });

    // Kiro uses url and preserves sibling
    const kiroCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".kiro", "settings", "mcp.json"), "utf8"));
    assert.deepEqual(kiroCfg.mcpServers.keep, { url: "https://keep.example/mcp" });
    assert.deepEqual(kiroCfg.mcpServers.wikivectors, { url: "https://wikivectors.com/mcp/connect" });

    // Re-running without --force skips all 5 cleanly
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

test("init --key and --workspace work for pi, openclaw, hermes, windsurf, kiro without echoing key", async () => {
  const sb = mkSandbox();
  try {
    const secret = "wv_live_secret_5clients_42";
    const r = await runInit(
      ["--client", "pi,openclaw,hermes,windsurf,kiro", "--key", secret, "--workspace"],
      sb
    );
    assert.equal(r.code, 0, r.err);
    assert.equal(r.out.includes(secret), false, "stdout must never echo raw API key");
    assert.equal(r.err.includes(secret), false, "stderr must never echo raw API key");

    // Workspace paths for Pi (.pi/mcp.json) and Kiro (.kiro/settings/mcp.json)
    const piCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, ".pi", "mcp.json"), "utf8"));
    assert.equal(piCfg.mcpServers.wikivectors.url, "https://wikivectors.com/mcp");
    assert.deepEqual(piCfg.mcpServers.wikivectors.headers, { Authorization: `Bearer ${secret}` });

    const kiroCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, ".kiro", "settings", "mcp.json"), "utf8"));
    assert.deepEqual(kiroCfg.mcpServers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
    });

    const clawCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".openclaw", "openclaw.json"), "utf8"));
    assert.deepEqual(clawCfg.mcp.servers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      transport: "streamable-http",
      headers: { Authorization: `Bearer ${secret}` },
      enabled: true,
    });

    const hermesYaml = fs.readFileSync(path.join(sb.home, ".hermes", "config.yaml"), "utf8");
    assert.match(hermesYaml, /^mcp_servers:\n  wikivectors:\n    url: "https:\/\/wikivectors\.com\/mcp"\n    headers:\n      Authorization: "Bearer wv_live_secret_5clients_42"\n$/);

    const wsCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".codeium", "windsurf", "mcp_config.json"), "utf8"));
    assert.deepEqual(wsCfg.mcpServers.wikivectors, {
      serverUrl: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
    });
  } finally {
    sb.cleanup();
  }
});

test("init --keyless --force replaces Hermes wikivectors entry cleanly across YAML edge cases", async () => {
  const sb = mkSandbox();
  try {
    // Case 1: empty inline mcp_servers: {}
    fs.mkdirSync(path.join(sb.home, ".hermes"), { recursive: true });
    const cfgPath = path.join(sb.home, ".hermes", "config.yaml");
    fs.writeFileSync(cfgPath, "model: gpt-5\nmcp_servers: {}\nterminal:\n  backend: local\n");

    const r1 = await runInit(["--client", "hermes,pi,openclaw,windsurf,kiro", "--keyless"], sb);
    assert.equal(r1.code, 0, r1.err);

    const yaml1 = fs.readFileSync(cfgPath, "utf8");
    assert.match(yaml1, /model: gpt-5\nmcp_servers:\n  wikivectors:\n    url: "https:\/\/wikivectors\.com\/mcp"\n    headers:\n      X-WikiVectors-Keyless: "1"\nterminal:\n  backend: local\n/);

    // Pi & OpenClaw keyless use X-WikiVectors-Keyless header; Windsurf & Kiro use stdio npx
    const piCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".pi", "agent", "mcp.json"), "utf8"));
    assert.deepEqual(piCfg.mcpServers.wikivectors.headers, { "X-WikiVectors-Keyless": "1" });
    const clawCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".openclaw", "openclaw.json"), "utf8"));
    assert.deepEqual(clawCfg.mcp.servers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      transport: "streamable-http",
      headers: { "X-WikiVectors-Keyless": "1" },
      enabled: true,
    });
    const wsCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".codeium", "windsurf", "mcp_config.json"), "utf8"));
    assert.deepEqual(wsCfg.mcpServers.wikivectors, { command: "npx", args: ["-y", "wikivectors"] });
    const kiroCfg = JSON.parse(fs.readFileSync(path.join(sb.home, ".kiro", "settings", "mcp.json"), "utf8"));
    assert.deepEqual(kiroCfg.mcpServers.wikivectors, { command: "npx", args: ["-y", "wikivectors"] });

    // Case 2: --force replaces wikivectors between two sibling servers without disturbing either
    fs.writeFileSync(
      cfgPath,
      [
        "mcp_servers:",
        "  alpha:",
        '    url: "https://alpha.example/mcp"',
        "  wikivectors:",
        '    url: "https://old.example/mcp"',
        "    headers:",
        '      Authorization: "Bearer old"',
        "  zeta:",
        '    command: "npx"',
        "other_section:",
        "  enabled: true",
        "",
      ].join("\n")
    );
    const r2 = await runInit(["--client", "hermes", "--force"], sb);
    assert.equal(r2.code, 0, r2.err);
    const yaml2 = fs.readFileSync(cfgPath, "utf8");
    assert.match(yaml2, /  alpha:\n    url: "https:\/\/alpha\.example\/mcp"/);
    assert.match(yaml2, /  wikivectors:\n    url: "https:\/\/wikivectors\.com\/mcp\/connect"\n    auth: "oauth"/);
    assert.match(yaml2, /  zeta:\n    command: "npx"/);
    assert.match(yaml2, /\nother_section:\n  enabled: true/);
    assert.equal(yaml2.includes("https://old.example/mcp"), false);
  } finally {
    sb.cleanup();
  }
});

test("init respects OPENCLAW_CONFIG_PATH and fails safely on invalid openclaw.json", async () => {
  const sb = mkSandbox();
  try {
    const customPath = path.join(sb.base, "custom-openclaw.json");
    fs.writeFileSync(customPath, "{ not valid json");
    const r = await runInit(["--client", "openclaw", "--json"], sb, { OPENCLAW_CONFIG_PATH: customPath });
    assert.equal(r.code, 1);
    const report = JSON.parse(r.out);
    assert.equal(report.results[0].status, "error");
    assert.equal(fs.readFileSync(customPath, "utf8"), "{ not valid json");
  } finally {
    sb.cleanup();
  }
});

test("init auto-detects Goose, Zed, and Cline and merges OAuth configs non-destructively", async () => {
  const sb = mkSandbox();
  try {
    const expectedGooseDir =
      process.platform === "win32"
        ? path.join(sb.appData, "Block", "goose", "config")
        : path.join(sb.home, ".config", "goose");
    fs.mkdirSync(expectedGooseDir, { recursive: true });
    const gooseCfgPath = path.join(expectedGooseDir, "config.yaml");
    fs.writeFileSync(
      gooseCfgPath,
      [
        "GOOSE_PROVIDER: anthropic",
        "extensions:",
        "  developer:",
        "    enabled: true",
        "    type: builtin",
        "    name: developer",
        "",
      ].join("\n")
    );

    const expectedZedDir =
      process.platform === "win32"
        ? path.join(sb.appData, "Zed")
        : path.join(sb.home, ".config", "zed");
    fs.mkdirSync(expectedZedDir, { recursive: true });
    const zedCfgPath = path.join(expectedZedDir, "settings.json");
    fs.writeFileSync(
      zedCfgPath,
      [
        "{",
        "  // Zed settings with JSONC comments and trailing commas",
        '  "theme": "One Dark",',
        '  "docs_url": "https://example.com/keep", /* keep URL intact */',
        '  "context_servers": {',
        '    "other": {',
        '      "url": "https://other.example/mcp",',
        "    },",
        "  },",
        "}",
      ].join("\n")
    );

    const clineDir = path.join(sb.home, ".cline", "data", "settings");
    fs.mkdirSync(clineDir, { recursive: true });
    const clineCfgPath = path.join(clineDir, "cline_mcp_settings.json");
    fs.writeFileSync(
      clineCfgPath,
      JSON.stringify({ mcpServers: { existing: { type: "streamableHttp", url: "https://existing.example/mcp" } } }, null, 2)
    );

    const r = await runInit(["--json"], sb);
    assert.equal(r.code, 0, r.err);
    const report = JSON.parse(r.out);
    assert.deepEqual(
      report.results.map((x) => x.client).sort(),
      ["cline", "goose", "zed"]
    );
    for (const item of report.results) {
      assert.equal(item.status, "configured", item.client);
    }

    const gooseYaml = fs.readFileSync(gooseCfgPath, "utf8");
    assert.match(gooseYaml, /^GOOSE_PROVIDER: anthropic\n/);
    assert.match(gooseYaml, /  developer:\n    enabled: true/);
    assert.match(
      gooseYaml,
      /  wikivectors:\n    name: WikiVectors\n    type: streamable_http\n    uri: "https:\/\/wikivectors\.com\/mcp\/connect"\n    enabled: true\n    timeout: 300/
    );

    const zedCfg = JSON.parse(fs.readFileSync(zedCfgPath, "utf8"));
    assert.equal(zedCfg.theme, "One Dark");
    assert.equal(zedCfg.docs_url, "https://example.com/keep");
    assert.deepEqual(zedCfg.context_servers.other, { url: "https://other.example/mcp" });
    assert.deepEqual(zedCfg.context_servers.wikivectors, { url: "https://wikivectors.com/mcp/connect" });

    const clineCfg = JSON.parse(fs.readFileSync(clineCfgPath, "utf8"));
    assert.deepEqual(clineCfg.mcpServers.existing, { type: "streamableHttp", url: "https://existing.example/mcp" });
    assert.deepEqual(clineCfg.mcpServers.wikivectors, {
      type: "streamableHttp",
      url: "https://wikivectors.com/mcp/connect",
      disabled: false,
      autoApprove: [],
    });
  } finally {
    sb.cleanup();
  }
});

test("init supports --key, --keyless, --workspace, --force, and env overrides for Goose, Zed, and Cline", async () => {
  const sb = mkSandbox();
  try {
    const secret = "wv_live_secret_gzc_99";
    const customGooseDir = path.join(sb.base, "custom-goose");
    const customClinePath = path.join(sb.base, "custom-cline", "cline_mcp_settings.json");

    const rKey = await runInit(
      ["--client", "goose,zed,cline", "--key", secret, "--workspace"],
      sb,
      { GOOSE_CONFIG_DIR: customGooseDir, CLINE_MCP_SETTINGS_PATH: customClinePath }
    );
    assert.equal(rKey.code, 0, rKey.err);
    assert.equal(rKey.out.includes(secret), false);
    assert.equal(rKey.err.includes(secret), false);

    const gooseKeyYaml = fs.readFileSync(path.join(customGooseDir, "config.yaml"), "utf8");
    assert.match(
      gooseKeyYaml,
      /^extensions:\n  wikivectors:\n    name: WikiVectors\n    type: streamable_http\n    uri: "https:\/\/wikivectors\.com\/mcp"\n    headers:\n      Authorization: "Bearer wv_live_secret_gzc_99"\n    enabled: true\n    timeout: 300\n$/
    );

    const zedWsCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, ".zed", "settings.json"), "utf8"));
    assert.deepEqual(zedWsCfg.context_servers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
    });

    const clineKeyCfg = JSON.parse(fs.readFileSync(customClinePath, "utf8"));
    assert.deepEqual(clineKeyCfg.mcpServers.wikivectors, {
      type: "streamableHttp",
      url: "https://wikivectors.com/mcp",
      headers: { Authorization: `Bearer ${secret}` },
      disabled: false,
      autoApprove: [],
    });

    // Re-run without --force skips all 3 cleanly
    const rSkip = await runInit(
      ["--client", "goose,zed,cline", "--workspace", "--json"],
      sb,
      { GOOSE_CONFIG_DIR: customGooseDir, CLINE_MCP_SETTINGS_PATH: customClinePath }
    );
    assert.equal(rSkip.code, 0, rSkip.err);
    for (const item of JSON.parse(rSkip.out).results) {
      assert.equal(item.status, "skipped", item.client);
    }

    // --keyless --force replaces all 3 with keyless headers
    const rKeyless = await runInit(
      ["--client", "goose,zed,cline", "--keyless", "--workspace", "--force"],
      sb,
      { GOOSE_CONFIG_DIR: customGooseDir, CLINE_MCP_SETTINGS_PATH: customClinePath }
    );
    assert.equal(rKeyless.code, 0, rKeyless.err);

    const gooseKeylessYaml = fs.readFileSync(path.join(customGooseDir, "config.yaml"), "utf8");
    assert.match(gooseKeylessYaml, /X-WikiVectors-Keyless: "1"/);
    assert.equal(gooseKeylessYaml.includes(secret), false);

    const zedKeylessCfg = JSON.parse(fs.readFileSync(path.join(sb.cwd, ".zed", "settings.json"), "utf8"));
    assert.deepEqual(zedKeylessCfg.context_servers.wikivectors, {
      url: "https://wikivectors.com/mcp",
      headers: { "X-WikiVectors-Keyless": "1" },
    });

    const clineKeylessCfg = JSON.parse(fs.readFileSync(customClinePath, "utf8"));
    assert.deepEqual(clineKeylessCfg.mcpServers.wikivectors, {
      type: "streamableHttp",
      url: "https://wikivectors.com/mcp",
      headers: { "X-WikiVectors-Keyless": "1" },
      disabled: false,
      autoApprove: [],
    });
  } finally {
    sb.cleanup();
  }
});

test("init detects VS Code Cline globalStorage and --help mentions goose, zed, cline", async () => {
  const sb = mkSandbox();
  try {
    const vsCodeClineDir =
      process.platform === "win32"
        ? path.join(sb.appData, "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings")
        : process.platform === "darwin"
          ? path.join(sb.home, "Library", "Application Support", "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings")
          : path.join(sb.home, ".config", "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings");
    fs.mkdirSync(vsCodeClineDir, { recursive: true });

    const r = await runInit(["--json"], sb);
    assert.equal(r.code, 0, r.err);
    const report = JSON.parse(r.out);
    assert.equal(report.results.length, 1);
    assert.equal(report.results[0].client, "cline");
    assert.equal(report.results[0].path, path.join(vsCodeClineDir, "cline_mcp_settings.json"));
    assert.equal(report.results[0].status, "configured");

    const rHelp = await runInit(["--help"], sb);
    assert.equal(rHelp.code, 0, rHelp.err);
    for (const kw of ["goose", "zed", "cline", ".zed/settings.json"]) {
      assert.equal(rHelp.out.includes(kw), true, `missing ${kw} in init --help`);
    }
  } finally {
    sb.cleanup();
  }
});
