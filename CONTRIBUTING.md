# Contributing

感谢参与 WenCore 开发。

## 开发流程

1. Fork 仓库并从 `main` 创建功能分支。
2. 使用 `npm install` 安装依赖。
3. 修改应尽量聚焦，避免无关重构。
4. 提交前运行 `npm test`。
5. Windows 扫描 Helper 相关修改还需运行 `npm run helper:build`。
6. Pull Request 中说明行为变化、测试方式和可能的安全影响。

## 代码要求

- React 与 Electron IPC 使用 TypeScript 类型约束。
- 渲染进程不得直接访问文件系统、数据库或 API Key。
- 新增 IPC 必须验证输入，并保持 `contextIsolation`。
- AI 自动工具只允许只读操作。
- 删除、移动、卸载、禁用或写入测速必须经过用户确认。
- 不要提交真实 API Key、扫描数据库、个人路径或构建产物。

## Issue

Bug 报告请包含：

- 操作系统与版本
- WenCore 版本
- 重现步骤
- 预期结果与实际结果
- 已脱敏的错误信息

请勿上传包含个人文件路径或密钥的完整数据库。
