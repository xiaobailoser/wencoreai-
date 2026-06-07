const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const electronRoot = path.dirname(require.resolve("electron/package.json"));
const executablePath = path.join(
  electronRoot,
  "dist",
  fs.readFileSync(path.join(electronRoot, "path.txt"), "utf8").trim(),
);

const child = spawn(executablePath, [path.join(__dirname, ".."), ...process.argv.slice(2)], {
  stdio: "inherit",
  windowsHide: false,
});

child.on("exit", (code) => process.exit(code ?? 0));
child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
