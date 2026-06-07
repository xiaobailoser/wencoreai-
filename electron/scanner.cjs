const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const categoryRules = [
  ["视频", new Set([".mp4", ".mkv", ".avi", ".mov", ".wmv", ".flv", ".webm"])],
  ["图片", new Set([".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp", ".raw", ".heic"])],
  ["音频", new Set([".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg"])],
  ["文档", new Set([".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".pdf", ".txt", ".md"])],
  ["压缩包", new Set([".zip", ".rar", ".7z", ".tar", ".gz", ".iso"])],
  ["安装包", new Set([".exe", ".msi", ".dmg", ".pkg", ".appx", ".msix"])],
  ["代码", new Set([".js", ".ts", ".tsx", ".jsx", ".py", ".java", ".go", ".rs", ".cs", ".cpp", ".c"])],
  ["虚拟机", new Set([".vmdk", ".vhd", ".vhdx", ".qcow2", ".ova"])],
];

function categoryOf(filePath) {
  const lower = filePath.toLowerCase();
  if (/cache|temp|log|crashdump|softwaredistribution/.test(lower)) return "缓存";
  if (/steamapps|epic games|wegame|xboxgames/.test(lower)) return "游戏";
  const ext = path.extname(lower);
  return categoryRules.find(([, extensions]) => extensions.has(ext))?.[0] ?? "其他";
}

function riskOf(filePath) {
  const lower = filePath.toLowerCase();
  if (/\\windows(\\|$)|\\program files|\\boot(\\|$)|\\driverstore|pagefile\.sys|hiberfil\.sys/.test(lower)) {
    return { level: "keep", risk: 96, reason: "系统或应用核心内容，禁止直接删除。" };
  }
  if (/cache|temp|\.log$|crashdump|softwaredistribution\\download/.test(lower)) {
    return { level: "safe", risk: 10, reason: "缓存或临时内容，通常可以重新生成。" };
  }
  if (/downloads|desktop|documents|wechat|tencent|qq/.test(lower)) {
    return { level: "review", risk: 58, reason: "可能包含个人文件，需要确认后再处理。" };
  }
  return { level: "review", risk: 48, reason: "用途不明确，需要用户确认。" };
}

function createScanController() {
  return {
    cancelled: false,
    paused: false,
    cancel() { this.cancelled = true; },
    pause() { this.paused = true; },
    resume() { this.paused = false; },
  };
}

async function waitIfPaused(controller) {
  while (controller?.paused && !controller.cancelled) {
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  if (controller?.cancelled) {
    const error = new Error("扫描已取消");
    error.code = "SCAN_CANCELLED";
    throw error;
  }
}

async function scanDirectory(rootPath, options = {}) {
  const maxFiles = options.maxFiles ?? 250000;
  const maxDepth = options.maxDepth ?? 32;
  const controller = options.controller || createScanController();
  const topFiles = [];
  const categories = new Map();
  const directorySizes = new Map();
  const nodeBatch = [];
  let fileCount = 0;
  let totalSize = 0;
  let inaccessibleCount = 0;
  let truncated = false;
  let lastProgressAt = 0;

  const flushNodes = () => {
    if (!nodeBatch.length || !options.onNodes) return;
    options.onNodes(nodeBatch.splice(0, nodeBatch.length));
  };

  const report = (currentPath, force = false) => {
    const now = Date.now();
    if (!force && now - lastProgressAt < 200) return;
    lastProgressAt = now;
    options.onProgress?.({
      phase: "scanning",
      rootPath,
      currentPath,
      fileCount,
      totalSize,
      inaccessibleCount,
      truncated,
    });
  };

  async function walk(currentPath, depth) {
    await waitIfPaused(controller);
    if (fileCount >= maxFiles) {
      truncated = true;
      return 0;
    }
    let entries;
    try {
      entries = await fs.readdir(currentPath, { withFileTypes: true });
    } catch {
      inaccessibleCount += 1;
      return 0;
    }
    let directorySize = 0;
    for (const entry of entries) {
      await waitIfPaused(controller);
      if (fileCount >= maxFiles) {
        truncated = true;
        break;
      }
      const fullPath = path.join(currentPath, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        const childSize = depth < maxDepth ? await walk(fullPath, depth + 1) : 0;
        directorySize += childSize;
        const risk = riskOf(fullPath);
        nodeBatch.push({
          path: fullPath, parentPath: currentPath, name: entry.name, kind: "directory",
          size: childSize, allocatedSize: childSize, modified: null, category: categoryOf(fullPath), ...risk,
        });
        if (nodeBatch.length >= 500) flushNodes();
        continue;
      }
      if (!entry.isFile()) continue;
      try {
        const stat = await fs.stat(fullPath);
        fileCount += 1;
        totalSize += stat.size;
        directorySize += stat.size;
        const category = categoryOf(fullPath);
        const risk = riskOf(fullPath);
        categories.set(category, (categories.get(category) ?? 0) + stat.size);
        nodeBatch.push({
          path: fullPath, parentPath: currentPath, name: entry.name, kind: "file",
          size: stat.size, allocatedSize: stat.size, modified: stat.mtime.toISOString(),
          category, ...risk,
        });
        if (stat.size >= 20 * 1024 * 1024) {
          topFiles.push({
            name: entry.name, path: fullPath, size: stat.size, modified: stat.mtime.toISOString(),
            category, ...risk,
          });
          topFiles.sort((a, b) => b.size - a.size);
          if (topFiles.length > 100) topFiles.length = 100;
        }
        if (nodeBatch.length >= 500) flushNodes();
        report(fullPath);
      } catch {
        inaccessibleCount += 1;
      }
    }
    directorySizes.set(currentPath, directorySize);
    return directorySize;
  }

  await walk(rootPath, 0);
  flushNodes();
  const firstLevel = [];
  try {
    const children = await fs.readdir(rootPath, { withFileTypes: true });
    for (const child of children) {
      const fullPath = path.join(rootPath, child.name);
      const size = child.isDirectory()
        ? directorySizes.get(fullPath) ?? 0
        : (await fs.stat(fullPath).catch(() => ({ size: 0 }))).size;
      if (size > 0) firstLevel.push({ name: child.name, path: fullPath, size });
    }
  } catch {
    inaccessibleCount += 1;
  }
  report(rootPath, true);
  return {
    rootPath, totalSize, fileCount, inaccessibleCount, truncated,
    scannedAt: new Date().toISOString(),
    categories: [...categories.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    topFiles,
    directories: firstLevel.sort((a, b) => b.size - a.size).slice(0, 100),
  };
}

async function findDuplicates(files, onProgress) {
  const bySize = new Map();
  for (const file of files) {
    if (!file.path || file.size < 1024 * 1024) continue;
    const list = bySize.get(file.size) || [];
    list.push(file);
    bySize.set(file.size, list);
  }
  const groups = [];
  let processed = 0;
  for (const candidates of bySize.values()) {
    if (candidates.length < 2) continue;
    const byHash = new Map();
    for (const file of candidates.slice(0, 50)) {
      try {
        const hash = crypto.createHash("sha256");
        const handle = await fs.open(file.path, "r");
        const buffer = Buffer.alloc(Math.min(file.size, 1024 * 1024));
        await handle.read(buffer, 0, buffer.length, 0);
        await handle.close();
        const digest = hash.update(buffer).digest("hex");
        const list = byHash.get(digest) || [];
        list.push(file);
        byHash.set(digest, list);
      } catch {
        // Files can disappear between scan and duplicate analysis.
      }
      processed += 1;
      onProgress?.({ processed });
    }
    for (const [hash, matches] of byHash) {
      if (matches.length > 1) {
        groups.push({ hash, size: matches[0].size, reclaimable: matches[0].size * (matches.length - 1), files: matches });
      }
    }
  }
  return groups.sort((a, b) => b.reclaimable - a.reclaimable);
}

module.exports = { categoryOf, riskOf, createScanController, scanDirectory, findDuplicates };
