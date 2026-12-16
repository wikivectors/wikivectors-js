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
                    gemini-cli, opencode, pi, copilot-cli, openclaw,
                    hermes, windsurf, kiro, goose, zed, cline, lm-studio
  --key <key>       Use an API key (default: one-click OAuth at /mcp/connect)
  --keyless         Use keyless free tries (search and pages, 500/hour, no login)
  --workspace       Write workspace-local config for VS Code (.vscode/mcp.json),
                    OpenCode (opencode.json), Pi (.pi/mcp.json),
                    Kiro (.kiro/settings/mcp.json), and Zed (.zed/settings.json)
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

function gooseConfigPath(ctx) {
  if (ctx.gooseConfigDir) return path.join(ctx.gooseConfigDir, "config.yaml");
  if (ctx.platform === "win32") {
    return path.join(ctx.appData || path.join(ctx.home, "AppData", "Roaming"), "Block", "goose", "config", "config.yaml");
  }
  return path.join(ctx.xdgConfig || path.join(ctx.home, ".config"), "goose", "config.yaml");
}

function zedGlobalPath(ctx) {
  if (ctx.platform === "win32") {
    return path.join(ctx.appData || path.join(ctx.home, "AppData", "Roaming"), "Zed", "settings.json");
  }
  return path.join(ctx.xdgConfig || path.join(ctx.home, ".config"), "zed", "settings.json");
}

