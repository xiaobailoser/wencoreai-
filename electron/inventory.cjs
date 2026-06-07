const { execFile } = require("node:child_process");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

async function powershellJson(script, fallback = [], options = {}) {
  if (process.platform !== "win32") return fallback;
  const command = `
    $ErrorActionPreference = 'Stop'
    $result = & {
      ${script}
    }
    @($result) | ConvertTo-Json -Depth 6 -Compress
  `;
  const encoded = Buffer.from(command, "utf16le").toString("base64");
  try {
    const { stdout, stderr } = await execFileAsync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
      { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: options.timeout ?? 45000 },
    );
    if (stderr?.trim() && !stdout?.trim()) throw new Error(stderr.trim());
    const parsed = JSON.parse(stdout.trim() || "[]");
    if (Array.isArray(fallback)) return Array.isArray(parsed) ? parsed : (parsed == null ? fallback : [parsed]);
    return Array.isArray(parsed) && parsed.length === 1 ? parsed[0] : (parsed ?? fallback);
  } catch (error) {
    if (options.allowFailure) return fallback;
    const detail = error?.stderr?.trim() || error?.message || String(error);
    throw new Error(`Windows 数据采集失败：${detail.slice(0, 600)}`);
  }
}

async function getSoftwareInventory() {
  if (process.platform === "darwin") {
    const items = [];
    for (const directory of ["/Applications", path.join(os.homedir(), "Applications")]) {
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (entry.isDirectory() && entry.name.endsWith(".app")) {
          items.push({ name: entry.name.replace(/\.app$/i, ""), version: "", publisher: "macOS 应用", location: path.join(directory, entry.name), size: 0 });
        }
      }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }
  if (process.platform === "linux") {
    const items = [];
    for (const directory of ["/usr/share/applications", path.join(os.homedir(), ".local", "share", "applications")]) {
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".desktop")) continue;
        const content = await readText(path.join(directory, entry.name));
        const name = content.match(/^Name=(.+)$/m)?.[1]?.trim();
        if (name) items.push({ name, version: "", publisher: "Linux 应用", location: path.join(directory, entry.name), size: 0 });
      }
    }
    return items.sort((a, b) => a.name.localeCompare(b.name));
  }
  const script = `
    $paths = @(
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*',
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'
    )
    Get-ItemProperty -Path $paths -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName } |
      Select-Object @{n='name';e={$_.DisplayName}},
                    @{n='version';e={$_.DisplayVersion}},
                    @{n='publisher';e={$_.Publisher}},
                    @{n='installDate';e={$_.InstallDate}},
                    @{n='size';e={[int64]$_.EstimatedSize * 1KB}},
                    @{n='location';e={$_.InstallLocation}},
                    @{n='uninstall';e={$_.UninstallString}} |
      Sort-Object name -Unique |
      Sort-Object size -Descending
  `;
  return powershellJson(script);
}

async function getStartupInventory() {
  if (process.platform !== "win32") {
    const directories = process.platform === "darwin"
      ? [path.join(os.homedir(), "Library", "LaunchAgents"), "/Library/LaunchAgents", "/Library/LaunchDaemons"]
      : [path.join(os.homedir(), ".config", "autostart"), "/etc/xdg/autostart"];
    const items = [];
    for (const directory of directories) {
      const entries = await fs.readdir(directory, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        items.push({
          name: entry.name.replace(/\.(plist|desktop)$/i, ""),
          command: path.join(directory, entry.name),
          source: directory,
          enabled: true,
          impact: "待评估",
        });
      }
    }
    return items;
  }
  const script = `
    $items = @()
    $runPaths = @(
      'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      'HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run'
    )
    foreach ($runPath in $runPaths) {
      if (Test-Path $runPath) {
        $item = Get-ItemProperty $runPath
        foreach ($property in $item.PSObject.Properties) {
          if ($property.Name -notmatch '^PS') {
            $items += [pscustomobject]@{ name=$property.Name; command=[string]$property.Value; source=$runPath; enabled=$true; impact='中' }
          }
        }
      }
    }
    $startupFolders = @(
      [Environment]::GetFolderPath('Startup'),
      [Environment]::GetFolderPath('CommonStartup')
    )
    foreach ($folder in $startupFolders) {
      Get-ChildItem $folder -ErrorAction SilentlyContinue | ForEach-Object {
        $items += [pscustomobject]@{ name=$_.BaseName; command=$_.FullName; source=$folder; enabled=$true; impact='中' }
      }
    }
    $items | Sort-Object name -Unique
  `;
  return powershellJson(script);
}

