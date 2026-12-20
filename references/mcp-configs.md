# 各主流 AI 客户端安装与 MCP 挂载速查

将整个 `croli-dispatch` 文件夹复制到对应 AI 客户端的 Skills 目录即可自动识别；如需挂载 MCP 工具（`croli_status` / `croli_dispatch` / `croli_result` / `croli_cancel`），把 `<SKILL_DIR>/scripts/croli-mcp-server.mjs` 配入对应宿主配置（需 Node.js `>= 18`）。

## 1. 前置检查（Croli 客户端侧）

确保 Croli 桌面端已登录，且 **设置 -> 更多设置 -> 命令行访问（Command-line access）** 处于开启状态。终端执行 `croli-cli status` 出现 `* ready` 即表示本机通道就绪。

## 2. 各 AI 客户端 Skill 目录与 MCP 配置模板

以下模板中的 `<SKILL_DIR>` 请替换为 `croli-dispatch` 实际存放路径；环境变量 `CROLI_CALLER_AGENT` 用于阻止该宿主把任务反向派回自身造成递归套娃。

### Antigravity
- **Skill 存放目录**：`~/.gemini/config/skills/croli-dispatch/`（或项目内 `.agents/skills/croli-dispatch/`）
- **MCP 配置文件**：`~/.gemini/config/mcp_config.json`

```json
{
  "mcpServers": {
    "croli": {
      "command": "node",
      "args": ["<SKILL_DIR>/scripts/croli-mcp-server.mjs"],
      "env": {
        "CROLI_CALLER_AGENT": "antigravity"
      }
    }
  }
}
```

### Claude Code / Claude Desktop
- **Skill 存放目录**：`~/.claude/skills/croli-dispatch/`（或项目内 `.claude/skills/croli-dispatch/`）
- **Claude Code 一键注册 MCP**：

```bash
claude mcp add croli -s user -e CROLI_CALLER_AGENT=claude_code -- node "<SKILL_DIR>/scripts/croli-mcp-server.mjs"
```

- **Claude Desktop 配置文件**（`claude_desktop_config.json`）：结构与上方 `mcpServers` JSON 相同，`CROLI_CALLER_AGENT` 设为 `claude_code`。

### OpenAI Codex CLI
- **Skill 存放目录**：`~/.codex/skills/croli-dispatch/`（或仓库内 `.agents/skills/croli-dispatch/`）
- **MCP 配置文件**：`~/.codex/config.toml`

```toml
[mcp_servers.croli]
command = "node"
args = ["<SKILL_DIR>/scripts/croli-mcp-server.mjs"]
env = { CROLI_CALLER_AGENT = "codex" }
```

### Cursor / Windsurf
- **Skill / Rule 存放目录**：项目 `.agents/skills/croli-dispatch/` 或 `.cursor/skills/croli-dispatch/`
- **MCP 配置文件**：`~/.cursor/mcp.json`（或 Windsurf `mcp_config.json`），结构与上方 `mcpServers` JSON 相同。

### Gemini CLI
- **Skill 存放目录**：`~/.gemini/skills/croli-dispatch/`（或项目 `.agents/skills/croli-dispatch/`）
- **MCP 配置文件**：`~/.gemini/settings.json` 中的 `mcpServers` 字段。

## 3. Croli 常用异构模型与实测耗时特性

具体可用列表以 `croli-cli agents` 及各 Agent 配置文件（如 `~/.codex/croli-model-catalog.json`）为准：

| Agent 标识 (`-a`) | 常用模型 (`-m`) | 适用推理档位 (`--effort`) | 实测响应特征与适用任务 |
| :--- | :--- | :--- | :--- |
| `codex` | `gpt-5.6-luna` | `low` ~ `max`（默认 `medium`） | 冷启动快（约 `10-20s`），适合快速探针、小脚本验证 |
| `codex` | `gpt-6.1-sol` / `gpt-5.6-sol` | `low` ~ `ultra` | 深度推理强（High 档约 `1.5-4m`），**务必配合 `--detach` 异步调用**，适合复杂模块实现与深度架构找茬 |
| `codex` | `codex-auto-review` | `medium` ~ `xhigh` | 专用于变更集与 PR 自动代码审查 |
| `claude_code` | 客户端当前默认模型 | 按 Agent 支持项 | 适合多文件重构、前端与工程结构整理、与 Codex 并行交叉对比 |
| `deepseek` | 客户端当前默认模型 | 按 Agent 支持项 | 适合低成本批量文本处理、算法推导与中文文档生成 |
