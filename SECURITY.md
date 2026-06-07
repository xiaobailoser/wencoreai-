# Security Policy

## Supported Versions

安全更新优先应用于最新发布版本和 `main` 分支。

## Reporting

请通过 GitHub Security Advisory 私下报告漏洞。不要在公开 Issue 中提交：

- API Key 或访问令牌
- 包含个人路径的扫描数据库
- 可识别个人身份的日志
- 未公开漏洞的完整利用代码

报告应包括受影响版本、重现步骤、影响范围和建议修复方式。维护者会尽快确认并协调修复与披露时间。

## Security Boundaries

- 渲染进程启用 `contextIsolation`，不能直接访问 Node.js。
- 密钥通过系统安全存储加密。
- AI 工具调用使用固定白名单，不执行模型生成的 shell 命令。
- 修改系统状态的操作需要明确用户确认。
