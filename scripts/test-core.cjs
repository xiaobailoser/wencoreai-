const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { AppDatabase } = require("../electron/database.cjs");
const { classifyIntent, shouldAttachPcContext } = require("../electron/ai-context.cjs");
const { createToolPlan, normalizeToolPlan } = require("../electron/ai-agent.cjs");
const { createScanController, scanDirectory } = require("../electron/scanner.cjs");
const { isHelperAvailable, scanWithHelper } = require("../electron/windows-helper.cjs");

async function run() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "ai-pc-analyzer-test-"));
  const fixture = path.join(root, "fixture");
  await fs.mkdir(path.join(fixture, "Downloads"), { recursive: true });
  await fs.mkdir(path.join(fixture, "Cache"), { recursive: true });
  await fs.writeFile(path.join(fixture, "Downloads", "video.mp4"), Buffer.alloc(1024 * 1024));
  await fs.writeFile(path.join(fixture, "Cache", "app.log"), Buffer.alloc(128 * 1024));

  const db = new AppDatabase(path.join(root, "test.sqlite"));
  const scanId = "scan_first";
  db.beginScan({ id: scanId, rootPath: fixture, mode: "test", startedAt: new Date().toISOString() });
  const result = await scanDirectory(fixture, {
    onNodes: (nodes) => db.insertFileNodes(scanId, nodes),
  });
  db.completeScan(scanId, result);
  assert.equal(db.getLatestScan().scanId, scanId);
  assert.equal(db.searchLargeFiles({ limit: 10 })[0].name, "video.mp4");
  assert.ok(db.getDirectoryChildren(fixture, 10).some((item) => item.name === "Downloads"));

  db.beginScan({ id: "scan_failed", rootPath: fixture, mode: "test", startedAt: new Date().toISOString() });
  db.failScan("scan_failed", "expected");
  assert.equal(db.getLatestScan().scanId, scanId, "failed scan must not replace current snapshot");
  assert.equal(db.insertFileNodes("scan_failed", [{
    path: path.join(fixture, "late-node.tmp"),
    parentPath: fixture,
    name: "late-node.tmp",
    kind: "file",
    size: 1,
    allocatedSize: 1,
    modified: new Date().toISOString(),
    category: "other",
    level: "review",
    risk: 50,
    reason: "late helper batch",
  }]), false, "late helper batches must be ignored after scan cleanup");

  const conversationId = "conversation_test";
  db.createConversation({ id: conversationId, title: "新对话" });
  db.saveMessage({
    id: "message_user",
    conversationId,
    role: "user",
    content: "分析 C 盘空间",
  });
  db.saveMessage({
    id: "message_assistant",
    conversationId,
    role: "assistant",
    content: "正在分析。",
    meta: { provider: "local" },
  });
  db.saveAiRunEvent({
    id: "event_planning",
    conversationId,
    requestId: "request_test",
    type: "phase",
    phase: "planning",
    payload: { message: "第一阶段规划" },
  });
  assert.equal(db.listConversations()[0].title, "分析 C 盘空间");
  assert.equal(db.getConversation(conversationId).messages.length, 2);
  assert.equal(db.getAiRunEvents(conversationId)[0].phase, "planning");

  const controller = createScanController();
  controller.cancel();
  await assert.rejects(() => scanDirectory(fixture, { controller }), /扫描已取消/);

  assert.equal(classifyIntent("明天上海天气怎么样"), "general");
  assert.equal(shouldAttachPcContext(classifyIntent("明天上海天气怎么样")), false);
  assert.equal(classifyIntent("为什么 C 盘空间不足"), "storage");
  assert.equal(shouldAttachPcContext(classifyIntent("为什么 C 盘空间不足")), true);
  assert.equal(classifyIntent("看看我的开机启动项"), "startup");
  const normalizedPlan = normalizeToolPlan({
    intent: "storage",
    needsPcData: true,
    reason: "需要读取磁盘",
    tools: [
      { name: "list_volumes", arguments: {} },
      { name: "run_powershell", arguments: { command: "dir C:\\" } },
      { name: "search_large_files", arguments: { limit: 99999 } },
    ],
  }, fixture);
  assert.deepEqual(normalizedPlan.tools.map((tool) => tool.name), ["list_volumes", "search_large_files"]);
  assert.equal(normalizedPlan.tools[1].arguments.limit, 200);
  const modelPlan = await createToolPlan(
    { timeoutMs: 60000 },
    [{ role: "user", content: "帮我释放 20GB" }],
    async () => ({ text: JSON.stringify({
      intent: "storage",
      needsPcData: true,
      reason: "需要查询空间",
      tools: [{ name: "get_scan_freshness", arguments: {} }, { name: "get_cleanup_candidates", arguments: {} }],
    }) }),
    fixture,
  );
  assert.equal(modelPlan.source, "model");
  assert.deepEqual(modelPlan.tools.map((tool) => tool.name), ["get_scan_freshness", "get_cleanup_candidates"]);
  if (isHelperAvailable()) {
    const helperResult = await scanWithHelper(fixture, { maxFiles: 100, maxDepth: 8 });
    assert.equal(helperResult.fileCount, 2);
    assert.ok(helperResult.directories.some((item) => item.name === "Downloads"));
  }
  db.close();
  await fs.rm(root, { recursive: true, force: true });
  console.log(JSON.stringify({ passed: true, files: result.fileCount, helper: isHelperAvailable(), intents: ["general", "storage", "startup"] }, null, 2));
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
