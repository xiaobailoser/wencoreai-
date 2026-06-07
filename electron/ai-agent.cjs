const path = require("node:path");
const { classifyIntent } = require("./ai-context.cjs");

const READ_ONLY_TOOLS = Object.freeze({
  get_latest_system_snapshot: {
    description: "获取 CPU、GPU、内存、Windows 版本、磁盘容量和电脑评分摘要。",
  },
  list_volumes: {
    description: "获取所有本地磁盘的总容量、已用空间和剩余空间。",
  },
  get_scan_freshness: {
    description: "检查是否存在最新存储扫描、扫描路径和扫描时间。",
  },
  search_large_files: {
    description: "查询最新扫描中的大文件，可指定最小字节数、分类和结果数量。",
  },
  get_directory_children: {
    description: "查询已扫描目录的直接子目录和文件及其占用大小。",
  },
  read_explicit_file: {
    description: "读取用户在当前问题中明确写出的本地文件路径。文本最多读取 1 MB；二进制只返回大小、类型和哈希。",
  },
  scan_path: {
    description: "只读扫描指定的本地目录。仅在现有扫描缺失或用户明确要求扫描某路径时调用。",
  },
  get_cleanup_candidates: {
    description: "分析临时目录、系统更新缓存和下载目录，返回安全级别和可释放空间。",
  },
  get_software_inventory: {
    description: "读取 Windows 已安装软件清单。",
  },
  get_startup_items: {
    description: "读取 Windows 启动项。",
  },
  get_game_inventory: {
    description: "读取 Steam、Epic 等游戏库。",
  },
  get_hardware_health: {
    description: "读取磁盘健康、电池和可用的 GPU 温度信息。",
  },
  get_duplicate_groups: {
    description: "基于最新扫描检测重复大文件。",
  },
  get_performance_history: {
    description: "读取近期 CPU 和内存性能采样。",
  },
});

function plannerSystemPrompt() {
  const catalog = Object.entries(READ_ONLY_TOOLS)
    .map(([name, definition]) => `- ${name}: ${definition.description}`)
    .join("\n");
  return `你是 WenCore 智能电脑管家的工具规划器，不负责回答用户问题。

应用确实有权限通过下列只读工具查询本机数据。你必须判断用户的问题需要哪些工具，再只返回一个 JSON 对象。

可用工具：
${catalog}

返回格式：
{"intent":"general|storage|system|software|startup|games","needsPcData":true,"reason":"简短原因","tools":[{"name":"工具名","arguments":{}}]}

规则：
1. 普通知识、天气、翻译等问题 needsPcData=false，tools=[]。
2. 电脑、磁盘、文件、配置、软件、启动项、游戏或性能问题 needsPcData=true。
3. 优先查询现有数据库；只有扫描缺失或用户明确指定路径时才调用 scan_path。
4. 不得返回 shell、PowerShell、CMD、代码或白名单之外的工具。
5. 最多选择 8 个工具。不要回答用户，不要输出 Markdown。`;
}

function extractJson(text) {
  const fenced = String(text || "").match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const source = fenced || String(text || "");
  const start = source.indexOf("{");
  const end = source.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("AI 工具规划未返回 JSON");
  return JSON.parse(source.slice(start, end + 1));
}

function sanitizeArguments(name, input, homePath) {
  const args = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  if (name === "search_large_files") {
    return {
      minSize: Math.max(0, Math.min(Number(args.minSize) || 0, 100 * 1024 ** 4)),
      category: typeof args.category === "string" ? args.category.slice(0, 30) : "",
      limit: Math.max(1, Math.min(Number(args.limit) || 40, 200)),
    };
  }
  if (name === "get_directory_children") {
    const requested = typeof args.path === "string" ? args.path.trim() : "";
    return {
      path: requested ? path.resolve(requested) : homePath,
      limit: Math.max(1, Math.min(Number(args.limit) || 100, 500)),
    };
  }
  if (name === "scan_path") {
    const requested = typeof args.path === "string" ? args.path.trim() : "";
    return {
      path: requested ? path.resolve(requested) : homePath,
      mode: args.mode === "full" ? "full" : "quick",
    };
  }
  if (name === "read_explicit_file") {
    const requested = typeof args.path === "string" ? args.path.trim() : "";
    return { path: requested && path.isAbsolute(requested) ? path.resolve(requested) : "" };
  }
  if (name === "get_performance_history") {
    return { limit: Math.max(10, Math.min(Number(args.limit) || 120, 1000)) };
  }
  return {};
}

