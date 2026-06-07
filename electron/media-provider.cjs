const { URL } = require("node:url");

const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

function mediaSettings(profile, mediaType) {
  const media = profile?.capabilities?.media || {};
  const settings = media[mediaType] || {};
  return {
    enabled: settings.enabled === true,
    model: String(settings.model || "").trim(),
    baseUrl: String(settings.baseUrl || "").trim(),
    protocol: String(settings.protocol || "openai-compatible"),
    timeoutMs: Math.max(5000, Math.min(Number(settings.timeoutMs) || profile.timeoutMs || 120000, 600000)),
  };
}

function allowedHosts(profile) {
  const hosts = new Set();
  for (const value of [
    profile?.baseUrl,
    profile?.capabilities?.media?.image?.baseUrl,
    profile?.capabilities?.media?.audio?.baseUrl,
    profile?.capabilities?.media?.video?.baseUrl,
  ]) {
    try {
      if (value) hosts.add(new URL(value).host.toLowerCase());
    } catch {
      // Invalid endpoints are rejected before requests are sent.
    }
  }
  return hosts;
}

async function fetchBounded(url, options, maxBytes = MAX_MEDIA_BYTES) {
  const response = await fetch(url, { ...options, redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    throw new Error("媒体接口重定向已被阻止");
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 2000);
    throw new Error(`媒体接口请求失败 (${response.status})：${detail}`);
  }
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("媒体响应超过 100 MB 限制");
  if (!response.body) return { buffer: Buffer.alloc(0), contentType: response.headers.get("content-type") || "" };
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("媒体响应超过 100 MB 限制");
    chunks.push(Buffer.from(chunk));
  }
  return { buffer: Buffer.concat(chunks), contentType: response.headers.get("content-type") || "" };
}

function decodeBase64(value) {
  const normalized = String(value || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error("媒体接口返回的 Base64 无效");
  const buffer = Buffer.from(normalized, "base64");
  if (buffer.length > MAX_MEDIA_BYTES) throw new Error("媒体文件超过 100 MB 限制");
  return buffer;
}

async function downloadMedia(url, profile, signal) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("媒体下载地址必须使用 HTTPS");
  if (!allowedHosts(profile).has(parsed.host.toLowerCase())) {
    throw new Error("媒体下载地址不属于当前服务商白名单");
  }
  return fetchBounded(parsed.toString(), { signal });
}

async function generateMedia(profile, request) {
  const mediaType = ["image", "audio", "video"].includes(request.mediaType) ? request.mediaType : "";
  if (!mediaType) throw new Error("不支持的媒体类型");
  const settings = mediaSettings(profile, mediaType);
  if (!settings.enabled || !settings.model || !settings.baseUrl) {
    throw new Error(`当前服务商尚未配置${mediaType === "image" ? "图片" : mediaType === "audio" ? "音频" : "视频"}模型`);
  }
  let endpoint;
  try {
    endpoint = new URL(settings.baseUrl);
  } catch {
    throw new Error("媒体模型地址无效");
  }
  if (endpoint.protocol !== "https:" && !/^https?:\/\/127\.0\.0\.1(?::\d+)?/i.test(settings.baseUrl)) {
    throw new Error("媒体模型地址必须使用 HTTPS");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort("timeout"), settings.timeoutMs);
  try {
    const prompt = String(request.prompt || "").slice(0, 12000);
    const options = request.options && typeof request.options === "object" ? request.options : {};
    const native = settings.protocol === "native";
    const body = native && profile.provider === "gemini"
      ? {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: mediaType === "image" ? ["TEXT", "IMAGE"] : undefined,
          ...options,
        },
      }
      : {
        model: settings.model,
        prompt,
        response_format: "b64_json",
        ...options,
      };
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, application/octet-stream",
    };
    if (native && profile.provider === "gemini") headers["x-goog-api-key"] = profile.apiKey || "";
    else if (native && profile.provider === "anthropic") {
      headers["x-api-key"] = profile.apiKey || "";
      headers["anthropic-version"] = "2023-06-01";
    } else {
      headers.Authorization = `Bearer ${profile.apiKey || ""}`;
    }
    const response = await fetch(endpoint.toString(), {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: "manual",
    });
    if (response.status >= 300 && response.status < 400) throw new Error("媒体接口重定向已被阻止");
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 2000);
      throw new Error(`媒体生成失败 (${response.status})：${detail}`);
    }
    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("json")) {
      const declared = Number(response.headers.get("content-length") || 0);
      if (declared > MAX_MEDIA_BYTES) throw new Error("媒体响应超过 100 MB 限制");
      const chunks = [];
      let total = 0;
      for await (const chunk of response.body || []) {
        total += chunk.length;
        if (total > MAX_MEDIA_BYTES) throw new Error("媒体响应超过 100 MB 限制");
        chunks.push(Buffer.from(chunk));
      }
      return { buffer: Buffer.concat(chunks), mimeType: contentType, model: settings.model };
    }
    const data = await response.json();
    const geminiPart = data.candidates?.[0]?.content?.parts?.find((part) => part.inlineData || part.inline_data);
    const item = data.data?.[0] || data.output?.[0] || data.images?.[0] || data;
    const inlineData = geminiPart?.inlineData || geminiPart?.inline_data;
    const base64 = item.b64_json || item.base64 || item.image_base64 || item.audio?.data || item.video?.data || inlineData?.data;
    if (base64) {
      return {
        buffer: decodeBase64(base64),
        mimeType: item.mime_type || item.mimeType || inlineData?.mimeType || inlineData?.mime_type || "",
        model: settings.model,
      };
    }
    const url = item.url || item.image_url || item.audio?.url || item.video?.url || data.output_url;
    if (url) {
      const downloaded = await downloadMedia(url, profile, controller.signal);
      return { buffer: downloaded.buffer, mimeType: downloaded.contentType, model: settings.model };
    }
    throw new Error("媒体接口未返回 Base64 或可下载 URL");
  } finally {
    clearTimeout(timeout);
  }
}

async function testMediaProvider(profile, mediaType) {
  const settings = mediaSettings(profile, mediaType);
  if (!settings.enabled) throw new Error("该媒体能力尚未启用");
  const result = await generateMedia(profile, {
    mediaType,
    prompt: mediaType === "image" ? "A small blue circle on a white background" : "A one second neutral test sample",
    options: mediaType === "image" ? { size: "256x256" } : {},
  });
  return { ok: true, mediaType, model: result.model, bytes: result.buffer.length, mimeType: result.mimeType };
}

module.exports = { MAX_MEDIA_BYTES, generateMedia, mediaSettings, testMediaProvider };
