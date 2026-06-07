<p align="center">
  <img src="assets/wencore-icon-512.png" width="112" alt="WenCoreAI logo" />
</p>

<h1 align="center">WenCoreAI</h1>

<p align="center">
  具备电脑体检、存储分析、工具调用和安全文件执行能力的桌面 AI 助手。
</p>

WenCoreAI 不只是把扫描结果发给大模型。它将 AI 对话、本机只读工具、结构化文件操作方案、安全确认、备份回滚和审计日志组合为一套完整的桌面执行流程。

## 核心能力

- AI 默认启动页：持久对话、新对话、Markdown 流式输出、停止生成和实时执行日志。
- 二阶段 Agent：第一阶段理解意图并调用本机只读工具，第二阶段结合真实结果回答并生成待确认操作方案。
- 最小上下文：天气、翻译和通用知识不附加电脑数据；存储、硬件、软件等问题只查询必要摘要。
- 文件执行：创建目录，创建或修改文本、代码、DOCX、PDF、ZIP 和任意 Base64 二进制。
- 媒体生成：为每个 AI 服务商独立配置图片、音频和视频模型、端点、协议与超时。
- EXE 保存：校验 MZ、PE 文件头、架构、大小和 SHA-256，仅允许保存，绝不运行。
- 存储分析：单盘、整机和指定目录扫描，展示目录热力图、分类、Top 大文件和路径大小。
- 电脑体检：实时 CPU、内存、磁盘、软件、启动项、游戏库、重复文件和硬件健康数据。
- SQLite 持久化：保存配置、扫描快照、性能趋势、会话、工具调用、操作方案和审计记录。

<img width="2540" height="1501" alt="WenCoreAI dashboard" src="https://github.com/user-attachments/assets/62641207-af89-414e-898f-4dfbbd4b6ad6" />

<img width="2517" height="1471" alt="WenCoreAI storage analyzer" src="https://github.com/user-attachments/assets/83b3c29e-4ae1-4d64-ad68-385cd307f9e7" />

<img width="1537" height="1056" alt="WenCoreAI assistant" src="https://github.com/user-attachments/assets/388c20bb-8039-40f4-bf23-b583e009fc40" />

## 二阶段执行

```mermaid
sequenceDiagram
  actor User as 用户
  participant UI as React 对话界面
  participant Agent as AI Agent
  participant Tools as 本机只读工具
  participant Engine as 安全执行引擎
  participant FS as 文件系统

  User->>UI: 提问或明确指定文件路径
  UI->>Agent: 对话与最小必要上下文
  Agent->>Tools: 查询磁盘、目录、软件或明确文件
  Tools-->>Agent: 分页、截断后的真实结果
  Agent-->>UI: Markdown 流式回答
  Agent->>Engine: 结构化文件操作方案
  Engine-->>UI: 路径、大小、SHA-256、差异、风险和预览
  User->>Engine: 确认全部 + 一次性令牌
  Engine->>FS: 暂存、备份、指纹复核、执行
  Engine-->>UI: 实时进度、结果与回滚信息
```

第一阶段最多进行 8 轮受控工具调用。模型不能生成或执行任意 PowerShell、CMD、Shell；它只能选择应用预先注册的白名单工具。

文件内容只有在用户当前问题中明确写出绝对路径时才会读取。文本最多向模型提供 1 MB，二进制只提供大小、时间和 SHA-256 等元数据。若读取内容会发送给云端服务商，实时日志会记录该工具调用。

## 文件与媒体

| 类型 | 实现 |
| --- | --- |
| 文本、代码 | UTF-8 暂存、差异预览、覆盖备份 |
| DOCX | 结构化标题、段落、列表和表格 |
| PDF | 禁用 JavaScript 的隔离窗口打印 |
| ZIP | 仅打包方案列出的真实文件，拒绝绝对内部路径与 `..` |
| 图片、音频、视频 | 服务商媒体端点返回 Base64 或受限 HTTPS URL |
| 任意二进制 | 分块 Base64 解码，核验声明大小和 SHA-256 |
| EXE | 校验 PE 文件头和架构，只保存，不运行 |

单文件上限为 100 MB，单次方案累计上限为 500 MB。媒体下载只允许当前服务商配置的 HTTPS 主机，禁止重定向并限制响应大小与超时。

## 安全模型

