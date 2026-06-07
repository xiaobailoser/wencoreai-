const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const { categoryOf, riskOf } = require("./scanner.cjs");

function helperPath() {
  const packaged = path.join(process.resourcesPath || "", "windows-helper", "AiPcHelper.exe");
  const development = path.join(__dirname, "..", "windows-helper", "bin", "Release", "net9.0", "win-x64", "publish", "AiPcHelper.exe");
  if (fs.existsSync(packaged)) return packaged;
  if (fs.existsSync(development)) return development;
  return "";
}

function isHelperAvailable() {
  return process.platform === "win32" && Boolean(helperPath());
}

async function scanWithHelper(rootPath, options = {}) {
  const executable = helperPath();
  if (!executable) throw new Error("Windows Helper 尚未构建");
  const child = spawn(executable, [], { windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const categories = new Map();
  const topFiles = [];
  const directories = [];
  let doneResult = null;
  let helperError = "";
  let processingError = null;
  const timer = setInterval(() => {
    if (options.controller?.cancelled) child.kill();
  }, 100);

  const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  lines.on("line", (line) => {
    try {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === "node_batch") {
      const nodes = event.nodes.map((node) => {
        const category = categoryOf(node.path);
        const risk = riskOf(node.path);
        if (node.kind === "file") {
          categories.set(category, (categories.get(category) || 0) + Number(node.size || 0));
          if (node.size >= 20 * 1024 * 1024) {
            topFiles.push({
              name: node.name, path: node.path, size: Number(node.size), modified: node.modified,
              category, ...risk,
            });
            topFiles.sort((a, b) => b.size - a.size);
            if (topFiles.length > 100) topFiles.length = 100;
          }
        } else if (path.dirname(node.path).toLowerCase() === path.resolve(rootPath).toLowerCase()) {
          directories.push({ name: node.name, path: node.path, size: Number(node.size || 0) });
        }
        return {
          path: node.path, parentPath: node.parentPath, name: node.name, kind: node.kind,
          size: Number(node.size || 0), allocatedSize: Number(node.size || 0), modified: node.modified,
          category, ...risk,
        };
      });
      try {
        options.onNodes?.(nodes);
      } catch (error) {
        processingError ||= error;
        child.kill();
      }
    } else if (event.type === "progress") {
      options.onProgress?.({ phase: "scanning", rootPath, ...event });
    } else if (event.type === "done") {
      doneResult = event;
    } else if (event.type === "error") {
      helperError = event.error || "Windows Helper 扫描失败";
    }
    } catch (error) {
      processingError ||= error;
      child.kill();
    }
  });
  child.stderr.on("data", (chunk) => { helperError += chunk.toString(); });
  child.stdin.end(`${JSON.stringify({
    command: "scan", rootPath,
    maxFiles: options.maxFiles || 250000,
    maxDepth: options.maxDepth || 32,
  })}\n`);
  // "exit" can fire before stdout is drained. "close" guarantees all stdio
  // events have finished, so no node batch can arrive after scan cleanup.
  const exitCode = await new Promise((resolve) => child.on("close", resolve));
  clearInterval(timer);
  lines.close();
  if (processingError) throw processingError;
  if (options.controller?.cancelled) {
    const error = new Error("扫描已取消");
    error.code = "SCAN_CANCELLED";
    throw error;
  }
  if (exitCode !== 0 || !doneResult) throw new Error(helperError.trim() || "Windows Helper 扫描失败");
  return {
    rootPath,
    totalSize: Number(doneResult.totalSize || 0),
    fileCount: Number(doneResult.fileCount || 0),
    inaccessibleCount: Number(doneResult.inaccessibleCount || 0),
    truncated: Boolean(doneResult.truncated),
    scannedAt: new Date().toISOString(),
    categories: [...categories.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
    topFiles,
    directories: directories.sort((a, b) => b.size - a.size).slice(0, 100),
  };
}

module.exports = { helperPath, isHelperAvailable, scanWithHelper };
