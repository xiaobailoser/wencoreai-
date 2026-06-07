const crypto = require("node:crypto");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_PLAN_BYTES = 500 * 1024 * 1024;
const MAX_OPERATIONS = 50;
const PLAN_TTL_MS = 30 * 60 * 1000;

const ACTION_TYPES = new Set([
  "create_directory",
  "write_text",
  "write_base64",
  "create_docx",
  "create_pdf",
  "create_zip",
  "generate_media",
  "trash",
]);

function mimeFromPath(filePath) {
  return ({
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".ogg": "audio/ogg",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
  })[path.extname(filePath).toLowerCase()] || "";
}

function randomId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(8).toString("hex")}`;
}

function normalizeCase(value) {
  return process.platform === "win32" ? value.toLowerCase() : value;
}

function isWithin(target, root) {
  const normalizedTarget = normalizeCase(path.resolve(target));
  const normalizedRoot = normalizeCase(path.resolve(root));
  return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`);
}

function crc32Table() {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ (0xedb88320 & -(value & 1));
    table[index] = value >>> 0;
  }
  return table;
}

const CRC_TABLE = crc32Table();

function updateCrc(crc, buffer) {
  let value = crc ^ 0xffffffff;
  for (const byte of buffer) value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

async function writeChunk(stream, buffer) {
  if (!stream.write(buffer)) await new Promise((resolve) => stream.once("drain", resolve));
}

async function fileMeta(filePath) {
  const stat = await fsp.stat(filePath);
  let crc = 0;
  let size = 0;
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => {
      crc = updateCrc(crc, chunk);
      size += chunk.length;
    });
    stream.on("end", resolve);
    stream.on("error", reject);
  });
  return { size, crc, modified: stat.mtime };
}

