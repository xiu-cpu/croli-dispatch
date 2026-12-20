#!/usr/bin/env node
/**
 * Universal Official Croli Desktop MCP Bridge (Zero-Dependency Stdio Server)
 *
 * Compatible with Antigravity, Claude Code, Claude Desktop, OpenAI Codex CLI,
 * Cursor, Windsurf, Cline, and Gemini CLI across Windows, macOS, and Linux.
 *
 * Exclusively drives Croli via its official `croli-cli` command-line interface.
 * Never reads `auth.json`, never extracts API keys, and never touches internal pipes.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SERVER_NAME = "croli";
const SERVER_VERSION = "1.0.0";
const SUPPORTED_PROTOCOLS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);
const DEFAULT_MAX_CHARS = 16000;

function resolveCroliCli() {
  const home = os.homedir();
  const candidates = [
    process.env.CROLI_CLI_PATH,
    process.platform === "win32" &&
      process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, "Croli", "cli", "bin", "croli-cli.exe"),
    process.platform === "win32" &&
      process.env.LOCALAPPDATA &&
      path.join(process.env.LOCALAPPDATA, "Programs", "Croli", "resources", "bin", "x64", "croli-cli.exe"),
    process.platform === "darwin" && "/Applications/Croli.app/Contents/Resources/bin/croli-cli",
    process.platform !== "win32" && path.join(home, ".local", "bin", "croli-cli"),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return process.platform === "win32" ? "croli-cli.exe" : "croli-cli";
}

function truncateText(text, maxChars = DEFAULT_MAX_CHARS) {
  const str = String(text ?? "");
  if (str.length <= maxChars) return str;
  const head = Math.floor(maxChars * 0.75);
  const tail = maxChars - head;
  return (
    str.slice(0, head) +
    `\n\n...[truncated ${str.length - maxChars} chars to protect context window; pass output_file to save full output]...\n\n` +
    str.slice(-tail)
  );
}

function runCli(args, { stdinText = null, timeoutMs = 315000 } = {}) {
  const cli = resolveCroliCli();
  return new Promise((resolve) => {
    const child = spawn(cli, args, {
      stdio: [stdinText !== null ? "pipe" : "ignore", "pipe", "pipe"],
      windowsHide: true,
      env: { ...process.env, NO_COLOR: "1" },
    });

    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            try {
              child.kill();
            } catch {}
          }, timeoutMs)
        : null;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: `${stderr}\n${err.message}`.trim(), timedOut, cli });
    });

    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? -1, stdout: stdout.trim(), stderr: stderr.trim(), timedOut, cli });
    });

    if (stdinText !== null && child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(stdinText, "utf8");
    }
  });
}

function parseJsonLines(raw) {
  if (!raw) return [];
  const items = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      items.push(JSON.parse(trimmed));
    } catch {
      items.push({ raw_line: trimmed });
    }
  }
  return items;
}

function durationToMs(durStr, fallbackMs = 310000) {
  if (!durStr || typeof durStr !== "string") return fallbackMs;
  const m = durStr.trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h)?$/i);
  if (!m) return fallbackMs;
  const val = parseFloat(m[1]);
  const unit = (m[2] || "s").toLowerCase();
  const mult = unit === "ms" ? 1 : unit === "m" ? 60000 : unit === "h" ? 3600000 : 1000;
  return Math.ceil(val * mult) + 10000;
}

const TOOLS = [
  {
    name: "croli_status",
    description:
      "Check Croli Desktop official CLI connectivity, active endpoint status, installed/enabled agents (codex, claude_code, deepseek, etc.), and configured assistants.",
    inputSchema: {
      type: "object",
      properties: {
        ensure_open: {
          type: "boolean",
          description: "If true and Croli Desktop is not running, start Croli via `croli-cli open` and wait until ready.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "croli_dispatch",
    description:
      "Officially dispatch a coding, analysis, review, or execution task to Croli Desktop via `croli-cli run`. " +
      "Lead AI acts as Architect/Reviewer (specifies target workspace, exact files, constraints, and verifies results), while Croli agents execute subtasks. " +
      "Common agents: `codex` (models e.g. `gpt-6.1-sol` [deep, ~2-5m], `gpt-5.6-sol`, `gpt-5.6-luna` [fast, ~10-20s], `codex-auto-review`; efforts: `low`..`ultra`), `claude_code`, `deepseek`. " +
      "For deep reasoning models or multi-file tasks (>60s), set `detach: true` and poll with `croli_result` to avoid MCP tool call timeouts.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: {
          type: "string",
          description: "Complete self-contained instructions, target files, constraints, and acceptance criteria.",
        },
        workspace: {
          type: "string",
          description: "Absolute working directory path for Croli to operate in. Defaults to CROLI_DEFAULT_WORKSPACE or current working directory.",
        },
        agent: {
          type: "string",
          description: "Target Croli agent slug: `codex` (default), `claude_code`, `deepseek`, etc.",
        },
        agents: {
          type: "array",
          items: { type: "string" },
          description: "Optional list of multiple agent slugs (e.g. ['codex', 'claude_code']) to run the same prompt in parallel inside Croli.",
        },
        assistant: {
          type: "string",
          description: "Optional named Croli Assistant role/ID instead of raw agent slug.",
        },
        model: {
          type: "string",
          description: "Optional model slug as listed by the target agent (e.g. `gpt-6.1-sol`, `gpt-5.6-luna`).",
        },
        effort: {
          type: "string",
          enum: ["low", "medium", "high", "xhigh", "max", "ultra"],
          description: "Optional reasoning effort level.",
        },
        mode: {
          type: "string",
          description: "Optional session mode, e.g. `plan` or `acceptEdits`.",
        },
        permissions: {
          type: "string",
          enum: ["reads", "allow", "wait", "deny", "fail"],
          description:
            "Permission policy: `reads` (read/search only, safe review), `allow` (full execution access, default), `wait` (manual approval in Croli UI).",
        },
        title: {
          type: "string",
          description: "Conversation title preserved in Croli Desktop sidebar.",
        },
        open_in_croli: {
          type: "boolean",
          description: "If true, opens/focuses the live conversation in Croli Desktop window (`--open`).",
        },
        detach: {
          type: "boolean",
          description: "If true, returns `run_id` immediately without waiting; collect later via `croli_result`.",
        },
        timeout: {
          type: "string",
          description: "Run timeout duration (e.g. `90s`, `5m`, `30m`). Defaults to `5m` when synchronous.",
        },
        worktree: {
          type: "string",
          description: "Optional git worktree branch name (`--worktree=NAME`) to isolate Croli's edits in a sibling worktree.",
        },
        output_file: {
          type: "string",
          description: "Optional file path where Croli also writes the full untruncated reply (`-o`).",
        },
        max_output_chars: {
          type: "integer",
          description: `Truncate returned reply text to at most this many characters (default ${DEFAULT_MAX_CHARS}).`,
        },
        allow_self_agent: {
          type: "boolean",
          description: "Safety override: false by default to block dispatching back to CROLI_CALLER_AGENT (defaults to `antigravity` if unset) to prevent recursion.",
        },
      },
      required: ["prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "croli_result",
    description:
      "Fetch or wait for the result of an asynchronous Croli run started with `detach: true` (via `croli-cli result`). Never cancels the run if `wait` expires.",
    inputSchema: {
      type: "object",
      properties: {
        run_id: {
          type: "string",
          description: "The run ID (or >=8 character prefix) returned by `croli_dispatch`.",
        },
        wait: {
          type: "string",
          description: "How long to wait before returning current status (e.g. `15s`, `45s`). Defaults to `30s`.",
        },
        output_file: {
          type: "string",
          description: "Optional file path to save the full final reply.",
        },
        max_output_chars: {
          type: "integer",
          description: `Maximum reply characters returned in context (default ${DEFAULT_MAX_CHARS}).`,
        },
      },
      required: ["run_id"],
      additionalProperties: false,
    },
  },
  {
    name: "croli_cancel",
    description: "Cancel an active Croli run by its `run_id` (via official `croli-cli cancel`).",
    inputSchema: {
      type: "object",
      properties: {
        run_id: {
          type: "string",
          description: "The run ID (or >=8 character prefix) to cancel.",
        },
      },
      required: ["run_id"],
      additionalProperties: false,
    },
  },
];

function formatRunRecord(rec, maxChars) {
  if (!rec || typeof rec !== "object" || "raw_line" in rec) return rec;
  const status = rec.subtype || rec.state || rec.type;
  const out = {
    run_id: rec.run_id,
    status,
    is_error: Boolean(rec.is_error),
    agent: rec.agent,
    effective: rec.launch?.effective ?? null,
    conversation_id: rec.conversation_id,
    link: rec.link,
    duration_ms: rec.duration_ms,
    stop_reason: rec.stop_reason,
    permission_denials: rec.permission_denials ?? [],
    result: truncateText(rec.result ?? "", maxChars),
  };
  if (status === "still_running" || rec.state === "running") {
    out.still_running = true;
    out.hint = "Task is still running in Croli Desktop; call `croli_result` again with `wait` (e.g. '45s') until status becomes 'success'.";
  }
  return out;
}

async function handleStatus(args = {}) {
  if (args.ensure_open) {
    await runCli(["open", "-q", "--no-color"], { timeoutMs: 45000 });
  }
  const [statusRes, agentsRes, assistantsRes] = await Promise.all([
    runCli(["status", "--no-color"], { timeoutMs: 15000 }),
    runCli(["agents", "--no-color"], { timeoutMs: 15000 }),
    runCli(["assistants", "--no-color"], { timeoutMs: 15000 }),
  ]);

  const payload = {
    cli_binary: statusRes.cli,
    ready: statusRes.code === 0 && statusRes.stdout.includes("ready"),
    status_output: statusRes.stdout || statusRes.stderr,
    agents_output: agentsRes.stdout || agentsRes.stderr,
    assistants_output: assistantsRes.stdout || assistantsRes.stderr,
  };

  return {
    isError: statusRes.code !== 0,
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

async function handleDispatch(args = {}) {
  const prompt = String(args.prompt ?? "").trim();
  if (!prompt) {
    return {
      isError: true,
      content: [{ type: "text", text: "Error: `prompt` is required and cannot be empty." }],
    };
  }

  const targetAgents =
    Array.isArray(args.agents) && args.agents.length > 0
      ? args.agents.map((a) => String(a).trim()).filter(Boolean)
      : args.assistant
        ? []
        : [String(args.agent || "codex").trim()];

  const callerSlug = String(process.env.CROLI_CALLER_AGENT || "").trim().toLowerCase();
  if (!args.allow_self_agent && callerSlug && targetAgents.some((a) => a.toLowerCase() === callerSlug)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Blocked recursive dispatch back to caller agent \`${callerSlug}\`. Choose another Croli agent or explicitly set \`allow_self_agent: true\`.`,
        },
      ],
    };
  }

  const workspace = args.workspace
    ? String(args.workspace)
    : process.env.CROLI_DEFAULT_WORKSPACE || process.cwd();
  const permissions = args.permissions ? String(args.permissions) : "allow";
  const detach = Boolean(args.detach);
  const timeout = args.timeout ? String(args.timeout) : detach ? "" : "5m";
  const maxChars =
    Number.isInteger(args.max_output_chars) && args.max_output_chars > 500
      ? args.max_output_chars
      : DEFAULT_MAX_CHARS;

  const cliArgs = ["run", "-w", workspace, "--permissions", permissions, "--no-color", "-q"];

  for (const slug of targetAgents) cliArgs.push("-a", slug);
  if (args.assistant) cliArgs.push("-A", String(args.assistant));
  if (args.model) cliArgs.push("-m", String(args.model));
  if (args.effort) cliArgs.push("--effort", String(args.effort));
  if (args.mode) cliArgs.push("--mode", String(args.mode));
  if (args.title) cliArgs.push("--title", String(args.title));
  if (args.open_in_croli) cliArgs.push("--open");
  if (args.worktree) cliArgs.push(`--worktree=${String(args.worktree)}`);
  if (args.output_file) cliArgs.push("-o", String(args.output_file));

  if (detach) {
    cliArgs.push("--detach");
  } else {
    cliArgs.push("--output-format", "json");
    if (timeout) cliArgs.push("--timeout", timeout);
  }
  cliArgs.push("-p", "-");

  const execTimeoutMs = detach ? 30000 : durationToMs(timeout, 315000);
  let res = await runCli(cliArgs, { stdinText: prompt, timeoutMs: execTimeoutMs });

  if (res.code !== 0 && /no runtime|not running|cannot reach|endpoint/i.test(`${res.stderr} ${res.stdout}`)) {
    await runCli(["open", "-q", "--no-color"], { timeoutMs: 45000 });
    res = await runCli(cliArgs, { stdinText: prompt, timeoutMs: execTimeoutMs });
  }

  if (detach) {
    const lines = res.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    return {
      isError: res.code !== 0,
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              detached: true,
              exit_code: res.code,
              run_ids: lines,
              workspace,
              agents: targetAgents,
              stderr: res.stderr || undefined,
              next_step: lines.length
                ? `Call croli_result with run_id="${lines[0]}" to check or wait for completion.`
                : "Check stderr for launch failure.",
            },
            null,
            2
          ),
        },
      ],
    };
  }

  const records = parseJsonLines(res.stdout).map((r) => formatRunRecord(r, maxChars));
  const payload =
    records.length === 1
      ? records[0]
      : {
          exit_code: res.code,
          timed_out: res.timedOut,
          runs: records,
          raw_stdout: records.length === 0 ? truncateText(res.stdout, maxChars) : undefined,
          stderr: res.stderr ? truncateText(res.stderr, 4000) : undefined,
        };

  return {
    isError: res.code !== 0 || res.timedOut || (records.length === 1 && Boolean(records[0]?.is_error)),
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

async function handleResult(args = {}) {
  const runId = String(args.run_id ?? "").trim();
  if (!runId) {
    return { isError: true, content: [{ type: "text", text: "Error: `run_id` is required." }] };
  }
  const wait = args.wait ? String(args.wait) : "30s";
  const maxChars =
    Number.isInteger(args.max_output_chars) && args.max_output_chars > 500
      ? args.max_output_chars
      : DEFAULT_MAX_CHARS;

  const cliArgs = ["result", runId, "--wait", wait, "--output-format", "json", "--no-color", "-q"];
  if (args.output_file) cliArgs.push("-o", String(args.output_file));

  const res = await runCli(cliArgs, { timeoutMs: durationToMs(wait, 45000) });
  const records = parseJsonLines(res.stdout).map((r) => formatRunRecord(r, maxChars));
  const payload =
    records.length === 1
      ? records[0]
      : {
          run_id: runId,
          exit_code: res.code,
          records,
          raw_stdout: records.length === 0 ? truncateText(res.stdout, maxChars) : undefined,
          stderr: res.stderr ? truncateText(res.stderr, 4000) : undefined,
        };

  return {
    isError: res.code !== 0 && records.length === 0,
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

async function handleCancel(args = {}) {
  const runId = String(args.run_id ?? "").trim();
  if (!runId) {
    return { isError: true, content: [{ type: "text", text: "Error: `run_id` is required." }] };
  }
  const res = await runCli(["cancel", "--json", "--no-color", "-q", runId], { timeoutMs: 15000 });
  const parsed = parseJsonLines(res.stdout);
  return {
    isError: res.code !== 0,
    content: [
      {
        type: "text",
        text: JSON.stringify(
          parsed[0] ?? { run_id: runId, exit_code: res.code, stdout: res.stdout, stderr: res.stderr },
          null,
          2
        ),
      },
    ],
  };
}

// --- Dual-Framing JSON-RPC 2.0 Stdio Transport (Newline JSON + Content-Length) ---

let framingMode = null;

function sendMessage(msg) {
  const json = JSON.stringify(msg);
  if (framingMode === "content-length") {
    const byteLen = Buffer.byteLength(json, "utf8");
    process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
  } else {
    process.stdout.write(`${json}\n`);
  }
}

async function handleRpc(req) {
  if (!req || typeof req !== "object") return;
  const { id, method, params } = req;
  const isNotification = id === undefined;

  try {
    if (method === "initialize") {
      const clientVer = params?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOLS.has(clientVer) ? clientVer : "2025-03-26";
      if (!isNotification) {
        sendMessage({
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
            instructions:
              "Official Croli Desktop MCP bridge via `croli-cli`. Use `croli_dispatch` to assign independent coding or cross-review tasks to Croli agents, and `croli_result` to collect detached runs.",
          },
        });
      }
      return;
    }

    if (method === "notifications/initialized" || method === "notifications/cancelled") return;
    if (method === "ping") {
      if (!isNotification) sendMessage({ jsonrpc: "2.0", id, result: {} });
      return;
    }
    if (method === "tools/list") {
      if (!isNotification) sendMessage({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
      return;
    }
    if (method === "resources/list") {
      if (!isNotification) sendMessage({ jsonrpc: "2.0", id, result: { resources: [] } });
      return;
    }
    if (method === "prompts/list") {
      if (!isNotification) sendMessage({ jsonrpc: "2.0", id, result: { prompts: [] } });
      return;
    }

    if (method === "tools/call") {
      const name = params?.name;
      const toolArgs = params?.arguments ?? {};
      let result;
      if (name === "croli_status") result = await handleStatus(toolArgs);
      else if (name === "croli_dispatch") result = await handleDispatch(toolArgs);
      else if (name === "croli_result") result = await handleResult(toolArgs);
      else if (name === "croli_cancel") result = await handleCancel(toolArgs);
      else {
        if (!isNotification) {
          sendMessage({ jsonrpc: "2.0", id, error: { code: -32602, message: `Unknown tool: ${name}` } });
        }
        return;
      }
      if (!isNotification) sendMessage({ jsonrpc: "2.0", id, result });
      return;
    }

    if (!isNotification) {
      sendMessage({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    }
  } catch (err) {
    if (!isNotification) {
      sendMessage({ jsonrpc: "2.0", id, error: { code: -32603, message: err?.message || String(err) } });
    }
  }
}

let buffer = Buffer.alloc(0);

function drainBuffer() {
  while (buffer.length > 0) {
    let start = 0;
    while (start < buffer.length && (buffer[start] === 0x0d || buffer[start] === 0x0a || buffer[start] === 0x20)) {
      start++;
    }
    if (start > 0 && framingMode !== "content-length") {
      buffer = buffer.subarray(start);
      if (buffer.length === 0) break;
    }

    const prefix = buffer.subarray(0, Math.min(buffer.length, 20)).toString("ascii");
    if (framingMode === "content-length" || /^Content-Length:/i.test(prefix)) {
      framingMode = "content-length";
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) break;
      const headerStr = buffer.subarray(0, headerEnd).toString("ascii");
      const m = headerStr.match(/Content-Length:\s*(\d+)/i);
      if (!m) {
        buffer = buffer.subarray(headerEnd + 4);
        continue;
      }
      const bodyLen = parseInt(m[1], 10);
      const totalLen = headerEnd + 4 + bodyLen;
      if (buffer.length < totalLen) break;
      const bodyStr = buffer.subarray(headerEnd + 4, totalLen).toString("utf8");
      buffer = buffer.subarray(totalLen);
      try {
        void handleRpc(JSON.parse(bodyStr));
      } catch {}
    } else {
      if (!framingMode) framingMode = "line";
      const nlIndex = buffer.indexOf(0x0a);
      if (nlIndex === -1) break;
      const lineStr = buffer.subarray(0, nlIndex).toString("utf8").trim();
      buffer = buffer.subarray(nlIndex + 1);
      if (!lineStr) continue;
      try {
        void handleRpc(JSON.parse(lineStr));
      } catch {}
    }
  }
}

process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  drainBuffer();
});

process.stdin.on("end", () => {
  process.exit(0);
});
