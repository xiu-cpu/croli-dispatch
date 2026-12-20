---
name: croli-dispatch
description: "通过 Croli 官方命令行通道（croli-cli）或本地标准 MCP 桥接服务，由当前主控 AI 统筹拆解任务、调度 Croli 内已接入的异构智能体（Codex、Claude Code、DeepSeek 等）执行子任务或交叉代码审查并完成独立验收。当用户要求调用 Croli 干活、利用 Croli 免费模型额度分担重任务、或为任意 AI 客户端挂载 Croli 外部 MCP 调度时激活；几十行内的顺手小改或需高频多轮对话确认的交互排障不启用本技能。"
metadata:
  version: "1.0.0"
  short-description: "Universal Croli official CLI & MCP orchestration guide for all AI agents"
---

# Croli 官方外部调度与异构协作经验指南（全 AI 通用）

当前 AI 担任**主控架构师与验收方**（负责方案拆解、明确边界与事后验证），将独立耗时的执行或交叉审查任务通过 Croli 官方 `croli-cli` 派发给 Croli 桌面端内的异构模型完成。各主流 AI 客户端的 MCP 挂载与安装位置见 [references/mcp-configs.md](./references/mcp-configs.md)。

## 一、 合规与防死循环红线

1. **只走官方外部 CLI 端点**：仅通过 Croli“设置 -> 更多设置 -> 命令行访问”正式开放的 `croli-cli` 与本机桌面端通信（由 CLI 自动读取私有 `endpoint-*.json`）。**严禁**读取 `auth.json`、提取 `ds.croli.net` 令牌私调接口，**严禁**强连 Croli 内部子进程专用的 `croli-delegation` 命名管道（内置 `croli-mcp` 仅限 Croli 进程树内部委托）。
2. **禁止同源反向自递归**：派发时必须显式指定异构目标 `-a <slug>`（如 `codex`、`claude_code`、`deepseek`），**严禁**把任务派回当前宿主自身的 Agent 标识（例如在 Antigravity 内禁派 `antigravity`，在 Claude Code 内避免无隔离派回挂载了同套自动派发规则的 `claude_code`），防止无限递归套娃。

## 二、 派单颗粒度判断（避开冷启动与无状态损耗）

`croli-cli` 每次 `run` 都会在 Croli 客户端**新建独立无状态会话**（不支持 `--resume` 在原会话连续追问），且每次均需冷启动子 Agent 进程（实测快速模型 `gpt-5.6-luna` 约 `10-20s`，深度推理模型 `gpt-6.1-sol` High 约 `90-180s`）。

- **适合派发**：独立模块/脚本开发、批量单测生成、长文档核对、主控 AI 完成编码后的**异构交叉 Code Review**（可在单次命令中重复传 `-a codex -a claude_code` 并行双审）。
- **禁止派发**：几十行内的顺手改动、或者需求未定需边改边问的交互式调试，直接在当前主控 AI 内完成更快。
- **一次性给足上下文**：因无法原会话追问，Prompt 必须一次性写清目标工作目录、涉及文件的相对路径、约束条件与可执行的验收标准。

## 三、 双通道调用规程（优先 MCP，无 MCP 退回 CLI 管道）

### 通道 A：通过本地 MCP 桥接工具调用（推荐）
若当前环境已挂载 `croli` MCP 服务（内置零依赖跨平台脚本见 [scripts/croli-mcp-server.mjs](./scripts/croli-mcp-server.mjs)）：
1. 首次调用先跑 `croli_status` 确认 `ready: true` 及已安装 Agent 列表（若桌面端未启动可传 `ensure_open: true` 自动拉起）。
2. 短平快核查（如 `model: "gpt-5.6-luna"`）可同步调用 `croli_dispatch`；凡使用 `gpt-6.1-sol`（`high`/`xhigh`/`ultra`）或预计耗时超过 `60s` 的编码任务，**必须设置 `detach: true`** 立即获取 `run_id`，防止阻塞或触发宿主 MCP 工具超时。
3. 使用 `croli_result`（建议 `wait: "45s"`）轮询回收异步任务；若返回 `still_running: true` 说明仍在正常执行，继续调用 `croli_result` 直至 `status: "success"`，需要中止则调 `croli_cancel`。

### 通道 B：任意带终端工具的 AI 免配置直调 `croli-cli`
未配置 MCP 时，按顺序定位二进制：`CROLI_CLI_PATH` -> 系统 `PATH` 中的 `croli-cli` -> Windows `%LOCALAPPDATA%\Croli\cli\bin\croli-cli.exe` -> macOS `/Applications/Croli.app/Contents/Resources/bin/croli-cli`。

**跨平台无损传参铁律**：多行、含代码块、引号、美元符或中文的 Prompt **必须通过 UTF-8 标准输入管道配合 `-p -` 传入**，严禁直接拼接到命令行参数（规避 Windows PowerShell 引号转义破坏与命令长度截断）。

PowerShell 异步派发与轮询模板：
```powershell
$cli = if (Get-Command croli-cli -ErrorAction SilentlyContinue) { "croli-cli" } else { "$env:LOCALAPPDATA\Croli\cli\bin\croli-cli.exe" }
$runId = @"
请审查当前仓库最近一次提交的边界条件与潜在异常，只读勿改文件，按严重度输出问题清单。
"@ | & $cli run -w "<TARGET_WORKSPACE>" -a codex -m gpt-6.1-sol --effort high --permissions reads --title "异构交叉审查" --detach -q --no-color -p -

& $cli result $runId.Trim() --wait 45s --output-format json -q --no-color
```

Bash / zsh 异步派发与轮询模板：
```bash
RUN_ID=$(cat <<'EOF' | croli-cli run -w "<TARGET_WORKSPACE>" -a codex -m gpt-6.1-sol --effort high --permissions reads --title "异构交叉审查" --detach -q --no-color -p -
请审查当前仓库最近一次提交的边界条件与潜在异常，只读勿改文件，按严重度输出问题清单。
EOF
)
croli-cli result "$RUN_ID" --wait 45s --output-format json -q --no-color
```

## 四、 实战踩坑与验收闭环

1. **默认权限静默拒绝陷阱**：`croli-cli` 默认 `--permissions deny` 会拒绝一切工具请求。只读分析/代码审查传 `--permissions reads`；需要写文件或执行命令（如 Codex 依赖 `unified_exec` 跑测试）**必须显式传 `--permissions allow`**；高敏动作传 `wait` 交由用户在 Croli 窗口手动点允许。
2. **`result` 轮询非零退出码陷阱**：当异步任务尚未跑完而 `--wait` 到期时，`croli-cli result` **进程退出码为 `1`**，同时在 `stdout` 输出 `{"type":"status","state":"running","subtype":"still_running"}`。**严禁仅凭退出码非零判定任务失败**，必须先解析 JSON 中的 `subtype` / `state`。
3. **输出控量与落盘**：当预计 Croli 会输出长篇报告时，附加 `-o <FILE>`（或 MCP `output_file`）将完整正文直写磁盘，终端/上下文仅摘要读取关键结论，避免撑爆主控 AI 上下文窗口。
4. **隔离修改与独立验收**：派发多文件改动任务时，在 Git 仓库下优先加 `--worktree=<branch_name>` 让 Croli 在相邻独立工作树上施工；Croli 返回 `success` 后，主控 AI **必须亲自核查 `git status` / `git diff` 并实跑语法或单测校验**，确认无误后再合入或向用户交差。
