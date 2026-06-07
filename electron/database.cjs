const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

class AppDatabase {
  constructor(filePath) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new DatabaseSync(filePath);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA synchronous=NORMAL;");
    this.migrate();
  }

  migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_provider_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        provider TEXT NOT NULL,
        model TEXT NOT NULL,
        base_url TEXT NOT NULL,
        encrypted_api_key TEXT NOT NULL DEFAULT '',
        timeout_ms INTEGER NOT NULL DEFAULT 60000,
        is_active INTEGER NOT NULL DEFAULT 0,
        capabilities_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS ai_provider_one_active
        ON ai_provider_profiles(is_active) WHERE is_active = 1;
      CREATE TABLE IF NOT EXISTS scan_runs (
        id TEXT PRIMARY KEY,
        root_path TEXT NOT NULL,
        mode TEXT NOT NULL,
        status TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        total_size INTEGER NOT NULL DEFAULT 0,
        file_count INTEGER NOT NULL DEFAULT 0,
        inaccessible_count INTEGER NOT NULL DEFAULT 0,
        truncated INTEGER NOT NULL DEFAULT 0,
        error TEXT
      );
      CREATE TABLE IF NOT EXISTS file_nodes (
        scan_id TEXT NOT NULL REFERENCES scan_runs(id) ON DELETE CASCADE,
        path TEXT NOT NULL,
        parent_path TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        logical_size INTEGER NOT NULL DEFAULT 0,
        allocated_size INTEGER NOT NULL DEFAULT 0,
        modified_at TEXT,
        category TEXT NOT NULL,
        risk_level TEXT NOT NULL,
        risk_score INTEGER NOT NULL,
        reason TEXT NOT NULL,
        accessible INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY(scan_id, path)
      );
      CREATE INDEX IF NOT EXISTS file_nodes_parent ON file_nodes(scan_id, parent_path);
      CREATE INDEX IF NOT EXISTS file_nodes_size ON file_nodes(scan_id, logical_size DESC);
      CREATE INDEX IF NOT EXISTS file_nodes_category ON file_nodes(scan_id, category);
      CREATE TABLE IF NOT EXISTS scan_summaries (
        scan_id TEXT PRIMARY KEY REFERENCES scan_runs(id) ON DELETE CASCADE,
        summary_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS system_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        captured_at TEXT NOT NULL,
        snapshot_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inventory_snapshots (
        kind TEXT PRIMARY KEY,
        captured_at TEXT NOT NULL,
        data_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS performance_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        captured_at TEXT NOT NULL,
        cpu_percent REAL NOT NULL,
        memory_percent REAL NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        meta_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tool_calls (
        id TEXT PRIMARY KEY,
        conversation_id TEXT,
        request_id TEXT NOT NULL,
        tool TEXT NOT NULL,
        arguments_json TEXT NOT NULL,
        result_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS ai_run_events (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        request_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        phase TEXT,
        payload_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS ai_run_events_conversation
        ON ai_run_events(conversation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS ai_run_events_request
        ON ai_run_events(request_id, created_at);
      CREATE TABLE IF NOT EXISTS action_audit (
        id TEXT PRIMARY KEY,
        action TEXT NOT NULL,
        target TEXT NOT NULL,
        status TEXT NOT NULL,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS action_plans (
        id TEXT PRIMARY KEY,
        conversation_id TEXT,
        request_id TEXT,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        plan_json TEXT NOT NULL,
        result_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        confirmed_at TEXT
      );
      CREATE INDEX IF NOT EXISTS action_plans_conversation
        ON action_plans(conversation_id, created_at DESC);
    `);
  }

  close() {
    this.db.close();
  }

  transaction(operation) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getSetting(key, fallback = null) {
    const row = this.db.prepare("SELECT value_json FROM app_settings WHERE key = ?").get(key);
    if (!row) return fallback;
    try {
      return JSON.parse(row.value_json);
    } catch {
      return fallback;
    }
  }

  setSetting(key, value) {
    this.db.prepare(`
      INSERT INTO app_settings(key, value_json, updated_at) VALUES(?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at
    `).run(key, JSON.stringify(value), new Date().toISOString());
  }

  listProviderProfiles() {
    return this.db.prepare(`
      SELECT id, name, provider, model, base_url AS baseUrl, timeout_ms AS timeoutMs,
             is_active AS isActive, encrypted_api_key AS encryptedApiKey,
             capabilities_json AS capabilitiesJson, created_at AS createdAt, updated_at AS updatedAt
      FROM ai_provider_profiles ORDER BY is_active DESC, updated_at DESC
    `).all().map((row) => ({
      ...row,
      isActive: Boolean(row.isActive),
      apiKeyConfigured: Boolean(row.encryptedApiKey),
      capabilities: this.parseJson(row.capabilitiesJson, {}),
    }));
  }

  getProviderProfile(id) {
    const row = this.db.prepare(`
      SELECT id, name, provider, model, base_url AS baseUrl, timeout_ms AS timeoutMs,
             is_active AS isActive, encrypted_api_key AS encryptedApiKey,
             capabilities_json AS capabilitiesJson, created_at AS createdAt, updated_at AS updatedAt
      FROM ai_provider_profiles WHERE id = ?
    `).get(id);
    return row ? {
      ...row,
      isActive: Boolean(row.isActive),
      apiKeyConfigured: Boolean(row.encryptedApiKey),
      capabilities: this.parseJson(row.capabilitiesJson, {}),
    } : null;
  }

  getActiveProviderProfile() {
    const row = this.db.prepare("SELECT id FROM ai_provider_profiles WHERE is_active = 1 LIMIT 1").get();
    return row ? this.getProviderProfile(row.id) : null;
  }

  saveProviderProfile(profile) {
    const now = new Date().toISOString();
    return this.transaction(() => {
      if (profile.isActive) this.db.prepare("UPDATE ai_provider_profiles SET is_active = 0").run();
      this.db.prepare(`
        INSERT INTO ai_provider_profiles(
          id, name, provider, model, base_url, encrypted_api_key, timeout_ms,
          is_active, capabilities_json, created_at, updated_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name=excluded.name, provider=excluded.provider, model=excluded.model,
          base_url=excluded.base_url, encrypted_api_key=excluded.encrypted_api_key,
          timeout_ms=excluded.timeout_ms, is_active=excluded.is_active,
          capabilities_json=excluded.capabilities_json, updated_at=excluded.updated_at
      `).run(
        profile.id, profile.name, profile.provider, profile.model, profile.baseUrl,
        profile.encryptedApiKey || "", profile.timeoutMs || 60000,
        profile.isActive ? 1 : 0, JSON.stringify(profile.capabilities || {}),
        profile.createdAt || now, now,
      );
      return this.getProviderProfile(profile.id);
    });
  }

  setActiveProvider(id) {
    return this.transaction(() => {
      this.db.prepare("UPDATE ai_provider_profiles SET is_active = 0").run();
      const result = this.db.prepare("UPDATE ai_provider_profiles SET is_active = 1, updated_at = ? WHERE id = ?")
        .run(new Date().toISOString(), id);
      if (!result.changes) throw new Error("AI 服务配置不存在");
      return this.getProviderProfile(id);
    });
  }

  deleteProvider(id) {
    this.db.prepare("DELETE FROM ai_provider_profiles WHERE id = ?").run(id);
  }

  beginScan(run) {
    this.db.prepare(`
      INSERT INTO scan_runs(id, root_path, mode, status, started_at)
      VALUES(?, ?, ?, 'running', ?)
    `).run(run.id, run.rootPath, run.mode, run.startedAt);
  }

  insertFileNodes(scanId, nodes) {
    if (!nodes.length) return true;
    const scan = this.db.prepare("SELECT status FROM scan_runs WHERE id = ?").get(scanId);
    if (!scan || scan.status !== "running") return false;
    const statement = this.db.prepare(`
      INSERT INTO file_nodes(
        scan_id, path, parent_path, name, kind, logical_size, allocated_size,
        modified_at, category, risk_level, risk_score, reason, accessible
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(scan_id, path) DO UPDATE SET
        parent_path=excluded.parent_path,
        name=excluded.name,
        kind=excluded.kind,
        logical_size=excluded.logical_size,
        allocated_size=excluded.allocated_size,
        modified_at=excluded.modified_at,
        category=excluded.category,
        risk_level=excluded.risk_level,
        risk_score=excluded.risk_score,
        reason=excluded.reason,
        accessible=excluded.accessible
    `);
    this.transaction(() => {
      for (const node of nodes) {
        statement.run(
          scanId, node.path, node.parentPath, node.name, node.kind,
          node.size || 0, node.allocatedSize || node.size || 0, node.modified || null,
          node.category, node.level, node.risk, node.reason, node.accessible === false ? 0 : 1,
        );
      }
    });
    return true;
  }

  completeScan(scanId, result) {
    const completedAt = new Date().toISOString();
    return this.transaction(() => {
      this.db.prepare(`
        UPDATE scan_runs SET status='completed', completed_at=?, total_size=?, file_count=?,
          inaccessible_count=?, truncated=? WHERE id=?
      `).run(
        completedAt, result.totalSize, result.fileCount,
        result.inaccessibleCount || 0, result.truncated ? 1 : 0, scanId,
      );
      this.db.prepare("INSERT OR REPLACE INTO scan_summaries(scan_id, summary_json) VALUES(?, ?)")
        .run(scanId, JSON.stringify({ ...result, scanId, scannedAt: completedAt }));
      this.setSetting("current_scan_id", scanId);
      this.db.prepare("DELETE FROM scan_runs WHERE status = 'completed' AND id <> ?").run(scanId);
      return this.getLatestScan();
    });
  }

  failScan(scanId, error, status = "failed") {
    this.db.prepare("UPDATE scan_runs SET status=?, completed_at=?, error=? WHERE id=?")
      .run(status, new Date().toISOString(), String(error || "").slice(0, 2000), scanId);
    this.db.prepare("DELETE FROM scan_runs WHERE id=?").run(scanId);
  }

  getLatestScan() {
    const scanId = this.getSetting("current_scan_id", "");
    if (!scanId) return null;
    const row = this.db.prepare("SELECT summary_json FROM scan_summaries WHERE scan_id = ?").get(scanId);
    return row ? this.parseJson(row.summary_json, null) : null;
  }

  getScanFreshness() {
    const latest = this.getLatestScan();
    return latest ? {
      available: true,
      scanId: latest.scanId,
      rootPath: latest.rootPath,
      scannedAt: latest.scannedAt,
      ageMs: Date.now() - new Date(latest.scannedAt).getTime(),
      fileCount: latest.fileCount,
    } : { available: false };
  }

  getDirectoryChildren(parentPath, limit = 100) {
    const scanId = this.getSetting("current_scan_id", "");
    if (!scanId) return [];
    return this.db.prepare(`
      SELECT path, name, kind, logical_size AS size, allocated_size AS allocatedSize,
             modified_at AS modified, category, risk_level AS level, risk_score AS risk, reason
      FROM file_nodes WHERE scan_id = ? AND parent_path = ?
      ORDER BY logical_size DESC LIMIT ?
    `).all(scanId, parentPath, Math.max(1, Math.min(Number(limit) || 100, 500)));
  }

  searchLargeFiles(options = {}) {
    const scanId = this.getSetting("current_scan_id", "");
    if (!scanId) return [];
    const limit = Math.max(1, Math.min(Number(options.limit) || 50, 200));
    const minSize = Math.max(0, Number(options.minSize) || 0);
    const category = typeof options.category === "string" ? options.category : "";
    if (category) {
      return this.db.prepare(`
        SELECT path, name, logical_size AS size, allocated_size AS allocatedSize,
               modified_at AS modified, category, risk_level AS level, risk_score AS risk, reason
        FROM file_nodes WHERE scan_id = ? AND kind = 'file' AND logical_size >= ? AND category = ?
        ORDER BY logical_size DESC LIMIT ?
      `).all(scanId, minSize, category, limit);
    }
    return this.db.prepare(`
      SELECT path, name, logical_size AS size, allocated_size AS allocatedSize,
             modified_at AS modified, category, risk_level AS level, risk_score AS risk, reason
      FROM file_nodes WHERE scan_id = ? AND kind = 'file' AND logical_size >= ?
      ORDER BY logical_size DESC LIMIT ?
    `).all(scanId, minSize, limit);
  }

  searchFiles(query, limit = 20) {
    const scanId = this.getSetting("current_scan_id", "");
    const term = String(query || "").trim();
    if (!scanId || !term) return [];
    const pattern = `%${term.replace(/[%_]/g, "\\$&")}%`;
    return this.db.prepare(`
      SELECT path, name, kind, logical_size AS size, allocated_size AS allocatedSize,
             modified_at AS modified, category, risk_level AS level, risk_score AS risk, reason
      FROM file_nodes
      WHERE scan_id = ? AND (name LIKE ? ESCAPE '\\' OR path LIKE ? ESCAPE '\\')
      ORDER BY logical_size DESC LIMIT ?
    `).all(scanId, pattern, pattern, Math.max(1, Math.min(Number(limit) || 20, 100)));
  }

  saveSystemSnapshot(snapshot) {
    const now = new Date().toISOString();
    this.db.prepare("INSERT INTO system_snapshots(captured_at, snapshot_json) VALUES(?, ?)")
      .run(now, JSON.stringify(snapshot));
    this.db.prepare("DELETE FROM system_snapshots WHERE captured_at < datetime('now', '-90 days')").run();
  }

  getLatestSystemSnapshot() {
    const row = this.db.prepare("SELECT snapshot_json FROM system_snapshots ORDER BY id DESC LIMIT 1").get();
    return row ? this.parseJson(row.snapshot_json, null) : null;
  }

  saveInventory(kind, data) {
    this.db.prepare(`
      INSERT INTO inventory_snapshots(kind, captured_at, data_json) VALUES(?, ?, ?)
      ON CONFLICT(kind) DO UPDATE SET captured_at=excluded.captured_at, data_json=excluded.data_json
    `).run(kind, new Date().toISOString(), JSON.stringify(data));
  }

  getInventory(kind) {
    const row = this.db.prepare("SELECT captured_at AS capturedAt, data_json AS dataJson FROM inventory_snapshots WHERE kind=?").get(kind);
    return row ? { capturedAt: row.capturedAt, data: this.parseJson(row.dataJson, []) } : null;
  }

  savePerformanceSample(sample) {
    this.db.prepare(`
      INSERT INTO performance_samples(captured_at, cpu_percent, memory_percent, payload_json)
      VALUES(?, ?, ?, ?)
    `).run(sample.capturedAt, sample.cpuPercent, sample.memoryPercent, JSON.stringify(sample));
    this.db.prepare("DELETE FROM performance_samples WHERE captured_at < datetime('now', '-90 days')").run();
  }

  getPerformanceHistory(limit = 180) {
    return this.db.prepare(`
      SELECT payload_json AS payloadJson FROM performance_samples ORDER BY id DESC LIMIT ?
    `).all(Math.max(1, Math.min(Number(limit) || 180, 2000)))
      .map((row) => this.parseJson(row.payloadJson, null))
      .filter(Boolean)
      .reverse();
  }

  saveMessage({ id, conversationId, role, content, meta = {} }) {
    const now = new Date().toISOString();
    this.transaction(() => {
      this.db.prepare(`
        INSERT INTO conversations(id, title, created_at, updated_at) VALUES(?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at
      `).run(conversationId, content.slice(0, 60) || "新对话", now, now);
      this.db.prepare(`
        INSERT INTO messages(id, conversation_id, role, content, meta_json, created_at)
        VALUES(?, ?, ?, ?, ?, ?)
      `).run(id, conversationId, role, content, JSON.stringify(meta), now);
      if (role === "user" && content.trim()) {
        this.db.prepare(`
          UPDATE conversations SET title = ?
          WHERE id = ? AND title = ?
        `).run(content.trim().slice(0, 60), conversationId, "\u65b0\u5bf9\u8bdd");
      }
      this.db.prepare("DELETE FROM conversations WHERE updated_at < datetime('now', '-30 days')").run();
    });
  }

  createConversation({ id, title = "新对话" }) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO conversations(id, title, created_at, updated_at)
      VALUES(?, ?, ?, ?)
      ON CONFLICT(id) DO NOTHING
    `).run(id, String(title || "新对话").slice(0, 100), now, now);
    return this.getConversation(id);
  }

  listConversations(limit = 100) {
    return this.db.prepare(`
      SELECT c.id, c.title, c.created_at AS createdAt, c.updated_at AS updatedAt,
             COUNT(m.id) AS messageCount,
             COALESCE((
               SELECT content FROM messages latest
               WHERE latest.conversation_id = c.id
               ORDER BY latest.created_at DESC LIMIT 1
             ), '') AS preview
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      GROUP BY c.id
      ORDER BY c.updated_at DESC
      LIMIT ?
    `).all(Math.max(1, Math.min(Number(limit) || 100, 500)));
  }

  getConversation(conversationId) {
    const conversation = this.db.prepare(`
      SELECT id, title, created_at AS createdAt, updated_at AS updatedAt
      FROM conversations WHERE id = ?
    `).get(conversationId);
    if (!conversation) return null;
    const messages = this.db.prepare(`
      SELECT id, role, content, meta_json AS metaJson, created_at AS createdAt
      FROM messages WHERE conversation_id = ?
      ORDER BY created_at ASC, rowid ASC
    `).all(conversationId).map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      meta: this.parseJson(message.metaJson, {}),
      createdAt: message.createdAt,
    }));
    return { ...conversation, messages };
  }

  deleteConversation(conversationId) {
    const result = this.db.prepare("DELETE FROM conversations WHERE id = ?").run(conversationId);
    return Boolean(result.changes);
  }

  saveAiRunEvent(record) {
    const createdAt = record.createdAt || new Date().toISOString();
    this.db.prepare(`
      INSERT INTO ai_run_events(
        id, conversation_id, request_id, event_type, phase, payload_json, created_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id, record.conversationId, record.requestId, record.type,
      record.phase || null, JSON.stringify(record.payload || {}), createdAt,
    );
    return { ...record, createdAt };
  }

  getAiRunEvents(conversationId, limit = 500) {
    return this.db.prepare(`
      SELECT id, request_id AS requestId, event_type AS type, phase,
             payload_json AS payloadJson, created_at AS createdAt
      FROM ai_run_events WHERE conversation_id = ?
      ORDER BY created_at ASC, rowid ASC
      LIMIT ?
    `).all(conversationId, Math.max(1, Math.min(Number(limit) || 500, 2000)))
      .map((row) => ({
        id: row.id,
        requestId: row.requestId,
        type: row.type,
        phase: row.phase || undefined,
        payload: this.parseJson(row.payloadJson, {}),
        createdAt: row.createdAt,
      }));
  }

  saveToolCall(record) {
    this.db.prepare(`
      INSERT INTO tool_calls(id, conversation_id, request_id, tool, arguments_json, result_json, created_at)
      VALUES(?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id, record.conversationId || null, record.requestId, record.tool,
      JSON.stringify(record.arguments || {}), JSON.stringify(record.result || null), new Date().toISOString(),
    );
  }

  audit(record) {
    this.db.prepare(`
      INSERT INTO action_audit(id, action, target, status, details_json, created_at)
      VALUES(?, ?, ?, ?, ?, ?)
    `).run(
      record.id, record.action, record.target, record.status,
      JSON.stringify(record.details || {}), new Date().toISOString(),
    );
  }

  saveActionPlan(plan) {
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO action_plans(
        id, conversation_id, request_id, status, summary, plan_json,
        result_json, created_at, updated_at, expires_at, confirmed_at
      ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        status=excluded.status,
        summary=excluded.summary,
        plan_json=excluded.plan_json,
        result_json=excluded.result_json,
        updated_at=excluded.updated_at,
        expires_at=excluded.expires_at,
        confirmed_at=excluded.confirmed_at
    `).run(
      plan.id,
      plan.conversationId || null,
      plan.requestId || null,
      plan.status,
      plan.summary || "",
      JSON.stringify(plan),
      JSON.stringify(plan.result || {}),
      plan.createdAt || now,
      now,
      plan.expiresAt,
      plan.confirmedAt || null,
    );
    return this.getActionPlan(plan.id);
  }

  getActionPlan(planId) {
    const row = this.db.prepare(`
      SELECT plan_json AS planJson, result_json AS resultJson
      FROM action_plans WHERE id = ?
    `).get(planId);
    if (!row) return null;
    const plan = this.parseJson(row.planJson, null);
    return plan ? { ...plan, result: this.parseJson(row.resultJson, plan.result || {}) } : null;
  }

  listActionPlans(conversationId, limit = 50) {
    return this.db.prepare(`
      SELECT plan_json AS planJson, result_json AS resultJson
      FROM action_plans
      WHERE conversation_id = ?
      ORDER BY created_at DESC LIMIT ?
    `).all(conversationId, Math.max(1, Math.min(Number(limit) || 50, 200)))
      .map((row) => {
        const plan = this.parseJson(row.planJson, null);
        return plan ? { ...plan, result: this.parseJson(row.resultJson, plan.result || {}) } : null;
      })
      .filter(Boolean);
  }

  listPendingActionPlans() {
    return this.db.prepare(`
      SELECT plan_json AS planJson, result_json AS resultJson
      FROM action_plans
      WHERE status = 'pending'
      ORDER BY created_at ASC
    `).all().map((row) => {
      const plan = this.parseJson(row.planJson, null);
      return plan ? { ...plan, result: this.parseJson(row.resultJson, plan.result || {}) } : null;
    }).filter(Boolean);
  }

  parseJson(value, fallback) {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
}

module.exports = { AppDatabase };