async function createStoredZip(outputPath, entries) {
  const output = fs.createWriteStream(outputPath, { flags: "wx" });
  const central = [];
  let offset = 0;
  try {
    for (const entry of entries) {
      const name = String(entry.name).replace(/\\/g, "/").replace(/^\/+/, "");
      if (!name || name.split("/").includes("..") || path.isAbsolute(name)) throw new Error("ZIP 条目路径无效");
      const nameBuffer = Buffer.from(name, "utf8");
      let meta;
      if (entry.buffer) {
        meta = { size: entry.buffer.length, crc: updateCrc(0, entry.buffer), modified: new Date() };
      } else {
        meta = await fileMeta(entry.sourcePath);
      }
      const stamp = dosDateTime(meta.modified);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt16LE(0x0800, 6);
      local.writeUInt16LE(0, 8);
      local.writeUInt16LE(stamp.time, 10);
      local.writeUInt16LE(stamp.date, 12);
      local.writeUInt32LE(meta.crc, 14);
      local.writeUInt32LE(meta.size, 18);
      local.writeUInt32LE(meta.size, 22);
      local.writeUInt16LE(nameBuffer.length, 26);
      local.writeUInt16LE(0, 28);
      await writeChunk(output, local);
      await writeChunk(output, nameBuffer);
      const localOffset = offset;
      offset += local.length + nameBuffer.length;
      if (entry.buffer) {
        await writeChunk(output, entry.buffer);
      } else {
        await new Promise((resolve, reject) => {
          const input = fs.createReadStream(entry.sourcePath);
          input.on("error", reject);
          input.on("end", resolve);
          input.pipe(output, { end: false });
        });
      }
      offset += meta.size;
      central.push({ nameBuffer, meta, stamp, localOffset });
    }
    const centralOffset = offset;
    for (const item of central) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(0x02014b50, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(0x0800, 8);
      header.writeUInt16LE(0, 10);
      header.writeUInt16LE(item.stamp.time, 12);
      header.writeUInt16LE(item.stamp.date, 14);
      header.writeUInt32LE(item.meta.crc, 16);
      header.writeUInt32LE(item.meta.size, 20);
      header.writeUInt32LE(item.meta.size, 24);
      header.writeUInt16LE(item.nameBuffer.length, 28);
      header.writeUInt32LE(item.localOffset, 42);
      await writeChunk(output, header);
      await writeChunk(output, item.nameBuffer);
      offset += header.length + item.nameBuffer.length;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(offset - centralOffset, 12);
    end.writeUInt32LE(centralOffset, 16);
    await writeChunk(output, end);
    await new Promise((resolve, reject) => {
      output.end(resolve);
      output.on("error", reject);
    });
  } catch (error) {
    output.destroy();
    await fsp.rm(outputPath, { force: true }).catch(() => {});
    throw error;
  }
}

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function docxEntries(document) {
  const blocks = Array.isArray(document?.blocks) ? document.blocks : [{ type: "paragraph", text: String(document?.text || "") }];
  const body = blocks.map((block) => {
    if (block.type === "heading") {
      const level = Math.max(1, Math.min(Number(block.level) || 1, 3));
      return `<w:p><w:pPr><w:pStyle w:val="Heading${level}"/></w:pPr><w:r><w:t>${escapeXml(block.text)}</w:t></w:r></w:p>`;
    }
    if (block.type === "list") {
      return (Array.isArray(block.items) ? block.items : []).map((item) =>
        `<w:p><w:r><w:t>• ${escapeXml(item)}</w:t></w:r></w:p>`).join("");
    }
    if (block.type === "table") {
      const rows = Array.isArray(block.rows) ? block.rows : [];
      return `<w:tbl>${rows.map((row) => `<w:tr>${(Array.isArray(row) ? row : []).map((cell) =>
        `<w:tc><w:p><w:r><w:t>${escapeXml(cell)}</w:t></w:r></w:p></w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
    }
    return `<w:p><w:r><w:t xml:space="preserve">${escapeXml(block.text)}</w:t></w:r></w:p>`;
  }).join("");
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;
  const relationships = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:rPr><w:b/><w:sz w:val="24"/></w:rPr></w:style>
</w:styles>`;
  return [
    { name: "[Content_Types].xml", buffer: Buffer.from(contentTypes) },
    { name: "_rels/.rels", buffer: Buffer.from(relationships) },
    { name: "word/document.xml", buffer: Buffer.from(documentXml) },
    { name: "word/styles.xml", buffer: Buffer.from(styles) },
  ];
}

async function hashFile(filePath) {
  const hash = crypto.createHash("sha256");
  await new Promise((resolve, reject) => {
    const input = fs.createReadStream(filePath);
    input.on("data", (chunk) => hash.update(chunk));
    input.on("end", resolve);
    input.on("error", reject);
  });
  return hash.digest("hex");
}

async function fingerprint(target) {
  try {
    const stat = await fsp.lstat(target);
    if (stat.isSymbolicLink()) throw new Error("不允许操作符号链接或重解析点");
    return {
      exists: true,
      kind: stat.isDirectory() ? "directory" : "file",
      size: stat.size,
      modifiedMs: Math.trunc(stat.mtimeMs),
      sha256: stat.isFile() ? await hashFile(target) : "",
    };
  } catch (error) {
    if (error?.code === "ENOENT") return { exists: false };
    throw error;
  }
}

function sameFingerprint(left, right) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function decodeBase64ToBuffer(value) {
  const normalized = String(value || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error("Base64 内容无效");
  const estimated = Math.floor(normalized.length * 3 / 4);
  if (estimated > MAX_FILE_BYTES) throw new Error("单文件超过 100 MB 限制");
  return Buffer.from(normalized, "base64");
}

async function decodeBase64ToFile(value, outputPath) {
  const normalized = String(value || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!normalized || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) throw new Error("Base64 内容无效");
  const estimated = Math.floor(normalized.length * 3 / 4);
  if (estimated > MAX_FILE_BYTES) throw new Error("单文件超过 100 MB 限制");
  const hash = crypto.createHash("sha256");
  let size = 0;
  let header = Buffer.alloc(0);
  const handle = await fsp.open(outputPath, "wx");
  try {
    const chunkCharacters = 256 * 1024;
    for (let offset = 0; offset < normalized.length; offset += chunkCharacters) {
      let end = Math.min(normalized.length, offset + chunkCharacters);
      if (end < normalized.length) end -= (end - offset) % 4;
      const chunk = Buffer.from(normalized.slice(offset, end), "base64");
      if (header.length < 64 * 1024) header = Buffer.concat([header, chunk.subarray(0, 64 * 1024 - header.length)]);
      size += chunk.length;
      if (size > MAX_FILE_BYTES) throw new Error("单文件超过 100 MB 限制");
      hash.update(chunk);
      await handle.write(chunk);
      offset = end - chunkCharacters;
    }
  } catch (error) {
    await handle.close();
    await fsp.rm(outputPath, { force: true }).catch(() => {});
    throw error;
  }
  await handle.close();
  return { size, sha256: hash.digest("hex"), header };
}

function peInfo(buffer) {
  if (buffer.length < 64 || buffer.toString("ascii", 0, 2) !== "MZ") throw new Error("EXE 缺少有效 MZ 文件头");
  const offset = buffer.readUInt32LE(0x3c);
  if (offset + 6 > buffer.length || buffer.toString("ascii", offset, offset + 4) !== "PE\u0000\u0000") {
    throw new Error("EXE 缺少有效 PE 文件头");
  }
  const machine = buffer.readUInt16LE(offset + 4);
  return { machine, architecture: machine === 0x8664 ? "x64" : machine === 0x14c ? "x86" : machine === 0xaa64 ? "arm64" : `0x${machine.toString(16)}` };
}

async function textDiffPreview(target, nextText, before) {
  if (!before.exists || before.kind !== "file" || before.size > 256 * 1024) {
    return { kind: before.exists ? "unavailable" : "create", preview: String(nextText).slice(0, 12000), truncated: String(nextText).length > 12000 };
  }
  const previous = await fsp.readFile(target, "utf8");
  const oldLines = previous.split(/\r?\n/);
  const newLines = String(nextText).split(/\r?\n/);
  const lines = [];
  const length = Math.max(oldLines.length, newLines.length);
  for (let index = 0; index < length && lines.length < 240; index += 1) {
    if (oldLines[index] === newLines[index]) continue;
    if (oldLines[index] !== undefined) lines.push(`- ${oldLines[index]}`);
    if (newLines[index] !== undefined) lines.push(`+ ${newLines[index]}`);
  }
  return { kind: "replace", preview: lines.join("\n").slice(0, 20000), truncated: lines.length >= 240 };
}

async function collectZipSources(sources) {
  const entries = [];
  async function addSource(sourcePath, archivePath) {
    const stat = await fsp.lstat(sourcePath);
    if (stat.isSymbolicLink()) throw new Error(`ZIP 不允许符号链接：${sourcePath}`);
    if (stat.isDirectory()) {
      for (const child of await fsp.readdir(sourcePath)) {
        await addSource(path.join(sourcePath, child), path.posix.join(archivePath, child));
        if (entries.length > 5000) throw new Error("ZIP 文件条目超过 5000 项限制");
      }
    } else if (stat.isFile()) {
      entries.push({ name: archivePath, sourcePath });
    }
  }
  for (const item of sources) {
    const sourcePath = path.resolve(String(item.path || item));
    const archiveName = String(item.name || path.basename(sourcePath)).replace(/\\/g, "/");
    if (path.isAbsolute(archiveName) || archiveName.split("/").includes("..")) throw new Error("ZIP 内部路径无效");
    await addSource(sourcePath, archiveName);
  }
  return entries;
}

class ActionEngine {
  constructor(options) {
    this.database = options.database;
    this.shell = options.shell;
    this.stagingRoot = options.stagingRoot;
    this.backupRoot = options.backupRoot;
    this.databasePath = options.databasePath;
    this.appPath = options.appPath;
    this.renderPdf = options.renderPdf;
    this.generateMedia = options.generateMedia;
    this.getProfile = options.getProfile;
    this.emit = options.emit || (() => {});
  }

  protectedRoots() {
    const platformRoots = process.platform === "win32"
      ? [
        process.env.SystemRoot || "C:\\Windows",
        process.env.ProgramFiles || "C:\\Program Files",
        process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)",
        process.env.ProgramData || "C:\\ProgramData",
        "C:\\Boot",
        "C:\\Recovery",
        "C:\\System Volume Information",
        "C:\\$Recycle.Bin",
      ]
      : ["/System", "/usr", "/bin", "/sbin", "/etc", "/Applications", "/Library"];
    return [...platformRoots, this.databasePath, this.appPath, this.stagingRoot, this.backupRoot].filter(Boolean);
  }

  async validateTarget(input) {
    if (typeof input !== "string" || !path.isAbsolute(input)) throw new Error("目标必须是绝对路径");
    if (input.slice(path.parse(input).root.length).split(/[\\/]/).includes("..")) {
      throw new Error("目标路径不得包含路径穿越片段");
    }
    const target = path.resolve(input);
    if (this.protectedRoots().some((root) => isWithin(target, root))) throw new Error(`受保护路径不允许修改：${target}`);
    let current = target;
    while (!fs.existsSync(current)) {
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
    const real = await fsp.realpath(current);
    if (this.protectedRoots().some((root) => isWithin(real, root))) throw new Error(`目标父目录位于受保护路径：${target}`);
    const relative = path.relative(current, target);
    let cursor = current;
    for (const segment of relative.split(path.sep).filter(Boolean)) {
      cursor = path.join(cursor, segment);
      try {
        const stat = await fsp.lstat(cursor);
        if (stat.isSymbolicLink()) throw new Error(`不允许经过符号链接或重解析点：${cursor}`);
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
      }
    }
    return target;
  }

  publicPlan(plan) {
    return {
      ...plan,
      operations: plan.operations.map(({ stagedPath, backupPath, sourceContent, base64, ...operation }) => ({
        ...operation,
        previewUrl: stagedPath && fs.existsSync(stagedPath) && /^(image|audio|video)\//i.test(operation.mimeType || "")
          ? `wencore-preview://plan/${encodeURIComponent(plan.id)}/${encodeURIComponent(operation.id)}`
          : undefined,
      })),
    };
  }

  async stageOperation(planDir, operation, index) {
    const type = String(operation.type || "");
    if (!ACTION_TYPES.has(type)) throw new Error(`不支持的操作类型：${type}`);
    const target = await this.validateTarget(operation.target);
    const before = await fingerprint(target);
    const stagedPath = path.join(planDir, `${String(index).padStart(3, "0")}.payload`);
    let size = 0;
    let mimeType = String(operation.mimeType || "") || mimeFromPath(target);
    let mediaModel = "";
    let diff;
    if (type === "create_directory" || type === "trash") {
      // No payload is needed.
    } else if (type === "write_text") {
      const content = String(operation.content || "");
      const buffer = Buffer.from(content, "utf8");
      await fsp.writeFile(stagedPath, buffer, { flag: "wx" });
      size = buffer.length;
      mimeType ||= "text/plain; charset=utf-8";
      diff = await textDiffPreview(target, content, before);
    } else if (type === "write_base64") {
      const decoded = await decodeBase64ToFile(operation.base64, stagedPath);
      if (path.extname(target).toLowerCase() === ".exe") Object.assign(operation, { pe: peInfo(decoded.header) });
      size = decoded.size;
      mimeType ||= "application/octet-stream";
    } else if (type === "create_docx") {
      await createStoredZip(stagedPath, docxEntries(operation.document || { text: operation.content || "" }));
      size = (await fsp.stat(stagedPath)).size;
      mimeType = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    } else if (type === "create_pdf") {
      const buffer = await this.renderPdf(operation);
      await fsp.writeFile(stagedPath, buffer, { flag: "wx" });
      size = buffer.length;
      mimeType = "application/pdf";
    } else if (type === "create_zip") {
      const entries = await collectZipSources(Array.isArray(operation.sources) ? operation.sources : []);
      await createStoredZip(stagedPath, entries);
      size = (await fsp.stat(stagedPath)).size;
      mimeType = "application/zip";
    } else if (type === "generate_media") {
      const profile = this.getProfile();
      const generated = await this.generateMedia(profile, operation);
      await fsp.writeFile(stagedPath, generated.buffer, { flag: "wx" });
      size = generated.buffer.length;
      mimeType = generated.mimeType || mimeType;
      mediaModel = generated.model;
    }
    if (size > MAX_FILE_BYTES) throw new Error(`单文件超过 100 MB 限制：${target}`);
    const sha256 = size ? await hashFile(stagedPath) : "";
    if (operation.declaredSize != null && Number(operation.declaredSize) !== size) {
      throw new Error(`声明大小与实际大小不一致：${target}`);
    }
    if (operation.sha256 && String(operation.sha256).toLowerCase() !== sha256) {
      throw new Error(`声明 SHA-256 与实际内容不一致：${target}`);
    }
    return {
      id: randomId("action"),
      type,
      target,
      description: String(operation.description || "").slice(0, 500),
      risk: type === "trash" || before.exists ? "high" : "medium",
      before,
      size,
      sha256,
      mimeType,
      mediaModel,
      pe: operation.pe,
      diff,
      stagedPath: size ? stagedPath : "",
      status: "pending",
    };
  }

  async createPlan(input) {
    const operations = Array.isArray(input?.operations) ? input.operations : [];
    if (!operations.length || operations.length > MAX_OPERATIONS) throw new Error("操作方案必须包含 1 至 50 项");
    const pendingPlans = this.database.listPendingActionPlans();
    for (const pending of pendingPlans) {
      if (new Date(pending.expiresAt).getTime() >= Date.now()) continue;
      await this.updatePlan(pending, "expired");
      await fsp.rm(path.join(this.stagingRoot, pending.id), { recursive: true, force: true }).catch(() => {});
    }
    if (this.database.listPendingActionPlans().length >= 20) {
      throw new Error("待确认文件方案已达到 20 个，请先确认或取消已有方案");
    }
    const id = randomId("plan");
    const planDir = path.join(this.stagingRoot, id);
    await fsp.mkdir(planDir, { recursive: true });
    try {
      const staged = [];
      let totalBytes = 0;
      for (let index = 0; index < operations.length; index += 1) {
        const operation = await this.stageOperation(planDir, operations[index], index);
        totalBytes += operation.size;
        if (totalBytes > MAX_PLAN_BYTES) throw new Error("单次方案累计超过 500 MB 限制");
        staged.push(operation);
      }
      const now = new Date();
      const plan = {
        id,
        confirmationToken: randomId("confirm"),
        conversationId: input.conversationId || null,
        requestId: input.requestId || null,
        status: "pending",
        summary: String(input.summary || "AI 文件操作方案").slice(0, 1000),
        operations: staged,
        totalBytes,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + PLAN_TTL_MS).toISOString(),
        result: {},
      };
      this.database.saveActionPlan(plan);
      this.database.audit({
        id: randomId("audit"),
        action: "action-plan:pending",
        target: plan.id,
        status: "pending",
        details: {
          conversationId: plan.conversationId,
          requestId: plan.requestId,
          operations: plan.operations.map((operation) => ({
            type: operation.type,
            target: operation.target,
            size: operation.size,
            sha256: operation.sha256,
          })),
        },
      });
      this.emit("created", this.publicPlan(plan));
      return this.publicPlan(plan);
    } catch (error) {
      await fsp.rm(planDir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
  }

  async updatePlan(plan, status, result = plan.result || {}) {
    const next = { ...plan, status, result, updatedAt: new Date().toISOString() };
    this.database.saveActionPlan(next);
    this.database.audit({
      id: randomId("audit"),
      action: `action-plan:${status}`,
      target: next.id,
      status,
      details: {
        conversationId: next.conversationId,
        requestId: next.requestId,
        operations: next.operations.map((operation) => ({
          type: operation.type,
          target: operation.target,
          size: operation.size,
          sha256: operation.sha256,
        })),
        result,
      },
    });
    this.emit(status, this.publicPlan(next));
    return next;
  }

  async confirmPlan(planId, confirmationToken) {
    let plan = this.database.getActionPlan(planId);
    if (!plan) throw new Error("操作方案不存在");
    if (plan.status !== "pending") throw new Error("操作方案已处理或不可重复确认");
    if (!confirmationToken || confirmationToken !== plan.confirmationToken) throw new Error("一次性确认令牌无效");
    if (new Date(plan.expiresAt).getTime() < Date.now()) {
      await this.updatePlan(plan, "expired");
      await fsp.rm(path.join(this.stagingRoot, plan.id), { recursive: true, force: true }).catch(() => {});
      throw new Error("操作方案已过期，请重新生成");
    }
    for (const operation of plan.operations) {
      await this.validateTarget(operation.target);
      const current = await fingerprint(operation.target);
      if (!sameFingerprint(current, operation.before)) throw new Error(`目标已发生变化，请重新生成方案：${operation.target}`);
    }
    plan = await this.updatePlan({ ...plan, confirmationToken: "", confirmedAt: new Date().toISOString() }, "confirmed");
    plan = await this.updatePlan(plan, "staging");
    const backupDir = path.join(this.backupRoot, plan.id);
    await fsp.mkdir(backupDir, { recursive: true });
    const completed = [];
    try {
      plan = await this.updatePlan(plan, "executing");
      for (let index = 0; index < plan.operations.length; index += 1) {
        const operation = plan.operations[index];
        const result = { id: operation.id, target: operation.target, type: operation.type, status: "running" };
        this.emit("item", { planId: plan.id, ...result });
        if (operation.type === "create_directory") {
          await fsp.mkdir(operation.target, { recursive: false });
          completed.push({ ...result, created: true, status: "completed", rollbackAvailable: true });
        } else if (operation.type === "trash") {
          await this.shell.trashItem(operation.target);
          completed.push({ ...result, trashed: true, status: "completed", rollbackAvailable: false });
        } else {
          if (operation.before.kind === "directory") throw new Error(`不允许使用文件内容覆盖目录：${operation.target}`);
          await fsp.mkdir(path.dirname(operation.target), { recursive: true });
          let backupPath = "";
          if (operation.before.exists) {
            backupPath = path.join(backupDir, `${String(index).padStart(3, "0")}-${path.basename(operation.target)}`);
            await fsp.copyFile(operation.target, backupPath);
          }
          const tempTarget = `${operation.target}.wencore-${plan.id}.tmp`;
          const displacedTarget = `${operation.target}.wencore-${plan.id}.previous`;
          await fsp.copyFile(operation.stagedPath, tempTarget);
          if (await fingerprint(operation.target).then((value) => !sameFingerprint(value, operation.before))) {
            await fsp.rm(tempTarget, { force: true });
            throw new Error(`写入前目标发生变化：${operation.target}`);
          }
          try {
            if (operation.before.exists) await fsp.rename(operation.target, displacedTarget);
            await fsp.rename(tempTarget, operation.target);
            const after = await fingerprint(operation.target);
            if (after.sha256 !== operation.sha256) throw new Error(`写入后校验失败：${operation.target}`);
            await fsp.rm(displacedTarget, { force: true });
            completed.push({
              ...result,
              created: !operation.before.exists,
              backupPath,
              after,
              status: "completed",
              rollbackAvailable: true,
            });
          } catch (error) {
            await fsp.rm(tempTarget, { force: true }).catch(() => {});
            await fsp.rm(operation.target, { force: true }).catch(() => {});
            if (fs.existsSync(displacedTarget)) await fsp.rename(displacedTarget, operation.target).catch(() => {});
            else if (backupPath) await fsp.copyFile(backupPath, operation.target).catch(() => {});
            throw error;
          }
        }
        this.emit("item", { planId: plan.id, ...completed.at(-1) });
      }
      const finished = await this.updatePlan(plan, "completed", { completed });
      await fsp.rm(path.join(this.stagingRoot, plan.id), { recursive: true, force: true }).catch(() => {});
      return this.publicPlan(finished);
    } catch (error) {
      await this.rollbackCompleted(plan, completed).catch(() => {});
      const failed = await this.updatePlan(plan, completed.some((item) => item.trashed) ? "partial" : "failed", {
        completed,
        error: error?.message || String(error),
      });
      await fsp.rm(path.join(this.stagingRoot, plan.id), { recursive: true, force: true }).catch(() => {});
      throw Object.assign(new Error(error?.message || String(error)), { plan: this.publicPlan(failed) });
    }
  }

  async rollbackCompleted(plan, completed) {
    for (const item of [...completed].reverse()) {
      if (!item.rollbackAvailable) continue;
      if (item.backupPath) {
        await fsp.copyFile(item.backupPath, item.target);
      } else if (item.created) {
        await fsp.rm(item.target, { recursive: true, force: true });
      }
    }
  }

  async rollbackPlan(planId) {
    const plan = this.database.getActionPlan(planId);
    if (!plan || !["completed", "partial", "failed"].includes(plan.status)) throw new Error("当前方案不可回滚");
    await this.rollbackCompleted(plan, plan.result?.completed || []);
    const rolledBack = await this.updatePlan(plan, "rolled_back", { ...plan.result, rolledBackAt: new Date().toISOString() });
    await fsp.rm(path.join(this.backupRoot, plan.id), { recursive: true, force: true }).catch(() => {});
    return this.publicPlan(rolledBack);
  }

  async cancelPlan(planId) {
    const plan = this.database.getActionPlan(planId);
    if (!plan || plan.status !== "pending") throw new Error("当前方案不可取消");
    await fsp.rm(path.join(this.stagingRoot, plan.id), { recursive: true, force: true }).catch(() => {});
    return this.publicPlan(await this.updatePlan(plan, "cancelled"));
  }

  getPlan(planId) {
    const plan = this.database.getActionPlan(planId);
    return plan ? this.publicPlan(plan) : null;
  }

  getPreviewPath(planId, operationId) {
    const plan = this.database.getActionPlan(planId);
    const operation = plan?.operations?.find((item) => item.id === operationId);
    if (!operation?.stagedPath || !/^(image|audio|video)\//i.test(operation.mimeType || "")) return null;
    if (!isWithin(operation.stagedPath, path.join(this.stagingRoot, plan.id))) return null;
    return fs.existsSync(operation.stagedPath) ? operation.stagedPath : null;
  }
}

module.exports = {
  ACTION_TYPES,
  ActionEngine,
  MAX_FILE_BYTES,
  MAX_OPERATIONS,
  MAX_PLAN_BYTES,
  createStoredZip,
  decodeBase64ToFile,
  decodeBase64ToBuffer,
  docxEntries,
  peInfo,
};
