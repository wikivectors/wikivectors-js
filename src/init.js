// One-command MCP setup (`npx wikivectors init`) for AI coding tools and chat apps.
// Auto-detects installed tools, merges WikiVectors non-destructively into each config
// file (preserving every other server), and never prints raw API keys. Zero dependencies.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_BASE_URL } from "./index.js";

const INIT_HELP = `Set up WikiVectors MCP in your installed AI tools in one command.

  npx wikivectors init [options]

Options:
  --client <list>   Only configure specific tools (comma-separated or repeated):
                    claude-code, claude-desktop, cursor, vscode, codex,
                    gemini-cli, opencode, copilot-cli, lm-studio
  --key <key>       Use an API key (default: one-click OAuth at /mcp/connect)
  --keyless         Use keyless free tries (search and pages, 500/hour, no login)
  --workspace       Write workspace-local config for VS Code (.vscode/mcp.json)
                    and OpenCode (opencode.json)
  --force           Replace an existing wikivectors entry instead of skipping it
  --dry-run         Show what would change without writing any files
  --json            Print the result as JSON
  -h, --help        Show this help

Free key (1,000 searches/month, no card): https://wikivectors.com/account
Docs: https://wikivectors.com/docs/mcp
`;

function claudeDesktopPath(ctx) {
  if (ctx.platform === "darwin") {
    return path.join(ctx.home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  }
  if (ctx.platform === "win32") {
    return path.join(ctx.appData || path.join(ctx.home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  }
  return path.join(ctx.xdgConfig || path.join(ctx.home, ".config"), "Claude", "claude_desktop_config.json");
}

function stdioEntry(key) {
  const entry = { command: "npx", args: ["-y", "wikivectors"] };
  if (key) entry.env = { WIKIVECTORS_KEY: key };
  return entry;
}

export const CLIENTS = [
  {
    id: "claude-code",
    name: "Claude Code",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.home, ".claude.json"),
    detect: (ctx) => fs.existsSync(path.join(ctx.home, ".claude.json")) || fs.existsSync(path.join(ctx.home, ".claude")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return stdioEntry("");
      if (mode === "key") return { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { type: "http", url: `${base}/mcp/connect` };
    },
    nextStep: (mode) => (mode === "oauth" ? "Start Claude Code and run /mcp to sign in once." : "Restart Claude Code."),
  },
  {
    id: "claude-desktop",
    name: "Claude Desktop",
    format: "json",
    serverKey: "mcpServers",
    configPath: claudeDesktopPath,
    detect: (ctx) => fs.existsSync(path.dirname(claudeDesktopPath(ctx))),
    buildEntry: (mode, key) => stdioEntry(mode === "key" ? key : ""),
    nextStep: () => "Restart Claude Desktop.",
  },
  {
    id: "cursor",
    name: "Cursor",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.home, ".cursor", "mcp.json"),
    detect: (ctx) => fs.existsSync(path.join(ctx.home, ".cursor")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return stdioEntry("");
      if (mode === "key") return { url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { url: `${base}/mcp/connect` };
    },
    nextStep: (mode) => (mode === "oauth" ? "Reload Cursor and sign in when prompted." : "Reload Cursor."),
  },
  {
    id: "vscode",
    name: "VS Code",
    format: "json",
    serverKey: "servers",
    configPath: (ctx) => (ctx.workspace ? path.join(ctx.cwd, ".vscode", "mcp.json") : path.join(ctx.home, ".vscode", "mcp.json")),
    detect: (ctx) =>
      (ctx.workspace && fs.existsSync(path.join(ctx.cwd, ".vscode"))) ||
      fs.existsSync(path.join(ctx.home, ".vscode")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return { type: "stdio", command: "npx", args: ["-y", "wikivectors"] };
      if (mode === "key") return { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { type: "http", url: `${base}/mcp/connect` };
    },
    nextStep: (mode) => (mode === "oauth" ? "Open VS Code and approve the one-time email sign-in." : "Reload VS Code."),
  },
  {
    id: "codex",
    name: "OpenAI Codex",
    format: "toml",
    configPath: (ctx) => path.join(ctx.codexHome || path.join(ctx.home, ".codex"), "config.toml"),
    detect: (ctx) => fs.existsSync(ctx.codexHome || path.join(ctx.home, ".codex")),
    buildToml: (mode, key, base) => {
      if (mode === "keyless") {
        return '[mcp_servers.wikivectors]\ncommand = "npx"\nargs = ["-y", "wikivectors"]\n';
      }
      if (mode === "key") {
        return `[mcp_servers.wikivectors]\nurl = "${base}/mcp"\nbearer_token_env_var = "WIKIVECTORS_KEY"\n`;
      }
      return `[mcp_servers.wikivectors]\nurl = "${base}/mcp/connect"\n`;
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Run `codex mcp login wikivectors` or sign in on first use."
        : mode === "key"
          ? "Export WIKIVECTORS_KEY in your shell before running codex."
          : "Start Codex.",
  },
  {
    id: "gemini-cli",
    name: "Gemini CLI",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.home, ".gemini", "settings.json"),
    detect: (ctx) => fs.existsSync(path.join(ctx.home, ".gemini")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return stdioEntry("");
      if (mode === "key") return { httpUrl: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { httpUrl: `${base}/mcp/connect` };
    },
    nextStep: (mode) => (mode === "oauth" ? "Start Gemini CLI and run `/mcp auth wikivectors`." : "Restart Gemini CLI."),
  },
  {
    id: "opencode",
    name: "OpenCode",
    format: "json",
    serverKey: "mcp",
    configPath: (ctx) =>
      ctx.workspace
        ? path.join(ctx.cwd, "opencode.json")
        : path.join(ctx.xdgConfig || path.join(ctx.home, ".config"), "opencode", "opencode.json"),
    detect: (ctx) =>
      (ctx.workspace && fs.existsSync(path.join(ctx.cwd, "opencode.json"))) ||
      fs.existsSync(path.join(ctx.xdgConfig || path.join(ctx.home, ".config"), "opencode")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") {
        return { type: "remote", url: `${base}/mcp`, oauth: false, headers: { "X-WikiVectors-Keyless": "1" }, enabled: true };
      }
      if (mode === "key") {
        return { type: "remote", url: `${base}/mcp`, oauth: false, headers: { Authorization: `Bearer ${key}` }, enabled: true };
      }
      return { type: "remote", url: `${base}/mcp/connect`, enabled: true };
    },
    nextStep: (mode) => (mode === "oauth" ? "Run `opencode mcp auth wikivectors` to sign in once." : "Restart OpenCode."),
  },
  {
    id: "copilot-cli",
    name: "GitHub Copilot CLI",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.copilotHome || path.join(ctx.home, ".copilot"), "mcp-config.json"),
    detect: (ctx) => fs.existsSync(ctx.copilotHome || path.join(ctx.home, ".copilot")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return { type: "local", command: "npx", args: ["-y", "wikivectors"], tools: ["*"] };
      if (mode === "key") return { type: "http", url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` }, tools: ["*"] };
      return { type: "http", url: `${base}/mcp/connect`, tools: ["*"] };
    },
    nextStep: (mode) => (mode === "oauth" ? "Start Copilot CLI and sign in via /mcp." : "Start Copilot CLI."),
  },
  {
    id: "lm-studio",
    name: "LM Studio",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.home, ".lmstudio", "mcp.json"),
    detect: (ctx) => fs.existsSync(path.join(ctx.home, ".lmstudio")),
    buildEntry: (mode, key, base) => {
      if (mode === "key") return { url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return stdioEntry("");
    },
    nextStep: () => "Restart LM Studio.",
  },
];

const CLIENT_BY_ID = Object.fromEntries(CLIENTS.map((c) => [c.id, c]));

function parseInitArgs(argv) {
  const opts = { clients: [], key: "", keyless: false, force: false, dryRun: false, workspace: false, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") { opts.help = true; continue; }
    if (a === "--dry-run") { opts.dryRun = true; continue; }
    if (a === "--force") { opts.force = true; continue; }
    if (a === "--keyless") { opts.keyless = true; continue; }
    if (a === "--workspace") { opts.workspace = true; continue; }
    if (a === "--json") { opts.json = true; continue; }
    if (a === "--key" || a.startsWith("--key=")) {
      const val = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--key requires a value (e.g. --key wv_live_...).");
      opts.key = val.trim();
      continue;
    }
    if (a === "--client" || a === "--clients" || a.startsWith("--client=") || a.startsWith("--clients=")) {
      const val = a.includes("=") ? a.slice(a.indexOf("=") + 1) : argv[++i];
      if (!val) throw new Error("--client requires one or more tool names.");
      for (const name of val.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
        opts.clients.push(name);
      }
      continue;
    }
    throw new Error(`Unknown option "${a}". Run \`npx wikivectors init --help\` for options.`);
  }
  return opts;
}

function mergeJsonConfig(filePath, serverKey, entry, { force, dryRun }) {
  let cfg = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (raw) {
      try {
        cfg = JSON.parse(raw);
      } catch (e) {
        return { status: "error", reason: `Invalid JSON in ${filePath}: ${e.message}` };
      }
      if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
        return { status: "error", reason: `${filePath} does not contain a JSON object.` };
      }
    }
  }
  const servers = cfg[serverKey] && typeof cfg[serverKey] === "object" && !Array.isArray(cfg[serverKey]) ? cfg[serverKey] : {};
  if (Object.prototype.hasOwnProperty.call(servers, "wikivectors") && !force) {
    return { status: "skipped", reason: "already configured (use --force to replace)" };
  }
  if (dryRun) {
    return { status: "would_configure", reason: fs.existsSync(filePath) ? "would update existing file" : "would create file" };
  }
  cfg[serverKey] = { ...servers, wikivectors: entry };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  return { status: "configured" };
}

function mergeTomlConfig(filePath, section, { force, dryRun }) {
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  const hasSection = /^\s*\[mcp_servers\.wikivectors\]\s*$/m.test(existing);
  if (hasSection && !force) {
    return { status: "skipped", reason: "already configured (use --force to replace)" };
  }
  if (dryRun) {
    return { status: "would_configure", reason: existing ? "would update existing file" : "would create file" };
  }
  let next;
  if (hasSection) {
    next = existing.replace(/^\s*\[mcp_servers\.wikivectors\][\s\S]*?(?=^\s*\[|\s*$)/m, section.trimEnd() + "\n");
  } else {
    const prefix = existing.trimEnd();
    next = prefix ? `${prefix}\n\n${section}` : section;
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, next, "utf8");
  return { status: "configured" };
}

export function runInit(argv, { env = process.env, cwd = process.cwd(), platform = process.platform, stdout = process.stdout, stderr = process.stderr } = {}) {
  let opts;
  try {
    opts = parseInitArgs(argv);
  } catch (e) {
    stderr.write(`wikivectors init: ${e.message}\n`);
    return 2;
  }
  if (opts.help) {
    stdout.write(INIT_HELP);
    return 0;
  }
  if (opts.key && opts.keyless) {
    stderr.write("wikivectors init: pick either --key or --keyless, not both.\n");
    return 2;
  }
  for (const id of opts.clients) {
    if (!CLIENT_BY_ID[id]) {
      stderr.write(`wikivectors init: unknown client "${id}". Supported: ${CLIENTS.map((c) => c.id).join(", ")}\n`);
      return 2;
    }
  }

  const home = env.HOME || env.USERPROFILE || os.homedir();
  const ctx = {
    home,
    appData: env.APPDATA || "",
    xdgConfig: env.XDG_CONFIG_HOME || "",
    codexHome: env.CODEX_HOME || "",
    copilotHome: env.COPILOT_HOME || "",
    cwd,
    platform,
    workspace: opts.workspace,
  };
  const base = (env.WIKIVECTORS_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const mode = opts.keyless ? "keyless" : opts.key ? "key" : "oauth";

  const selected = opts.clients.length
    ? [...new Set(opts.clients)].map((id) => CLIENT_BY_ID[id])
    : CLIENTS.filter((c) => c.detect(ctx));

  const results = [];
  let hadError = false;
  for (const client of selected) {
    const filePath = client.configPath(ctx);
    const outcome =
      client.format === "toml"
        ? mergeTomlConfig(filePath, client.buildToml(mode, opts.key, base), opts)
        : mergeJsonConfig(filePath, client.serverKey, client.buildEntry(mode, opts.key, base), opts);
    if (outcome.status === "error") hadError = true;
    results.push({
      client: client.id,
      name: client.name,
      path: filePath,
      mode,
      status: outcome.status,
      ...(outcome.reason ? { reason: outcome.reason } : {}),
      nextStep: client.nextStep(mode),
    });
  }

  if (opts.json) {
    stdout.write(JSON.stringify({ mode, dryRun: opts.dryRun, results }, null, 2) + "\n");
    return hadError ? 1 : 0;
  }

  if (!selected.length) {
    stdout.write(
      "No supported AI tool config directories were detected automatically.\n" +
      `Specify one or more with --client (${CLIENTS.map((c) => c.id).join(", ")}):\n` +
      "  npx wikivectors init --client cursor,claude-code\n"
    );
    return 0;
  }

  if (opts.dryRun) stdout.write("Dry run — no files written.\n");
  for (const r of results) {
    const note = r.reason ? ` (${r.reason})` : "";
    stdout.write(`${r.status}: ${r.name} [${r.client}] -> ${r.path}${note}\n`);
  }
  const configured = results.filter((r) => r.status === "configured");
  if (configured.length && mode === "oauth") {
    stdout.write("\nNext: open your tool and approve the one-time email sign-in link (1,000 free searches/month, no card).\n");
  }
  return hadError ? 1 : 0;
}