- 所有创建、覆盖、删除和媒体落盘都必须先生成结构化方案。
- 用户点击“确认全部”时提交一次性确认令牌；过期、重复或令牌不匹配会被主进程拒绝。
- 确认前后都重新核对目标文件指纹，文件被其他程序修改后方案自动失效。
- 覆盖先写入同目录临时文件，校验后替换；原文件自动备份并可回滚。
- 删除文件和非空目录统一进入系统回收站，不提供绕过确认的直接删除 IPC。
- Windows、Program Files、ProgramData、Boot、Recovery、System Volume Information、回收站、应用安装目录、数据库、暂存和备份目录受到保护。
- 拒绝路径穿越、符号链接和重解析点逃逸。
- AI 不得运行、签名、提权或启动生成的 EXE、脚本、安装包和命令文件。
- API Key 使用 Electron `safeStorage` 加密，不明文写入 SQLite，也不返回渲染进程。

## 架构

```mermaid
flowchart LR
  UI["React + TypeScript<br/>Markdown / 操作卡片 / 日志"] --> IPC["contextIsolation IPC"]
  IPC --> Main["Electron 主进程"]
  Main --> Agent["二阶段 AI Agent"]
  Agent --> Providers["文本与媒体服务商适配器"]
  Agent --> Tools["白名单只读工具"]
  Main --> Engine["安全文件执行引擎"]
  Engine --> Stage["暂存 / 哈希 / PE 校验"]
  Engine --> Backup["备份 / 回滚 / 回收站"]
  Main --> DB["node:sqlite<br/>WAL / 迁移 / 审计"]
  Main --> Scan["扫描与调度服务"]
  Scan --> Helper["Windows C# Helper"]
  Scan --> NodeScan["跨平台 Node 扫描器"]
```

支持 OpenAI、DeepSeek、Claude、Gemini、通义千问、豆包、Kimi、MiniMax、小米 MiMo 和自定义兼容接口。每个配置可以独立保存文本模型、Base URL、API Key、超时，以及图片、音频、视频能力。

## 可点击本地路径

AI 回答中的绝对路径会显示为本地路径按钮：

- 文件存在时，在资源管理器中选中。
- 文件夹存在时，直接打开。
- 路径不存在时，显示明确错误。
- 路径不会作为浏览器协议、命令行或外部应用参数执行。

## 数据与扫描

Windows 默认优先使用：

```text
D:\WenCore\Data\wencore.sqlite
```

若 D 盘不可用，会回退到 Electron 用户数据目录。可在“设置 -> 数据库存储”迁移数据库。扫描成功后以事务替换最新快照；失败或取消不会覆盖旧数据。

默认调度：

- 启动 90 秒后快速扫描。
- 每日空闲时增量扫描。
- 每周日 03:00 全量扫描。
- 性能数据每 2 秒更新并降采样持久化。

## 平台

| 能力 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| AI 对话、文件方案与数据库 | 支持 | 支持 | 支持 |
| CPU、内存、磁盘状态 | 完整 | 支持 | 支持 |
| 文件扫描 | C# Helper + Node 回退 | Node | Node |
| 软件、启动项和游戏库 | Windows 原生来源 | 基础来源 | 基础来源 |
| 安装包 | NSIS EXE | DMG / ZIP | AppImage / DEB |

## 开发

要求 Node.js 22、npm 10；Windows Helper 需要 .NET SDK 9。

```bash
npm install
npm run dev
npm test
```

单独测试安全执行与媒体适配：

```bash
npm run test:actions
npm run test:media
```

## 打包

```bash
npm run dist:win
npm run dist:mac
npm run dist:linux
```

macOS 安装包必须在 macOS 主机构建。GitHub Actions 会在对应系统 Runner 上完成三平台构建。

## GitHub Release

从 [GitHub Releases](https://github.com/xiaobailoser/wencoreai-/releases) 下载：

- Windows：`WenCore-PC-Analyzer-<version>-x64.exe`
- macOS：`WenCore-PC-Analyzer-<version>-mac-<arch>.dmg`
- Linux：`WenCore-PC-Analyzer-<version>-linux-<arch>.AppImage` 或 `.deb`
- 校验：`SHA256SUMS.txt`

推送 `v*` 标签会触发 `.github/workflows/release.yml`，运行测试、构建 Windows/macOS/Linux 产物并创建正式 Release。

正式签名可通过 GitHub Actions Secrets 配置 Windows 代码签名和 Apple Developer ID/notarization。没有证书时产物为未签名构建。

## 隐私

WenCoreAI 不会自动上传完整文件树。与电脑无关的问题不附加电脑数据；相关问题只发送完成回答所需的最小结果。请在使用云端模型前阅读对应服务商的数据政策。

发现安全问题请阅读 [SECURITY.md](SECURITY.md)，不要在公开 Issue 中提交 API Key、私人文件内容、个人路径或扫描数据库。

## License

[MIT](LICENSE)