function normalizeToolPlan(raw, homePath) {
  const intent = ["general", "storage", "system", "software", "startup", "games"].includes(raw?.intent)
    ? raw.intent
    : "general";
  const seen = new Set();
  const tools = [];
  for (const call of Array.isArray(raw?.tools) ? raw.tools : []) {
    const name = typeof call?.name === "string" ? call.name : "";
    if (!Object.hasOwn(READ_ONLY_TOOLS, name) || tools.length >= 8) continue;
    const argumentsValue = sanitizeArguments(name, call.arguments, homePath);
    const key = name === "read_explicit_file" ? `${name}:${argumentsValue.path}` : name;
    if (seen.has(key)) continue;
    seen.add(key);
    tools.push({ name, arguments: argumentsValue });
  }
  return {
    intent,
    needsPcData: raw?.needsPcData === true && tools.length > 0,
    reason: String(raw?.reason || "").slice(0, 300),
    tools,
    source: "model",
  };
}

function fallbackToolPlan(question, homePath) {
  const intent = classifyIntent(question);
  const text = String(question || "");
  const tools = [];
  if (intent === "storage") {
    tools.push(
      { name: "get_latest_system_snapshot", arguments: {} },
      { name: "list_volumes", arguments: {} },
      { name: "get_scan_freshness", arguments: {} },
      { name: "search_large_files", arguments: { minSize: 0, category: "", limit: 40 } },
    );
    if (/清理|释放|删除|20\s*gb/i.test(text)) tools.push({ name: "get_cleanup_candidates", arguments: {} });
    if (/重复/.test(text)) tools.push({ name: "get_duplicate_groups", arguments: {} });
    const explicitPath = text.match(/[a-zA-Z]:\\[^?？\r\n"'`]*/)?.[0]?.trim();
    if (explicitPath) tools.push({ name: "get_directory_children", arguments: { path: path.resolve(explicitPath), limit: 100 } });
  } else if (intent === "software") {
    tools.push({ name: "get_software_inventory", arguments: {} });
  } else if (intent === "startup") {
    tools.push({ name: "get_startup_items", arguments: {} });
  } else if (intent === "games") {
    tools.push({ name: "get_game_inventory", arguments: {} });
  } else if (intent === "system") {
    tools.push(
      { name: "get_latest_system_snapshot", arguments: {} },
      { name: "get_hardware_health", arguments: {} },
      { name: "get_performance_history", arguments: { limit: 120 } },
    );
  }
  return {
    intent,
    needsPcData: tools.length > 0,
    reason: "模型规划不可用，使用本地安全路由。",
    tools: tools.slice(0, 8),
    source: "fallback",
  };
}

async function createToolPlan(profile, messages, providerRequest, homePath, observations = []) {
  const compactConversation = messages.slice(-8).map((message) => ({
    role: message.role,
    content: String(message.content || "").slice(0, 4000),
  }));
  if (observations.length) {
    compactConversation.push({
      role: "user",
      content: `应用已执行以下只读工具。请根据结果判断是否还需要其他工具；已有结果足够时返回 tools=[]。不要重复调用已经成功的工具。\n${JSON.stringify(observations).slice(0, 20000)}`,
    });
  }
  try {
    const result = await providerRequest(profile, compactConversation, {
      system: plannerSystemPrompt(),
      maxTokens: 700,
      temperature: 0,
      timeoutMs: Math.min(profile.timeoutMs || 60000, 30000),
    });
    return normalizeToolPlan(extractJson(result.text), homePath);
  } catch {
    return fallbackToolPlan(messages.at(-1)?.content || "", homePath);
  }
}

function isMutationRequest(question) {
  return /创建|新建|写入|保存|修改|覆盖|替换|删除|移入回收站|压缩|打包|制作|生成.{0,8}(文件|图片|图像|音频|视频|文档|word|docx|pdf|zip|压缩包|exe|程序)|create|write|save|modify|delete|remove|compress|archive|generate/i
    .test(String(question || ""));
}

function actionPlannerPrompt() {
  return `你是 WenCoreAI 的文件操作方案生成器。你只能提出方案，不能执行任何操作。
仅当用户明确要求创建、修改、保存或删除本地文件时返回操作。

可用操作：
- create_directory: {"type":"create_directory","target":"绝对路径","description":"说明"}
- write_text: {"type":"write_text","target":"绝对路径","content":"UTF-8内容","mimeType":"可选","description":"说明"}
- write_base64: {"type":"write_base64","target":"绝对路径","base64":"纯Base64或data URL","mimeType":"类型","description":"说明"}
- create_docx: {"type":"create_docx","target":"绝对.docx路径","document":{"blocks":[{"type":"heading|paragraph|list|table",...}]},"description":"说明"}
- create_pdf: {"type":"create_pdf","target":"绝对.pdf路径","html":"安全HTML正文","description":"说明"}
- create_zip: {"type":"create_zip","target":"绝对.zip路径","sources":[{"path":"已有绝对路径","name":"压缩包内相对路径"}],"description":"说明"}
- generate_media: {"type":"generate_media","target":"绝对路径","mediaType":"image|audio|video","prompt":"生成提示词","options":{},"description":"说明"}
- trash: {"type":"trash","target":"已存在绝对路径","description":"说明"}

只返回 JSON：
{"summary":"方案概述","operations":[]}

规则：
1. 目标必须是用户明确指定或能够从明确目录和文件名无歧义推导的绝对路径。无法确定路径时 operations=[]。
2. 不得提出执行 EXE、脚本、命令、PowerShell、CMD、shell、安装、签名或提权。
3. EXE 和任意二进制只能使用 write_base64 保存。
4. 图片、音频、视频优先使用 generate_media；已有 Base64 时使用 write_base64。
5. 删除只使用 trash。
6. 最多 50 项，不要输出 Markdown。`;
}

function normalizeActionProposal(raw) {
  const operations = [];
  const allowed = new Set([
    "create_directory", "write_text", "write_base64", "create_docx",
    "create_pdf", "create_zip", "generate_media", "trash",
  ]);
  for (const item of Array.isArray(raw?.operations) ? raw.operations : []) {
    const type = String(item?.type || "");
    const target = String(item?.target || "").trim();
    if (!allowed.has(type) || !path.isAbsolute(target) || operations.length >= 50) continue;
    const operation = {
      type,
      target: path.resolve(target),
      description: String(item.description || "").slice(0, 500),
    };
    if (type === "write_text") {
      operation.content = String(item.content || "");
      operation.mimeType = String(item.mimeType || "").slice(0, 120);
    } else if (type === "write_base64") {
      operation.base64 = String(item.base64 || "");
      operation.mimeType = String(item.mimeType || "application/octet-stream").slice(0, 120);
      if (item.declaredSize != null) operation.declaredSize = Number(item.declaredSize);
      if (item.sha256) operation.sha256 = String(item.sha256).toLowerCase().slice(0, 64);
    } else if (type === "create_docx") {
      operation.document = item.document && typeof item.document === "object" ? item.document : { text: String(item.content || "") };
    } else if (type === "create_pdf") {
      operation.html = String(item.html || item.content || "").slice(0, 2_000_000);
    } else if (type === "create_zip") {
      operation.sources = (Array.isArray(item.sources) ? item.sources : []).slice(0, 5000).map((source) => ({
        path: String(source?.path || ""),
        name: String(source?.name || ""),
      })).filter((source) => path.isAbsolute(source.path));
    } else if (type === "generate_media") {
      operation.mediaType = ["image", "audio", "video"].includes(item.mediaType) ? item.mediaType : "image";
      operation.prompt = String(item.prompt || "").slice(0, 12000);
      operation.options = item.options && typeof item.options === "object" ? item.options : {};
    }
    operations.push(operation);
  }
  return { summary: String(raw?.summary || "AI 文件操作方案").slice(0, 1000), operations };
}

async function createActionProposal(profile, messages, observations, providerRequest) {
  const question = messages.at(-1)?.content || "";
  if (!isMutationRequest(question) || profile.provider === "local") return null;
  const context = observations.length
    ? `\n\n本轮只读工具结果：${JSON.stringify(observations).slice(0, 30000)}`
    : "";
  const result = await providerRequest(profile, messages.slice(-8), {
    system: `${actionPlannerPrompt()}${context}`,
    maxTokens: 4000,
    temperature: 0,
    timeoutMs: Math.min(profile.timeoutMs || 60000, 120000),
  });
  return normalizeActionProposal(extractJson(result.text));
}

module.exports = {
  READ_ONLY_TOOLS,
  createActionProposal,
  createToolPlan,
  extractJson,
  fallbackToolPlan,
  normalizeToolPlan,
  normalizeActionProposal,
  plannerSystemPrompt,
  isMutationRequest,
};