function vsCodeClineSettingsPath(ctx) {
  let base;
  if (ctx.platform === "darwin") {
    base = path.join(ctx.home, "Library", "Application Support");
  } else if (ctx.platform === "win32") {
    base = ctx.appData || path.join(ctx.home, "AppData", "Roaming");
  } else {
    base = ctx.xdgConfig || path.join(ctx.home, ".config");
  }
  return path.join(base, "Code", "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
}

function clineConfigPath(ctx) {
  if (ctx.clineSettingsPath) return ctx.clineSettingsPath;
  const vsPath = vsCodeClineSettingsPath(ctx);
  if (fs.existsSync(path.dirname(vsPath)) || fs.existsSync(vsPath)) return vsPath;
  return path.join(ctx.home, ".cline", "data", "settings", "cline_mcp_settings.json");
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
    id: "pi",
    name: "Pi Coding Agent",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) =>
      ctx.workspace
        ? path.join(ctx.cwd, ".pi", "mcp.json")
        : path.join(ctx.piAgentDir || path.join(ctx.home, ".pi", "agent"), "mcp.json"),
    detect: (ctx) =>
      (ctx.workspace && fs.existsSync(path.join(ctx.cwd, ".pi"))) ||
      fs.existsSync(ctx.piAgentDir || path.join(ctx.home, ".pi", "agent")) ||
      fs.existsSync(path.join(ctx.home, ".pi")),
    buildEntry: (mode, key, base) => {
      const description =
        "Fresh English Wikipedia: search, cited answers, claim checks, facts, tables, and edits.";
      if (mode === "keyless") {
        return { url: `${base}/mcp`, headers: { "X-WikiVectors-Keyless": "1" }, description };
      }
      if (mode === "key") {
        return { url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` }, description };
      }
      return { url: `${base}/mcp/connect`, description };
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Run `pi mcp login wikivectors` (or `/mcp login wikivectors` inside Pi) to sign in once."
        : "Run `pi mcp list` or restart Pi.",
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
    id: "openclaw",
    name: "OpenClaw",
    format: "json",
    serverPath: ["mcp", "servers"],
    configPath: (ctx) =>
      ctx.openclawConfig || path.join(ctx.openclawStateDir || path.join(ctx.home, ".openclaw"), "openclaw.json"),
    detect: (ctx) =>
      (Boolean(ctx.openclawConfig) && fs.existsSync(ctx.openclawConfig)) ||
      fs.existsSync(ctx.openclawStateDir || path.join(ctx.home, ".openclaw")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") {
        return {
          url: `${base}/mcp`,
          transport: "streamable-http",
          headers: { "X-WikiVectors-Keyless": "1" },
          enabled: true,
        };
      }
      if (mode === "key") {
        return {
          url: `${base}/mcp`,
          transport: "streamable-http",
          headers: { Authorization: `Bearer ${key}` },
          enabled: true,
        };
      }
      return {
        url: `${base}/mcp/connect`,
        transport: "streamable-http",
        auth: "oauth",
        enabled: true,
      };
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Run `openclaw mcp login wikivectors` (or click Sign in under Settings -> MCP)."
        : "Run `openclaw mcp doctor wikivectors --probe` to verify.",
  },
  {
    id: "hermes",
    name: "Hermes Agent",
    format: "yaml",
    sectionKey: "mcp_servers",
    configPath: (ctx) => path.join(ctx.hermesHome || path.join(ctx.home, ".hermes"), "config.yaml"),
    detect: (ctx) => fs.existsSync(ctx.hermesHome || path.join(ctx.home, ".hermes")),
    buildYamlLines: (mode, key, base) => {
      if (mode === "keyless") {
        return [
          "wikivectors:",
          `  url: ${JSON.stringify(`${base}/mcp`)}`,
          "  headers:",
          '    X-WikiVectors-Keyless: "1"',
        ];
      }
      if (mode === "key") {
        return [
          "wikivectors:",
          `  url: ${JSON.stringify(`${base}/mcp`)}`,
          "  headers:",
          `    Authorization: ${JSON.stringify(`Bearer ${key}`)}`,
        ];
      }
      return [
        "wikivectors:",
        `  url: ${JSON.stringify(`${base}/mcp/connect`)}`,
        '  auth: "oauth"',
      ];
    },
    nextStep: (mode) =>
      mode === "oauth" ? "Run `hermes mcp login wikivectors` to sign in once." : "Restart Hermes (or run `hermes mcp list`).",
  },
  {
    id: "windsurf",
    name: "Windsurf",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) => path.join(ctx.home, ".codeium", "windsurf", "mcp_config.json"),
    detect: (ctx) => fs.existsSync(path.join(ctx.home, ".codeium", "windsurf")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return stdioEntry("");
      if (mode === "key") return { serverUrl: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { serverUrl: `${base}/mcp/connect` };
    },
    nextStep: () => "Click Refresh in Windsurf's Cascade MCP panel (or restart Windsurf).",
  },
  {
    id: "kiro",
    name: "Kiro",
    format: "json",
    serverKey: "mcpServers",
    configPath: (ctx) =>
      ctx.workspace
        ? path.join(ctx.cwd, ".kiro", "settings", "mcp.json")
        : path.join(ctx.home, ".kiro", "settings", "mcp.json"),
    detect: (ctx) =>
      (ctx.workspace && fs.existsSync(path.join(ctx.cwd, ".kiro"))) ||
      fs.existsSync(path.join(ctx.home, ".kiro")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") return stdioEntry("");
      if (mode === "key") return { url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      return { url: `${base}/mcp/connect` };
    },
    nextStep: (mode) =>
      mode === "oauth" ? "Reload Kiro's MCP servers and sign in when prompted." : "Reload Kiro's MCP servers.",
  },
  {
    id: "goose",
    name: "Goose",
    format: "yaml",
    sectionKey: "extensions",
    configPath: gooseConfigPath,
    detect: (ctx) => fs.existsSync(path.dirname(gooseConfigPath(ctx))),
    buildYamlLines: (mode, key, base) => {
      if (mode === "keyless") {
        return [
          "wikivectors:",
          "  name: WikiVectors",
          "  type: streamable_http",
          `  uri: ${JSON.stringify(`${base}/mcp`)}`,
          "  headers:",
          '    X-WikiVectors-Keyless: "1"',
          "  enabled: true",
          "  timeout: 300",
        ];
      }
      if (mode === "key") {
        return [
          "wikivectors:",
          "  name: WikiVectors",
          "  type: streamable_http",
          `  uri: ${JSON.stringify(`${base}/mcp`)}`,
          "  headers:",
          `    Authorization: ${JSON.stringify(`Bearer ${key}`)}`,
          "  enabled: true",
          "  timeout: 300",
        ];
      }
      return [
        "wikivectors:",
        "  name: WikiVectors",
        "  type: streamable_http",
        `  uri: ${JSON.stringify(`${base}/mcp/connect`)}`,
        "  enabled: true",
        "  timeout: 300",
      ];
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Start Goose (or open Extensions in Goose Desktop) and approve the one-time email sign-in."
        : "Restart Goose (or run `goose session`).",
  },
  {
    id: "zed",
    name: "Zed",
    format: "json",
    serverKey: "context_servers",
    configPath: (ctx) => (ctx.workspace ? path.join(ctx.cwd, ".zed", "settings.json") : zedGlobalPath(ctx)),
    detect: (ctx) =>
      (ctx.workspace && fs.existsSync(path.join(ctx.cwd, ".zed"))) || fs.existsSync(path.dirname(zedGlobalPath(ctx))),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") {
        return { url: `${base}/mcp`, headers: { "X-WikiVectors-Keyless": "1" } };
      }
      if (mode === "key") {
        return { url: `${base}/mcp`, headers: { Authorization: `Bearer ${key}` } };
      }
      return { url: `${base}/mcp/connect` };
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Open Zed (Settings -> AI -> MCP Servers) and approve the one-time email sign-in."
        : "Open Zed and check Settings -> AI -> MCP Servers.",
  },
  {
    id: "cline",
    name: "Cline",
    format: "json",
    serverKey: "mcpServers",
    configPath: clineConfigPath,
    detect: (ctx) =>
      (Boolean(ctx.clineSettingsPath) && fs.existsSync(ctx.clineSettingsPath)) ||
      fs.existsSync(path.dirname(vsCodeClineSettingsPath(ctx))) ||
      fs.existsSync(path.join(ctx.home, ".cline")),
    buildEntry: (mode, key, base) => {
      if (mode === "keyless") {
        return {
          type: "streamableHttp",
          url: `${base}/mcp`,
          headers: { "X-WikiVectors-Keyless": "1" },
          disabled: false,
          autoApprove: [],
        };
      }
      if (mode === "key") {
        return {
          type: "streamableHttp",
          url: `${base}/mcp`,
          headers: { Authorization: `Bearer ${key}` },
          disabled: false,
          autoApprove: [],
        };
      }
      return {
        type: "streamableHttp",
        url: `${base}/mcp/connect`,
        disabled: false,
        autoApprove: [],
      };
    },
    nextStep: (mode) =>
      mode === "oauth"
        ? "Open Cline (MCP Servers -> Authorize OAuth, or run `cline mcp`) to sign in once."
        : "Reload Cline's MCP Servers panel (or run `cline mcp`).",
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

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function stripJsonCommentsAndTrailingCommas(raw) {
  let noComments = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      noComments += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      noComments += ch;
    } else if (ch === "/" && raw[i + 1] === "/") {
      i += 1;
      while (i + 1 < raw.length && raw[i + 1] !== "\n") i += 1;
    } else if (ch === "/" && raw[i + 1] === "*") {
      i += 2;
      while (i < raw.length && !(raw[i] === "*" && raw[i + 1] === "/")) i += 1;
      i += 1;
    } else {
      noComments += ch;
    }
  }

  let out = "";
  inString = false;
  escaped = false;
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === ",") {
      let j = i + 1;
      while (j < noComments.length && /\s/.test(noComments[j])) j += 1;
      if (j < noComments.length && (noComments[j] === "}" || noComments[j] === "]")) {
        continue;
      }
      out += ch;
    } else {
      out += ch;
    }
  }
  return out;
}

function mergeJsonConfig(filePath, serverPath, entry, { force, dryRun }) {
  const keys = Array.isArray(serverPath) ? serverPath : [serverPath];
  let cfg = {};
  if (fs.existsSync(filePath)) {
    const raw = fs.readFileSync(filePath, "utf8").trim();
    if (raw) {
      try {
        cfg = JSON.parse(raw);
      } catch (e) {
        try {
          cfg = JSON.parse(stripJsonCommentsAndTrailingCommas(raw));
        } catch {
          return { status: "error", reason: `Invalid JSON in ${filePath}: ${e.message}` };
        }
      }
      if (!isPlainObject(cfg)) {
        return { status: "error", reason: `${filePath} does not contain a JSON object.` };
      }
    }
  }
  let parent = cfg;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (parent[k] !== undefined && !isPlainObject(parent[k])) {
      return { status: "error", reason: `${filePath} has a non-object "${k}" field.` };
    }
    if (!isPlainObject(parent[k])) parent[k] = {};
    parent = parent[k];
  }
  const leafKey = keys[keys.length - 1];
  if (parent[leafKey] !== undefined && !isPlainObject(parent[leafKey])) {
    return { status: "error", reason: `${filePath} has a non-object "${leafKey}" field.` };
  }
  const servers = isPlainObject(parent[leafKey]) ? parent[leafKey] : {};
  if (Object.prototype.hasOwnProperty.call(servers, "wikivectors") && !force) {
    return { status: "skipped", reason: "already configured (use --force to replace)" };
  }
  if (dryRun) {
    return { status: "would_configure", reason: fs.existsSync(filePath) ? "would update existing file" : "would create file" };
  }
  parent[leafKey] = { ...servers, wikivectors: entry };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  return { status: "configured" };
}

function lineIndent(line) {
  const m = line.match(/^(\s*)/);
  return m ? m[1].length : 0;
}

function isBlankOrComment(line) {
  const t = line.trim();
  return t === "" || t.startsWith("#");
}

function mergeYamlServerConfig(filePath, sectionKey, entryLines, { force, dryRun }) {
  const exists = fs.existsSync(filePath);
  const raw = exists ? fs.readFileSync(filePath, "utf8").replace(/\r\n/g, "\n") : "";
  const lines = raw === "" ? [] : raw.replace(/\n$/, "").split("\n");

  const secRe = new RegExp(`^${sectionKey}\\s*:(.*)$`);
  let secIdx = -1;
  let inlineVal = "";
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(secRe);
    if (m) {
      secIdx = i;
      inlineVal = m[1].replace(/#.*$/, "").trim();
      break;
    }
  }

  const formatEntry = (indent) => entryLines.map((l) => " ".repeat(indent) + l);

  if (secIdx === -1) {
    if (dryRun) {
      return { status: "would_configure", reason: exists ? "would update existing file" : "would create file" };
    }
    const block = [`${sectionKey}:`, ...formatEntry(2)];
    const outLines = lines.length ? [...lines, ...(lines[lines.length - 1].trim() === "" ? [] : [""]), ...block] : block;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, outLines.join("\n") + "\n", "utf8");
    return { status: "configured" };
  }

  if (inlineVal !== "" && inlineVal !== "{}" && inlineVal !== "null" && inlineVal !== "~") {
    return {
      status: "error",
      reason: `Inline ${sectionKey} value in ${filePath} is not a YAML block mapping.`,
    };
  }

  // Find end of the top-level section (first non-blank, non-comment line at indent 0).
  let secEnd = lines.length;
  for (let i = secIdx + 1; i < lines.length; i++) {
    if (!isBlankOrComment(lines[i]) && lineIndent(lines[i]) === 0) {
      secEnd = i;
      break;
    }
  }

  // Determine the section's direct-child indentation (smallest positive indent in section, default 2).
  let childIndent = null;
  for (let i = secIdx + 1; i < secEnd; i++) {
    if (!isBlankOrComment(lines[i])) {
      const ind = lineIndent(lines[i]);
      if (ind > 0 && (childIndent === null || ind < childIndent)) childIndent = ind;
    }
  }
  const indent = childIndent ?? 2;

  // Locate an existing direct child named "wikivectors".
  let entryStart = -1;
  for (let i = secIdx + 1; i < secEnd; i++) {
    if (!isBlankOrComment(lines[i]) && lineIndent(lines[i]) === indent && /^\s*wikivectors\s*:/.test(lines[i])) {
      entryStart = i;
      break;
    }
  }

  if (entryStart !== -1) {
    if (!force) {
      return { status: "skipped", reason: "already configured (use --force to replace)" };
    }
    if (dryRun) {
      return { status: "would_configure", reason: "would update existing file" };
    }
    let entryEnd = secEnd;
    for (let i = entryStart + 1; i < secEnd; i++) {
      if (!isBlankOrComment(lines[i]) && lineIndent(lines[i]) <= indent) {
        entryEnd = i;
        break;
      }
    }
    // Keep trailing blank lines right before the next sibling or top-level section.
    while (entryEnd > entryStart + 1 && lines[entryEnd - 1].trim() === "") {
      entryEnd--;
    }
    const nextLines = [...lines.slice(0, entryStart), ...formatEntry(indent), ...lines.slice(entryEnd)];
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, nextLines.join("\n") + "\n", "utf8");
    return { status: "configured" };
  }

  if (dryRun) {
    return { status: "would_configure", reason: "would update existing file" };
  }

  const nextLines = [...lines];
  if (inlineVal !== "") {
    nextLines[secIdx] = `${sectionKey}:`;
  }
  // Insert right after the last non-blank line inside this section.
  let insertAt = secIdx + 1;
  for (let i = secEnd - 1; i > secIdx; i--) {
    if (nextLines[i].trim() !== "") {
      insertAt = i + 1;
      break;
    }
  }
  nextLines.splice(insertAt, 0, ...formatEntry(indent));
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, nextLines.join("\n") + "\n", "utf8");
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
    piAgentDir: env.PI_CODING_AGENT_DIR || "",
    openclawStateDir: env.OPENCLAW_STATE_DIR || "",
    openclawConfig: env.OPENCLAW_CONFIG_PATH || "",
    hermesHome: env.HERMES_HOME || "",
    gooseConfigDir: env.GOOSE_CONFIG_DIR || "",
    clineSettingsPath: env.CLINE_MCP_SETTINGS_PATH || "",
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
        : client.format === "yaml"
          ? mergeYamlServerConfig(filePath, client.sectionKey, client.buildYamlLines(mode, opts.key, base), opts)
          : mergeJsonConfig(filePath, client.serverPath || client.serverKey, client.buildEntry(mode, opts.key, base), opts);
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
