const PROVIDERS = {
  local: { label: "本地规则引擎", model: "local", baseUrl: "", protocol: "local" },
  openai: { label: "OpenAI", model: "gpt-4.1-mini", baseUrl: "https://api.openai.com/v1", protocol: "openai-responses" },
  deepseek: { label: "DeepSeek", model: "deepseek-chat", baseUrl: "https://api.deepseek.com", protocol: "openai-chat" },
  anthropic: { label: "Claude", model: "claude-sonnet-4-5", baseUrl: "https://api.anthropic.com", protocol: "anthropic" },
  gemini: { label: "Gemini", model: "gemini-2.5-flash", baseUrl: "https://generativelanguage.googleapis.com", protocol: "gemini" },
  qwen: { label: "通义千问", model: "qwen-plus", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1", protocol: "openai-chat" },
  doubao: { label: "豆包", model: "", baseUrl: "https://ark.cn-beijing.volces.com/api/v3", protocol: "openai-chat" },
  kimi: { label: "Kimi", model: "kimi-k2.5", baseUrl: "https://api.moonshot.cn/v1", protocol: "openai-chat" },
  minimax: { label: "MiniMax", model: "MiniMax-M2.7", baseUrl: "https://api.minimax.io/v1", protocol: "openai-chat" },
  mimo: { label: "小米 MiMo", model: "mimo-v2.5-pro", baseUrl: "https://api.xiaomimimo.com/v1", protocol: "openai-chat" },
  custom: { label: "自定义兼容接口", model: "", baseUrl: "", protocol: "openai-chat" },
};

function joinApiUrl(baseUrl, suffix) {
  const base = baseUrl.replace(/\/+$/, "");
  if (base.toLowerCase().endsWith(suffix.toLowerCase())) return base;
  if (base.toLowerCase().endsWith("/v1") && suffix.toLowerCase().startsWith("/v1/")) {
    return `${base}${suffix.slice(3)}`;
  }
  return `${base}${suffix}`;
}

function buildRequest(settings, messages, options = {}) {
  const definition = PROVIDERS[settings.provider] || PROVIDERS.custom;
  const protocol = settings.protocol || definition.protocol;
  const system = options.system || "你是 WenCore 智能电脑管家。回答准确、简洁，并优先保护用户数据和系统稳定性。";
  const headers = { "Content-Type": "application/json", Accept: "text/event-stream" };
  let url;
  let body;

  if (protocol === "openai-responses") {
    url = joinApiUrl(settings.baseUrl, "/responses");
    headers.Authorization = `Bearer ${settings.apiKey}`;
    body = {
      model: settings.model,
      instructions: system,
      input: messages.map((message) => ({ role: message.role, content: message.content })),
      stream: true,
      max_output_tokens: options.maxTokens ?? 1800,
    };
  } else if (protocol === "openai-chat") {
    url = joinApiUrl(settings.baseUrl, "/chat/completions");
    headers.Authorization = `Bearer ${settings.apiKey}`;
    body = {
      model: settings.model,
      messages: [{ role: "system", content: system }, ...messages],
      stream: true,
      max_tokens: options.maxTokens ?? 1800,
      temperature: options.temperature ?? 0.2,
    };
  } else if (protocol === "anthropic") {
    url = joinApiUrl(settings.baseUrl, "/v1/messages");
    headers["x-api-key"] = settings.apiKey;
    headers["anthropic-version"] = "2023-06-01";
    body = {
      model: settings.model,
      system,
      messages,
      stream: true,
      max_tokens: options.maxTokens ?? 1800,
    };
  } else if (protocol === "gemini") {
    const cleanBase = settings.baseUrl.replace(/\/+$/, "");
    const apiRoot = /\/v\d+(beta)?$/i.test(cleanBase) ? cleanBase : `${cleanBase}/v1beta`;
    url = `${apiRoot}/models/${encodeURIComponent(settings.model)}:streamGenerateContent?alt=sse`;
    headers["x-goog-api-key"] = settings.apiKey;
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      })),
      generationConfig: { maxOutputTokens: options.maxTokens ?? 1800, temperature: options.temperature ?? 0.2 },
    };
  } else {
    throw new Error("不支持的 AI 服务商协议");
  }
  return { url, headers, body, protocol };
}

function extractError(body, status, provider) {
  try {
    const data = JSON.parse(body);
    return `${provider} 调用失败：${String(data?.error?.message || data?.message || `HTTP ${status}`).slice(0, 500)}`;
  } catch {
    return `${provider} 调用失败：HTTP ${status} ${body.slice(0, 300)}`;
  }
}

