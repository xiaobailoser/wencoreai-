const { app, safeStorage } = require("electron");
const fs = require("node:fs/promises");
const path = require("node:path");
const { providerRequest } = require("../electron/ai-provider.cjs");

app.setName("ai-pc-analyzer");

app.whenReady().then(async () => {
  try {
    const settingsPath = path.join(app.getPath("userData"), "ai-settings.json");
    const stored = JSON.parse(await fs.readFile(settingsPath, "utf8"));
    if (!stored.provider || stored.provider === "local") {
      throw new Error("当前保存的是本地规则引擎，没有可测试的云端服务商");
    }
    if (!stored.encryptedApiKey) throw new Error("当前服务商没有保存 API Key");
    if (!safeStorage.isEncryptionAvailable()) throw new Error("系统安全存储不可用");

    const apiKey = safeStorage.decryptString(Buffer.from(stored.encryptedApiKey, "base64"));
    const result = await providerRequest(
      {
        provider: stored.provider,
        model: stored.model,
        baseUrl: stored.baseUrl,
        apiKey,
      },
      [{ role: "user", content: "请只回复：连接成功" }],
      {
        system: "这是连接测试。不要输出解释，只回复“连接成功”。",
        maxTokens: 30,
        timeoutMs: 30000,
      },
    );
    console.log(JSON.stringify({
      success: true,
      provider: result.provider,
      model: result.model,
      latencyMs: result.latencyMs,
      response: result.text.slice(0, 100),
    }));
  } catch (error) {
    console.error(JSON.stringify({
      success: false,
      error: error instanceof Error ? error.message : String(error),
    }));
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
