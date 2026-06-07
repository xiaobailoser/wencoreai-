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
    if (!Object.hasOwn(READ_ONLY_TOOLS, name) || seen.has(name) || tools.length >= 8) continue;
    seen.add(name);
    tools.push({ name, arguments: sanitizeArguments(name, call.arguments, homePath) });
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

module.exports = {
  READ_ONLY_TOOLS,
  createToolPlan,
  extractJson,
  fallbackToolPlan,
  normalizeToolPlan,
  plannerSystemPrompt,
};