async function readText(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

function parseSteamLibraries(text) {
  const paths = [];
  for (const match of text.matchAll(/"path"\s+"([^"]+)"/g)) paths.push(match[1].replace(/\\\\/g, "\\"));
  return paths;
}

async function getGameInventory() {
  const games = [];
  const steamRoots = process.platform === "win32"
    ? [
      process.env["PROGRAMFILES(X86)"] && path.join(process.env["PROGRAMFILES(X86)"], "Steam"),
      process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, "Steam"),
    ].filter(Boolean)
    : process.platform === "darwin"
      ? [path.join(os.homedir(), "Library", "Application Support", "Steam")]
      : [path.join(os.homedir(), ".steam", "steam"), path.join(os.homedir(), ".local", "share", "Steam")];
  const libraries = new Set();
  for (const root of steamRoots) {
    if (await fs.stat(root).catch(() => null)) {
      libraries.add(root);
      const vdf = await readText(path.join(root, "steamapps", "libraryfolders.vdf"));
      for (const library of parseSteamLibraries(vdf)) libraries.add(library);
    }
  }
  for (const library of libraries) {
    const steamApps = path.join(library, "steamapps");
    const manifests = await fs.readdir(steamApps, { withFileTypes: true }).catch(() => []);
    for (const manifest of manifests) {
      if (!manifest.isFile() || !/^appmanifest_\d+\.acf$/i.test(manifest.name)) continue;
      const content = await readText(path.join(steamApps, manifest.name));
      const name = content.match(/"name"\s+"([^"]+)"/)?.[1];
      const installDir = content.match(/"installdir"\s+"([^"]+)"/)?.[1];
      const lastUpdated = Number(content.match(/"LastUpdated"\s+"(\d+)"/i)?.[1] || 0);
      if (name && installDir) {
        games.push({
          platform: "Steam",
          name,
          path: path.join(steamApps, "common", installDir),
          lastPlayed: lastUpdated ? new Date(lastUpdated * 1000).toISOString() : "",
        });
      }
    }
  }
  if (process.platform === "win32") {
    const epicManifests = path.join(process.env.PROGRAMDATA || "C:\\ProgramData", "Epic", "EpicGamesLauncher", "Data", "Manifests");
    const epicFiles = await fs.readdir(epicManifests, { withFileTypes: true }).catch(() => []);
    for (const file of epicFiles) {
      if (!file.isFile() || !file.name.endsWith(".item")) continue;
      try {
        const manifest = JSON.parse(await fs.readFile(path.join(epicManifests, file.name), "utf8"));
        if (manifest.DisplayName && manifest.InstallLocation) {
          games.push({ platform: "Epic", name: manifest.DisplayName, path: manifest.InstallLocation, lastPlayed: "" });
        }
      } catch {
        // Ignore malformed third-party manifests.
      }
    }
  }
  return games;
}

async function getHardwareHealth() {
  let disks = await powershellJson(`
    Get-PhysicalDisk -ErrorAction SilentlyContinue |
      Select-Object @{n='name';e={$_.FriendlyName}},
                    @{n='mediaType';e={[string]$_.MediaType}},
                    @{n='busType';e={[string]$_.BusType}},
                    @{n='health';e={[string]$_.HealthStatus}},
                    @{n='operationalStatus';e={[string]$_.OperationalStatus}},
                    @{n='size';e={[int64]$_.Size}}
  `, [], { allowFailure: true });
  if (!disks.length) {
    disks = await powershellJson(`
      Get-CimInstance Win32_DiskDrive -ErrorAction SilentlyContinue |
        Select-Object @{n='name';e={$_.Model}},
                      @{n='mediaType';e={$_.MediaType}},
                      @{n='busType';e={$_.InterfaceType}},
                      @{n='health';e={$_.Status}},
                      @{n='operationalStatus';e={$_.Status}},
                      @{n='size';e={[int64]$_.Size}}
    `, [], { allowFailure: true });
  }
  const battery = await powershellJson(`
    Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue |
      Select-Object @{n='name';e={$_.Name}},
                    @{n='status';e={$_.Status}},
                    @{n='chargePercent';e={$_.EstimatedChargeRemaining}}
  `, [], { allowFailure: true });
  let gpu = [];
  try {
    const { stdout } = await execFileAsync("nvidia-smi.exe", [
      "--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total",
      "--format=csv,noheader,nounits",
    ], { windowsHide: true, timeout: 5000 });
    gpu = stdout.trim().split(/\r?\n/).filter(Boolean).map((line) => {
      const [name, temperature, utilization, memoryUsed, memoryTotal] = line.split(",").map((part) => part.trim());
      return { name, temperature: Number(temperature), utilization: Number(utilization), memoryUsed: Number(memoryUsed), memoryTotal: Number(memoryTotal) };
    });
  } catch {
    gpu = [];
  }
  return { disks, battery, gpu, capturedAt: new Date().toISOString() };
}

function getPerformanceSample(previousCpu) {
  const cpus = os.cpus();
  const totals = cpus.reduce((acc, cpu) => {
    const total = Object.values(cpu.times).reduce((sum, value) => sum + value, 0);
    acc.idle += cpu.times.idle;
    acc.total += total;
    return acc;
  }, { idle: 0, total: 0 });
  let cpuPercent = 0;
  if (previousCpu && totals.total > previousCpu.total) {
    const idleDelta = totals.idle - previousCpu.idle;
    const totalDelta = totals.total - previousCpu.total;
    cpuPercent = Math.max(0, Math.min(100, 100 - (idleDelta / totalDelta) * 100));
  }
  const memoryTotal = os.totalmem();
  const memoryUsed = memoryTotal - os.freemem();
  return {
    capturedAt: new Date().toISOString(),
    cpuPercent,
    memoryPercent: memoryTotal ? (memoryUsed / memoryTotal) * 100 : 0,
    memoryUsed,
    memoryTotal,
    cpuTimes: totals,
  };
}

module.exports = {
  getSoftwareInventory,
  getStartupInventory,
  getGameInventory,
  getHardwareHealth,
  getPerformanceSample,
};
