# croli-dispatch

全 AI 通用 **Croli** 官方外部调度技能（Skill）与零依赖本地标准 **MCP** 桥接服务，支持 Antigravity、Claude Code / Claude Desktop、OpenAI Codex CLI、Cursor / Windsurf、Cline 与 Gemini CLI（Windows / macOS / Linux）。

当前主控 AI 担任架构师与验收方，通过 Croli 官方开放的 `croli-cli` 通道，将独立编码、批量单测、文档核对或异构交叉代码审查（Code Review）任务派发给 Croli 桌面端内已接入的异构智能体（如 `codex`、`claude_code`、`deepseek` 等）执行。

## 核心特性

- **仅走官方合规通道**：完全通过 Croli 桌面端正式开放的 `croli-cli` 通信，不读取 `auth.json`、不提取 API 令牌、不触碰内部命名管道。
- **零依赖跨平台 MCP 服务**：[`scripts/croli-mcp-server.mjs`](./scripts/croli-mcp-server.mjs) 仅依赖 Node.js 内置模块（`>= 18`），自动兼容 Newline JSON 与 `Content-Length` 双帧传输。
- **防同源递归保护**：支持通过环境变量 `CROLI_CALLER_AGENT` 拦截将任务反向派回当前宿主自身的递归循环。
- **异步解耦与输出控量**：支持 `detach: true` 异步派发与 `croli_result` 轮询（避免深度推理任务触发 MCP 超时），并支持 `output_file` 将长报告落盘以保护上下文窗口。
- **双通道降级兼容**：已挂载 MCP 时直接调用工具；未挂载 MCP 的客户端可按 [`SKILL.md`](./SKILL.md) 提供的 PowerShell / Bash 标准输入管道模板免配置直调 `croli-cli`。

## 目录结构

```text
croli-dispatch/
├── SKILL.md                     # 通用调度规范、派单颗粒度判断、CLI 模板与避坑指南
├── references/
│   └── mcp-configs.md           # 各主流 AI 客户端 Skill 路径与 MCP 挂载配置速查
├── scripts/
│   └── croli-mcp-server.mjs     # 零依赖 Node.js Stdio MCP 桥接服务
├── LICENSE                      # MIT License
└── README.md
```

## 快速开始

### 1. 前置条件

- 已安装并登录 **Croli 桌面端**，且在 **设置 -> 更多设置 -> 命令行访问（Command-line access）** 中启用命令行通道。
- 终端运行 `croli-cli status` 显示 `* ready`。
- 若使用 MCP 桥接服务，本机需安装 **Node.js `>= 18`**。

### 2. 安装 Skill

将本仓库克隆或复制到对应 AI 客户端的 Skills 目录（文件夹名建议保持为 `croli-dispatch`）：

```bash
git clone https://github.com/xiu-cpu/croli-dispatch.git croli-dispatch
```

常见客户端 Skill 目录：

| 客户端 | 推荐目录 |
| :--- | :--- |
| Antigravity | `~/.gemini/config/skills/croli-dispatch/` 或项目 `.agents/skills/croli-dispatch/` |
| Claude Code | `~/.claude/skills/croli-dispatch/` 或项目 `.claude/skills/croli-dispatch/` |
| OpenAI Codex CLI | `~/.codex/skills/croli-dispatch/` 或项目 `.agents/skills/croli-dispatch/` |
| Cursor / Windsurf | `.agents/skills/croli-dispatch/` 或 `.cursor/skills/croli-dispatch/` |
| Gemini CLI | `~/.gemini/skills/croli-dispatch/` 或项目 `.agents/skills/croli-dispatch/` |

### 3. 挂载 MCP 服务（可选，推荐）

以标准 `mcpServers` JSON 配置为例（将 `<SKILL_DIR>` 替换为实际路径，并把 `CROLI_CALLER_AGENT` 设为当前宿主标识）：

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

各客户端完整配置模板（含 Claude Code 一键命令、Codex TOML 配置与常用模型实测耗时）见 [references/mcp-configs.md](./references/mcp-configs.md)。

## MCP 工具一览

| 工具名 | 作用 |
| :--- | :--- |
| `croli_status` | 检查 `croli-cli` 连通性、已启用 Agent 与 Assistant 列表；支持 `ensure_open: true` 自动拉起桌面端 |
| `croli_dispatch` | 通过 `croli-cli run` 派发同步或异步（`detach: true`）任务，支持多 Agent 并行、`--worktree` 隔离与权限策略控制 |
| `croli_result` | 轮询或等待异步任务完成（`--wait`），自动识别 `still_running` 状态而不误判退出码 |
| `croli_cancel` | 按 `run_id` 取消正在执行的 Croli 任务 |

## 详细规程与踩坑说明

派单边界判断、跨平台 UTF-8 管道传参、权限参数陷阱与独立验收流程请直接阅读 [SKILL.md](./SKILL.md)。

## License

[MIT](./LICENSE) © 2026 xiu-cpu
