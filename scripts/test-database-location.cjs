const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "wencore-db-location-"));
const userData = path.join(root, "user-data");
const databaseDirectory = path.join(root, "database");
const electronRoot = path.dirname(require.resolve("electron/package.json"));
const executablePath = path.join(
  electronRoot,
  "dist",
  fs.readFileSync(path.join(electronRoot, "path.txt"), "utf8").trim(),
);

const child = spawn(executablePath, [
  path.join(__dirname, ".."),
  "--database-smoke-test",
  `--user-data-dir=${userData}`,
], {
  env: { ...process.env, WENCORE_DATABASE_DIR: databaseDirectory },
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
});

let stdout = "";
let stderr = "";
child.stdout.on("data", (chunk) => { stdout += chunk.toString(); });
child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
child.on("exit", (code) => {
  try {
    if (code !== 0) throw new Error(stderr || `Electron exited with code ${code}`);
    const databasePath = path.join(databaseDirectory, "wencore.sqlite");
    const locationConfig = path.join(userData, "database-location.json");
    if (!fs.existsSync(databasePath)) throw new Error("Database file was not created");
    if (!fs.existsSync(locationConfig)) throw new Error("Database location config was not created");
    const saved = JSON.parse(fs.readFileSync(locationConfig, "utf8"));
    if (path.resolve(saved.databasePath) !== path.resolve(databasePath)) throw new Error("Saved database path is incorrect");
    console.log(JSON.stringify({ passed: true, databasePath, output: stdout.trim() }));
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
