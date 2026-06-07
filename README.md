<p align="center">
  <img src="assets/wencore-icon-512.png" width="112" alt="WenCore logo" />
</p>

<h1 align="center">WenCore 智能电脑管家</h1>

<p align="center">
  电脑体检、存储分析、性能监控与 AI 优化建议的一体化桌面应用。
</p>

## 项目状态

WenCore 当前以 Windows 为主要发布平台，同时提供 macOS 与 Linux 安装包和基础系统能力。

| 能力 | Windows | macOS | Linux |
| --- | --- | --- | --- |
| CPU、内存、磁盘实时状态 | 完整 | 支持 | 支持 |
| 文件与目录扫描 | 高速 Helper + Node 回退 | Node 扫描 | Node 扫描 |
| C/D/整机聚合分析 | 完整 | 按挂载卷分析 | 按挂载卷分析 |
| 软件与启动项清单 | 注册表、启动目录 | Applications、LaunchAgents | desktop、autostart |
| Steam/Epic 游戏库 | Steam + Epic | Steam | Steam |
| SMART、温度、UAC 操作 | 持续完善 | 预留接口 | 预留接口 |
| Windows 托盘与安装器 | 完整 | 原生托盘与 DMG | 原生托盘与 AppImage/DEB |

## 核心功能

- 实时首页：CPU、内存、磁盘容量和性能趋势自动更新。
<img width="2540" height="1501" alt="image" src="https://github.com/user-attachments/assets/62641207-af89-414e-898f-4dfbbd4b6ad6" />

- 存储分析：支持单盘、整机或指定目录扫描，展示目录热力图、分类与大文件。
<img width="2517" height="1471" alt="image" src="https://github.com/user-attachments/assets/83b3c29e-4ae1-4d64-ad68-385cd307f9e7" />

- AI 电脑顾问：Markdown、流式输出、停止生成和可见工具调用。
- 智能上下文：普通问题不上传电脑数据，电脑问题仅按需查询最小必要信息。
- AI 服务商：OpenAI、DeepSeek、Claude、Gemini、通义千问、豆包、Kimi、MiniMax、MiMo 和自定义兼容接口。
- 本地数据库：保存配置、扫描快照、性能趋势、会话、工具调用和操作审计。
- 软件、启动项、游戏库、硬件健康和重复文件检测。
- 危险操作保护：二次确认、系统目录保护、优先回收站和审计记录。
<img width="1537" height="1056" alt="image" src="https://github.com/user-attachments/assets/388c20bb-8039-40f4-bf23-b583e009fc40" />

## 数据库位置

Windows 首次启动时优先使用：

```text
D:\WenCore\Data\wencore.sqlite
```

如果 D 盘不存在或不可写，会自动回退到 Electron 用户数据目录。可以在：

```text
设置 -> 数据库存储 -> 更改存储位置
```

选择任意本地目录。迁移过程会暂停后台写入，关闭数据库后复制并验证新文件；失败时自动恢复原数据库。

macOS 与 Linux 默认将数据库放在应用用户数据目录下的 `data` 子目录。

## 下载与安装

从 GitHub Releases 下载对应平台的安装包：

- Windows：`WenCore-PC-Analyzer-<version>-x64.exe`
- macOS Intel：`WenCore-PC-Analyzer-<version>-mac-x64.dmg`
- macOS Apple Silicon：`WenCore-PC-Analyzer-<version>-mac-arm64.dmg`
- Linux：`.AppImage` 或 `.deb`

未签名的 macOS 测试构建可能触发 Gatekeeper 提示。正式发布时应配置 Apple Developer ID、notarization 和 Windows 代码签名证书。

## 技术架构

```mermaid
flowchart LR
  UI["React + TypeScript"] --> IPC["类型化 Electron IPC"]
  IPC --> Main["Electron 主进程"]
  Main --> DB["node:sqlite / WAL"]
  Main --> Scan["扫描服务"]
  Scan --> Helper["Windows C# Helper"]
  Scan --> NodeScan["跨平台 Node 扫描器"]
  Main --> AI["AI 服务商适配层"]
  AI --> Tools["只读本机工具"]
```

## 本地开发

要求：

- Node.js 22 或更高版本
- npm 10 或更高版本
- Windows 高速 Helper 需要 .NET SDK 9

安装依赖：

```bash
npm install
```

启动开发环境：

```bash
npm run dev
```

Windows 构建 Helper：

```powershell
npm run helper:build
```

运行完整测试：

```bash
npm test
```

## 打包

Windows：

```powershell
npm run dist:win
```

macOS，必须在 macOS 主机执行：

```bash
npm run dist:mac
```

Linux x64：

```bash
npm run dist:linux
```

Linux arm64：

```bash
npm run dist:linux:arm64
```

产物默认输出到 `dist/`。

## GitHub Release

仓库包含以下自动化：

- `.github/workflows/ci.yml`：三平台构建和测试。
- `.github/workflows/release.yml`：推送 `v*` 标签时生成各平台安装包并创建 Release。

发布示例：

```bash
git tag v0.1.0
git push origin v0.1.0
```

正式签名可在 GitHub Actions Secrets 中配置：

- Windows：`WIN_CSC_LINK`、`WIN_CSC_KEY_PASSWORD`
- macOS：`MAC_CSC_LINK`、`MAC_CSC_KEY_PASSWORD`
- Apple notarization：`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`

没有配置证书时，工作流会生成未签名测试包。

## 隐私与安全

- API Key 使用 Electron `safeStorage` 加密，不明文返回渲染进程。
- AI 不会自动上传完整文件树，只发送回答问题所需的最小摘要或工具查询结果。
- AI 只能自动执行只读查询；删除、移动、卸载和禁用必须由用户确认。
- 详细文件清单仅保留最新成功快照；失败或取消扫描不会覆盖旧快照。
- 性能趋势默认保留 90 天，AI 会话和工具记录默认保留 30 天。
- 模型输出不能生成并执行任意 PowerShell、CMD 或 shell 命令。

发现安全问题请阅读 [SECURITY.md](SECURITY.md)，不要在公开 Issue 中提交 API Key、个人路径或扫描数据库。

## 贡献

欢迎提交 Issue 和 Pull Request。开发约定与提交流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## License

[MIT](LICENSE)
