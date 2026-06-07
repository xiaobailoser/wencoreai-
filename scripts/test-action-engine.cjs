const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { AppDatabase } = require("../electron/database.cjs");
const { ActionEngine, MAX_FILE_BYTES, MAX_PLAN_BYTES, peInfo } = require("../electron/action-engine.cjs");

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "wencore-actions-"));
  const targets = path.join(root, "targets");
  const staging = path.join(root, "internal", "staging");
  const backups = path.join(root, "internal", "backups");
  const databasePath = path.join(root, "internal", "test.sqlite");
  await fs.mkdir(targets, { recursive: true });
  const database = new AppDatabase(databasePath);
  const engine = new ActionEngine({
    database,
    stagingRoot: staging,
    backupRoot: backups,
    databasePath,
    appPath: path.join(root, "application"),
    shell: {
      trashItem: async (target) => {
        await fs.rename(target, `${target}.trashed`);
      },
    },
    renderPdf: async () => Buffer.from("%PDF-1.7\nWenCore\n%%EOF"),
    generateMedia: async () => ({
      buffer: Buffer.from("generated-media"),
      mimeType: "image/png",
      model: "mock-image",
    }),
    getProfile: () => ({ provider: "mock", capabilities: {} }),
  });

  const textPath = path.join(targets, "hello.txt");
  const pending = await engine.createPlan({
    summary: "Create text",
    operations: [{ type: "write_text", target: textPath, content: "hello" }],
  });
  await assert.rejects(fs.stat(textPath));
  await assert.rejects(engine.confirmPlan(pending.id, "wrong"), /令牌/);
  const completed = await engine.confirmPlan(pending.id, pending.confirmationToken);
  assert.equal(completed.status, "completed");
  assert.equal(await fs.readFile(textPath, "utf8"), "hello");
  await assert.rejects(engine.confirmPlan(pending.id, pending.confirmationToken), /不可重复确认/);

  const overwrite = await engine.createPlan({
    summary: "Overwrite text",
    operations: [{ type: "write_text", target: textPath, content: "updated" }],
  });
  assert.equal(overwrite.operations[0].before.exists, true);
  await engine.confirmPlan(overwrite.id, overwrite.confirmationToken);
  assert.equal(await fs.readFile(textPath, "utf8"), "updated");
  const rolledBack = await engine.rollbackPlan(overwrite.id);
  assert.equal(rolledBack.status, "rolled_back");
  assert.equal(await fs.readFile(textPath, "utf8"), "hello");

  const cancelledPath = path.join(targets, "cancelled.txt");
  const cancelled = await engine.createPlan({
    summary: "Cancel text",
    operations: [{ type: "write_text", target: cancelledPath, content: "never written" }],
  });
  assert.equal((await engine.cancelPlan(cancelled.id)).status, "cancelled");
  await assert.rejects(fs.stat(cancelledPath));

  const expiredPath = path.join(targets, "expired.txt");
  const expired = await engine.createPlan({
    summary: "Expired",
    operations: [{ type: "write_text", target: expiredPath, content: "expired" }],
  });
  database.saveActionPlan({ ...database.getActionPlan(expired.id), expiresAt: new Date(0).toISOString() });
  await assert.rejects(engine.confirmPlan(expired.id, expired.confirmationToken), /过期/);
  assert.equal(engine.getPlan(expired.id).status, "expired");
  await assert.rejects(fs.stat(expiredPath));

  const binaryPath = path.join(targets, "binary.bin");
  const binary = Buffer.from([0, 1, 2, 3, 254, 255]);
  const binaryPlan = await engine.createPlan({
    summary: "Binary",
    operations: [{
      type: "write_base64",
      target: binaryPath,
      base64: binary.toString("base64"),
      declaredSize: binary.length,
    }],
  });
  await engine.confirmPlan(binaryPlan.id, binaryPlan.confirmationToken);
  assert.deepEqual(await fs.readFile(binaryPath), binary);

  const exe = Buffer.alloc(512);
  exe.write("MZ", 0, "ascii");
  exe.writeUInt32LE(0x80, 0x3c);
  exe.write("PE\0\0", 0x80, "ascii");
  exe.writeUInt16LE(0x8664, 0x84);
  assert.equal(peInfo(exe).architecture, "x64");
  const exePath = path.join(targets, "sample.exe");
  const exePlan = await engine.createPlan({
    summary: "Save EXE without execution",
    operations: [{ type: "write_base64", target: exePath, base64: exe.toString("base64") }],
  });
  assert.equal(exePlan.operations[0].pe.architecture, "x64");
  await engine.confirmPlan(exePlan.id, exePlan.confirmationToken);
  assert.deepEqual(await fs.readFile(exePath), exe);
  await assert.rejects(
    engine.createPlan({
      summary: "Invalid EXE",
      operations: [{ type: "write_base64", target: path.join(targets, "invalid.exe"), base64: Buffer.from("bad").toString("base64") }],
    }),
    /MZ/,
  );

  const docxPath = path.join(targets, "report.docx");
  const pdfPath = path.join(targets, "report.pdf");
  const mediaPath = path.join(targets, "image.png");
  const formats = await engine.createPlan({
    summary: "Document and media formats",
    operations: [
      { type: "create_docx", target: docxPath, document: { blocks: [{ type: "heading", text: "WenCore" }] } },
      { type: "create_pdf", target: pdfPath, html: "<h1>WenCore</h1>" },
      { type: "generate_media", target: mediaPath, mediaType: "image", prompt: "blue circle" },
    ],
  });
  assert.ok(formats.operations.find((item) => item.target === mediaPath).previewUrl);
  await engine.confirmPlan(formats.id, formats.confirmationToken);
  assert.equal((await fs.readFile(docxPath)).subarray(0, 2).toString(), "PK");
  assert.equal((await fs.readFile(pdfPath)).subarray(0, 4).toString(), "%PDF");

  const zipPath = path.join(targets, "bundle.zip");
  const zipPlan = await engine.createPlan({
    summary: "ZIP",
    operations: [{ type: "create_zip", target: zipPath, sources: [{ path: textPath, name: "docs/hello.txt" }] }],
  });
  await engine.confirmPlan(zipPlan.id, zipPlan.confirmationToken);
  assert.equal((await fs.readFile(zipPath)).subarray(0, 2).toString(), "PK");

  const directoryPath = path.join(targets, "created-directory");
  const directoryPlan = await engine.createPlan({
    summary: "Directory rollback",
    operations: [{ type: "create_directory", target: directoryPath }],
  });
  await engine.confirmPlan(directoryPlan.id, directoryPlan.confirmationToken);
  await engine.rollbackPlan(directoryPlan.id);
  await assert.rejects(fs.stat(directoryPath));

  const trashPath = path.join(targets, "trash-me.txt");
  await fs.writeFile(trashPath, "trash");
  const trashPlan = await engine.createPlan({
    summary: "Recycle",
    operations: [{ type: "trash", target: trashPath }],
  });
  await engine.confirmPlan(trashPlan.id, trashPlan.confirmationToken);
  await assert.rejects(fs.stat(trashPath));
  assert.equal(await fs.readFile(`${trashPath}.trashed`, "utf8"), "trash");

  await assert.rejects(
    engine.createPlan({
      summary: "Protected",
      operations: [{ type: "write_text", target: databasePath, content: "no" }],
    }),
    /保护/,
  );
  await assert.rejects(
    engine.createPlan({
      summary: "Traversal",
      operations: [{ type: "write_text", target: `${targets}${path.sep}..${path.sep}escape.txt`, content: "no" }],
    }),
    /路径穿越/,
  );

  assert.equal(MAX_FILE_BYTES, 100 * 1024 * 1024);
  assert.equal(MAX_PLAN_BYTES, 500 * 1024 * 1024);
  assert.ok(database.listActionPlans(null, 20).length === 0);
  database.close();
  await fs.rm(root, { recursive: true, force: true });
  console.log("Action engine tests passed");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