function parseSseBlock(block, protocol) {
  const dataLines = block.split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
  if (!dataLines.length) return [];
  const payload = dataLines.join("\n");
  if (payload === "[DONE]") return [{ type: "done" }];
  let data;
  try {
    data = JSON.parse(payload);
  } catch {
    return [];
  }
  const events = [];
  if (protocol === "openai-responses") {
    if (data.type === "response.output_text.delta" && data.delta) events.push({ type: "text_delta", delta: data.delta });
    if (data.type === "response.completed") {
      events.push({ type: "usage", usage: data.response?.usage || null });
      events.push({ type: "done" });
    }
    if (data.type === "error") throw new Error(data.error?.message || "OpenAI 流式响应失败");
  } else if (protocol === "openai-chat") {
    const delta = data.choices?.[0]?.delta?.content;
    if (delta) events.push({ type: "text_delta", delta });
    if (data.usage) events.push({ type: "usage", usage: data.usage });
    if (data.choices?.[0]?.finish_reason) events.push({ type: "done" });
  } else if (protocol === "anthropic") {
    if (data.type === "content_block_delta" && data.delta?.type === "text_delta") {
      events.push({ type: "text_delta", delta: data.delta.text || "" });
    }
    if (data.type === "message_delta" && data.usage) events.push({ type: "usage", usage: data.usage });
    if (data.type === "message_stop") events.push({ type: "done" });
    if (data.type === "error") throw new Error(data.error?.message || "Claude 流式响应失败");
  } else if (protocol === "gemini") {
    const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") || "";
    if (text) events.push({ type: "text_delta", delta: text });
    if (data.usageMetadata) events.push({ type: "usage", usage: data.usageMetadata });
    if (data.candidates?.[0]?.finishReason) events.push({ type: "done" });
  }
  return events;
}

function extractJsonText(data, protocol) {
  if (protocol === "openai-responses") {
    return data.output_text || data.output?.flatMap((item) => item.content || [])
      .filter((item) => item.type === "output_text").map((item) => item.text || "").join("\n") || "";
  }
  if (protocol === "openai-chat") return data.choices?.[0]?.message?.content || "";
  if (protocol === "anthropic") return data.content?.filter((item) => item.type === "text").map((item) => item.text || "").join("\n") || "";
  if (protocol === "gemini") return data.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("\n") || "";
  return "";
}

async function streamProviderRequest(settings, messages, options = {}) {
  const startedAt = Date.now();
  const controller = options.controller || new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), options.timeoutMs ?? settings.timeoutMs ?? 60000);
  const { url, headers, body, protocol } = buildRequest(settings, messages, options);
  let text = "";
  let doneSent = false;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(extractError(await response.text(), response.status, settings.provider));
    }
    if (!response.headers.get("content-type")?.includes("text/event-stream")) {
      const data = await response.json();
      text = extractJsonText(data, protocol);
      if (!text.trim()) throw new Error(`${settings.provider} 返回了空内容`);
      options.onEvent?.({ type: "text_delta", delta: text });
      options.onEvent?.({ type: "usage", usage: data.usage || data.usageMetadata || null });
      options.onEvent?.({ type: "done" });
      return { text: text.trim(), provider: settings.provider, model: settings.model, latencyMs: Date.now() - startedAt };
    }
    if (!response.body) throw new Error(`${settings.provider} 未返回流式响应`);
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of response.body) {
      buffer += decoder.decode(chunk, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        for (const event of parseSseBlock(block, protocol)) {
          if (event.type === "text_delta") text += event.delta;
          if (event.type === "done") doneSent = true;
          options.onEvent?.(event);
        }
      }
    }
    if (buffer.trim()) {
      for (const event of parseSseBlock(buffer, protocol)) {
        if (event.type === "text_delta") text += event.delta;
        options.onEvent?.(event);
      }
    }
    if (!text.trim()) throw new Error(`${settings.provider} 返回了空内容`);
    if (!doneSent) options.onEvent?.({ type: "done" });
    return { text: text.trim(), provider: settings.provider, model: settings.model, latencyMs: Date.now() - startedAt };
  } catch (error) {
    if (error?.name === "AbortError") {
      if (controller.signal.reason === "user") throw new Error("生成已停止");
      throw new Error(`${settings.provider} 请求超时或已取消`);
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function providerRequest(settings, messages, options = {}) {
  return streamProviderRequest(settings, messages, options);
}

module.exports = { PROVIDERS, joinApiUrl, providerRequest, streamProviderRequest };
