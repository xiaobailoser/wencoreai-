const { app } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { AppDatabase } = require("../electron/database.cjs");

try {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ai-pc-electron-"));
  const database = new AppDatabase(path.join(root, "runtime.sqlite"));
  database.setSetting("runtime", { electron: process.versions.electron, node: process.versions.node });
  const value = database.getSetting("runtime");
  database.close();
  fs.rmSync(root, { recursive: true, force: true });
  console.log(JSON.stringify({ passed: true, ...value }));
  app.exit(0);
} catch (error) {
  console.error(error);
  app.exit(1);
}
