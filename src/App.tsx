import { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeSanitize from "rehype-sanitize";
import {
  Activity,
  AppWindow,
  ArrowUpRight,
  Bot,
  Box,
  CheckCircle2,
  ChevronRight,
  CircleGauge,
  Cpu,
  Database,
  FolderOpen,
  Gamepad2,
  HardDrive,
  Home,
  LoaderCircle,
  MemoryStick,
  MessageSquareText,
  MoreHorizontal,
  PackageOpen,
  Plus,
  Rocket,
  ScanLine,
  ScrollText,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Thermometer,
  Trash2,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  Treemap,
} from "recharts";
import type {
  ActionPlan,
  ActionProgressEvent,
  AiCallResult,
  AiConversation,
  AiExecutionLog,
  AiProvider,
  AiSettings,
  AiStreamEvent,
  CleanupCandidate,
  CleanupPlanResult,
  DatabaseLocation,
  InventoryKind,
  PerformanceSample,
  ScanFile,
  ScanProgress,
  ScanResult,
  SchedulerSettings,
  SystemOverview,
} from "./types";

type Page = "dashboard" | "storage" | "cleanup" | "software" | "startup" | "games" | "monitor" | "assistant" | "settings";

const GB = 1024 ** 3;
const categoryColors: Record<string, string> = {
  视频: "#8b5cf6",
  图片: "#06b6d4",
  音频: "#ec4899",
  文档: "#22c55e",
  压缩包: "#f59e0b",
  安装包: "#fb7185",
  缓存: "#fbbf24",
  游戏: "#3b82f6",
  代码: "#14b8a6",
  虚拟机: "#ef4444",
  其他: "#64748b",
};

const toolLabels: Record<string, string> = {
  analyze_request: "AI 正在判断需要读取的内容",
  get_latest_system_snapshot: "读取系统配置",
  list_volumes: "读取磁盘容量",
  get_scan_freshness: "检查最新扫描",
  search_large_files: "查询大文件",
  get_directory_children: "查询目录占用",
  read_explicit_file: "读取明确指定的文件",
  scan_path: "扫描指定路径",
  get_cleanup_candidates: "分析清理候选",
  get_software_inventory: "读取软件清单",
  get_startup_items: "读取启动项",
  get_game_inventory: "读取游戏库",
  get_hardware_health: "读取硬件健康",
  get_duplicate_groups: "检测重复文件",
  get_performance_history: "读取性能记录",
};

const navItems: { id: Page; label: string; icon: typeof Home }[] = [
  { id: "assistant", label: "wencoreAI", icon: Bot },
  { id: "dashboard", label: "首页", icon: Home },
  { id: "storage", label: "存储分析", icon: HardDrive },
  { id: "cleanup", label: "AI 清理", icon: Sparkles },
  { id: "software", label: "软件管理", icon: PackageOpen },
  { id: "startup", label: "启动优化", icon: Rocket },
  { id: "games", label: "游戏中心", icon: Gamepad2 },
  { id: "monitor", label: "性能监控", icon: Activity },
  { id: "settings", label: "设置", icon: Settings },
];

const mockSystem: SystemOverview = {
  hostname: "DESKTOP",
  platform: "Windows 11 Pro",
  arch: "x64",
  cpu: "Intel Core i7 高性能处理器",
  cores: 16,
  memoryTotal: 32 * GB,
  memoryFree: 17 * GB,
  gpu: "NVIDIA GeForce RTX",
  disks: [
    { name: "C:\\", total: 300 * GB, used: 272 * GB, free: 28 * GB, format: "NTFS" },
    { name: "D:\\", total: 653 * GB, used: 488 * GB, free: 165 * GB, format: "NTFS" },
  ],
  score: { total: 82, grade: "A", dimensions: { CPU: 91, 内存: 88, 硬盘: 61, 系统: 86 } },
  summary: "整体配置属于中高端水平。当前主要瓶颈是系统盘空间偏低，建议优先清理缓存和大型下载文件。",
};

const mockScan: ScanResult = {
  rootPath: "C:\\Users\\User",
  totalSize: 94 * GB,
  fileCount: 16842,
  truncated: false,
  scannedAt: new Date().toISOString(),
  categories: [
    { name: "视频", value: 31 * GB },
    { name: "游戏", value: 24 * GB },
    { name: "代码", value: 12 * GB },
    { name: "安装包", value: 9 * GB },
    { name: "文档", value: 7 * GB },
    { name: "其他", value: 11 * GB },
  ],
  directories: [
    { name: "Downloads", path: "C:\\Users\\User\\Downloads", size: 29 * GB },
    { name: "Videos", path: "C:\\Users\\User\\Videos", size: 22 * GB },
    { name: "Projects", path: "C:\\Users\\User\\Projects", size: 17 * GB },
    { name: "AppData", path: "C:\\Users\\User\\AppData", size: 14 * GB },
    { name: "Documents", path: "C:\\Users\\User\\Documents", size: 8 * GB },
  ],
  topFiles: [
    {
      name: "archive-video.mp4",
      path: "C:\\Users\\User\\Videos\\archive-video.mp4",
      size: 8.4 * GB,
      modified: new Date().toISOString(),
      category: "视频",
      level: "review",
      risk: 55,
      reason: "个人视频，需要确认。",
    },
    {
      name: "old-installer.iso",
      path: "C:\\Users\\User\\Downloads\\old-installer.iso",
      size: 5.7 * GB,
      modified: new Date().toISOString(),
      category: "安装包",
      level: "review",
      risk: 38,
      reason: "可能是已使用的安装镜像。",
    },
  ],
};

const formatBytes = (value = 0) => {
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index >= 3 ? 1 : 0)} ${units[index]}`;
};

const extractLocalPaths = (text: string) => {
  const found = new Set<string>();
  for (const match of text.matchAll(/`([^`\r\n]+)`/g)) {
    const candidate = match[1].trim();
    if (/^[a-zA-Z]:\\/.test(candidate) || /^\/(?:Users|home|tmp|mnt|media|Volumes)\//.test(candidate)) found.add(candidate);
  }
  for (const match of text.matchAll(/[a-zA-Z]:\\[^\s`<>"|?*]+|\/(?:Users|home|tmp|mnt|media|Volumes)\/[^\s`<>]+/g)) {
    found.add(match[0].replace(/[),.;，。；）]+$/, ""));
  }
  return [...found].slice(0, 20);
};

async function openLocalPath(localPath: string) {
  if (!window.pcApi) return;
  try {
    await window.pcApi.openLocation(localPath);
  } catch (error) {
    window.alert(error instanceof Error ? error.message : "路径不存在或无法打开");
  }
}

function LocalPathButtons({ text }: { text: string }) {
  const paths = useMemo(() => extractLocalPaths(text), [text]);
  if (!paths.length) return null;
  return (
    <div className="local-path-buttons">
      {paths.map((localPath) => (
        <button key={localPath} title={localPath} onClick={() => void openLocalPath(localPath)}>
          <FolderOpen size={13} />
          <span>{localPath}</span>
        </button>
      ))}
    </div>
  );
}

const formatVolumeLabel = (name: string) => {
  const windowsDrive = name.match(/^([a-z]):/i)?.[1]?.toUpperCase();
  if (windowsDrive) return `${windowsDrive} 盘`;
  if (name === "/") return "系统根目录";
  return name;
};

function App() {
  const [page, setPage] = useState<Page>("assistant");
  const [system, setSystem] = useState<SystemOverview>(mockSystem);
  const [scan, setScan] = useState<ScanResult>(mockScan);
  const [performance, setPerformance] = useState<PerformanceSample | null>(null);
  const [performanceHistory, setPerformanceHistory] = useState<PerformanceSample[]>([]);
  const [assistantPrompt, setAssistantPrompt] = useState("");
  const [cleanup, setCleanup] = useState<CleanupCandidate[]>([]);
  const [loadingSystem, setLoadingSystem] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [cleanupLoading, setCleanupLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ScanFile | null>(null);
  const [toast, setToast] = useState("");
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);

  useEffect(() => {
    window.pcApi?.getDashboardState()
      .then((state) => {
        setSystem(state.system);
        if (state.scan) setScan(state.scan);
      })
      .catch(() => setToast("系统信息读取受限，已展示演示数据"))
      .finally(() => setLoadingSystem(false));
    if (!window.pcApi) setLoadingSystem(false);
    window.pcApi?.getPerformanceHistory(60).then(setPerformanceHistory);
    window.pcApi?.getPerformanceCurrent().then(setPerformance);
    const stopScan = window.pcApi?.onScanProgress((progress: ScanProgress) => {
      setScanProgress(progress);
      setScanning(!["done", "cancelled", "error"].includes(progress.phase));
      if (progress.phase === "done" && progress.result) setScan(progress.result);
      if (progress.phase === "error") setToast(progress.error || "扫描失败");
    });
    const stopPerformance = window.pcApi?.onPerformanceSample((sample) => {
      setPerformance(sample);
      setPerformanceHistory((current) => [...current.slice(-59), sample]);
    });
    const liveTimer = window.setInterval(() => {
      window.pcApi?.getLiveState()
        .then((state) => {
          setSystem(state.system);
          setPerformance(state.performance);
        })
        .catch(() => {});
    }, 5000);
    return () => {
      stopScan?.();
      stopPerformance?.();
      window.clearInterval(liveTimer);
    };
  }, []);

  const runScan = async (target: "quick" | "select" | "all" | string = "quick") => {
    if (!window.pcApi) {
      setPage("storage");
      setToast("Web 预览模式使用演示数据，桌面版将扫描真实目录");
      return;
    }
    setScanning(true);
    setPage("storage");
    try {
      const result = target === "select"
        ? await window.pcApi.selectAndScan()
        : target === "all"
          ? await window.pcApi.scanAllVolumes()
          : target === "quick"
            ? await window.pcApi.quickScan()
            : await window.pcApi.scanVolume(target);
      if (result) setScan(result);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "扫描失败");
    } finally {
      setScanning(false);
    }
  };

  const loadCleanup = async () => {
    setPage("cleanup");
    if (!window.pcApi) return;
    setCleanupLoading(true);
    try {
      setCleanup(await window.pcApi.getCleanupCandidates());
    } catch {
      setToast("清理候选扫描失败");
    } finally {
      setCleanupLoading(false);
    }
  };

  const navigate = (next: Page) => {
    if (next === "cleanup") void loadCleanup();
    else setPage(next);
  };

  const askFromSearch = (question: string) => {
    setAssistantPrompt(question);
    setPage("assistant");
  };

  const trashSelected = async () => {
    if (!deleteTarget || !window.pcApi) {
      setDeleteTarget(null);
      return;
    }
    try {
      const plan = await window.pcApi.createActionPlan({
        summary: `将 ${deleteTarget.name} 移入回收站`,
        operations: [{ type: "trash", target: deleteTarget.path, description: deleteTarget.reason }],
      });
      await window.pcApi.confirmActionPlan(plan.id, plan.confirmationToken || "");
      setScan((current) => ({
        ...current,
        topFiles: current.topFiles.filter((file) => file.path !== deleteTarget.path),
      }));
      setToast(`已移入回收站：${deleteTarget.name}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "删除失败");
    } finally {
      setDeleteTarget(null);
    }
  };

  const content = (() => {
    switch (page) {
      case "dashboard":
        return <Dashboard system={system} performance={performance} history={performanceHistory} loading={loadingSystem} onScan={() => runScan("all")} onNavigate={navigate} />;
      case "storage":
        return <StoragePage system={system} scan={scan} scanning={scanning} progress={scanProgress} onScan={runScan} onDelete={setDeleteTarget} />;
      case "cleanup":
        return <CleanupPage candidates={cleanup} loading={cleanupLoading} system={system} scan={scan} onOpen={(path) => window.pcApi?.openLocation(path)} />;
      case "assistant":
        return <AssistantPage system={system} scan={scan} initialPrompt={assistantPrompt} onPromptConsumed={() => setAssistantPrompt("")} onNavigate={navigate} />;
      case "software":
      case "startup":
      case "games":
      case "monitor":
        return <FeaturePage page={page} onNavigate={navigate} />;
      case "settings":
        return <SettingsPage />;
    }
  })();

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Sparkles size={20} /></div>
          <div><strong>wencoreAI</strong><span>PC Intelligence</span></div>
        </div>
        <nav>
          {navItems.map((item) => (
            <button key={item.id} className={page === item.id ? "nav-item active" : "nav-item"} onClick={() => navigate(item.id)}>
              <item.icon size={19} />
              <span>{item.label}</span>
              {item.id === "cleanup" && <i>AI</i>}
            </button>
          ))}
        </nav>
        <div className="sidebar-health">
          <div className="mini-orbit"><ShieldCheck size={20} /></div>
          <div><strong>实时保护</strong><span>系统状态正常</span></div>
          <span className="online-dot" />
        </div>
        <div className="profile">
          <div className="avatar">{system.hostname.slice(0, 1).toUpperCase()}</div>
          <div><strong>{system.hostname}</strong><span>{system.platform}</span></div>
          <MoreHorizontal size={17} />
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <GlobalSearch onNavigate={navigate} onAsk={askFromSearch} />
          <div className="top-actions">
            <span className="status-pill"><span />设备在线</span>
            <button className="icon-button"><MessageSquareText size={18} /></button>
          </div>
        </header>
        <div className="page-content">{content}</div>
      </main>

      {deleteTarget && (
        <div className="modal-backdrop">
          <div className="confirm-modal">
            <button className="modal-close" onClick={() => setDeleteTarget(null)}><X size={18} /></button>
            <div className="danger-icon"><Trash2 size={25} /></div>
            <h3>移入回收站？</h3>
            <p>将处理 <strong>{deleteTarget.name}</strong>（{formatBytes(deleteTarget.size)}）。你仍可以从系统回收站恢复。</p>
            <div className={`risk-note ${deleteTarget.level}`}>
              <ShieldAlert size={18} />
              <span>风险评分 {deleteTarget.risk}%：{deleteTarget.reason}</span>
            </div>
            <div className="modal-actions">
              <button className="button secondary" onClick={() => setDeleteTarget(null)}>取消</button>
              <button className="button danger" onClick={trashSelected}>移入回收站</button>
            </div>
          </div>
        </div>
      )}
      {toast && <div className="toast" onAnimationEnd={() => setToast("")}>{toast}</div>}
    </div>
  );
}

function GlobalSearch({ onNavigate, onAsk }: { onNavigate: (page: Page) => void; onAsk: (question: string) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<ScanFile[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const aliases: Record<Page, string> = {
    dashboard: "首页 状态 评分 配置",
    storage: "存储分析 磁盘 C盘 D盘 大文件",
    cleanup: "AI清理 缓存 重复文件 释放空间",
    software: "软件管理 应用 卸载",
    startup: "启动优化 开机 自启动",
    games: "游戏中心 Steam Epic 游戏库",
    monitor: "性能监控 CPU 内存 温度 硬件",
    assistant: "Wen AI助手 对话 提问",
    settings: "设置 模型 服务商 API",
  };
  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return navItems.slice(0, 5);
    return navItems.filter((item) => `${item.label} ${aliases[item.id]}`.toLowerCase().includes(term)).slice(0, 5);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (!term || !window.pcApi) {
      setFiles([]);
      return;
    }
    const timer = window.setTimeout(() => {
      window.pcApi?.searchFiles({ query: term, limit: 6 }).then(setFiles).catch(() => setFiles([]));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  const submit = () => {
    const text = query.trim();
    if (!text) return;
    if (matches[0]) onNavigate(matches[0].id);
    else if (files[0]) void window.pcApi?.openLocation(files[0].path);
    else onAsk(text);
    setOpen(false);
  };

  return (
    <div className="global-search">
      <div className="search-box">
        <Search size={17} />
        <input ref={inputRef} value={query} onFocus={() => setOpen(true)} onBlur={() => window.setTimeout(() => setOpen(false), 140)} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => event.key === "Enter" && submit()} placeholder="Wen 搜索：文件、功能或直接提问" />
        <kbd>Ctrl K</kbd>
      </div>
      {open && (
        <div className="search-panel">
          <span className="search-section-title">功能</span>
          {matches.map((item) => <button key={item.id} onMouseDown={() => onNavigate(item.id)}><item.icon size={15} /><span>{item.label}</span><small>打开模块</small></button>)}
          {files.length > 0 && <span className="search-section-title">最新扫描文件</span>}
          {files.map((file) => <button key={file.path} onMouseDown={() => void window.pcApi?.openLocation(file.path)}><FolderOpen size={15} /><span>{file.name}</span><small>{formatBytes(file.size)}</small></button>)}
          {query.trim() && <button className="ask-wen" onMouseDown={() => onAsk(query.trim())}><Sparkles size={15} /><span>询问 WenCore AI</span><small>“{query.trim().slice(0, 28)}”</small></button>}
        </div>
      )}
    </div>
  );
}

function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description: string; actions?: React.ReactNode }) {
  return (
    <div className="page-header">
      <div><span className="eyebrow">{eyebrow}</span><h1>{title}</h1><p>{description}</p></div>
      {actions && <div className="header-actions">{actions}</div>}
    </div>
  );
}

function Dashboard({ system, performance, history, loading, onScan, onNavigate }: {
  system: SystemOverview;
  performance: PerformanceSample | null;
  history: PerformanceSample[];
  loading: boolean;
  onScan: () => void;
  onNavigate: (page: Page) => void;
}) {
  const systemDisk = system.disks[0];
  const dimensions = Object.entries(system.score.dimensions);
  const usageData = history.length
    ? history.map((sample) => ({ name: sample.capturedAt, value: sample.cpuPercent }))
    : [{ name: "等待采样", value: 0 }];
  const cpuPercent = Math.round(performance?.cpuPercent || 0);
  const memoryPercent = Math.round(performance?.memoryPercent || 0);

  return (
    <>
      <PageHeader
        eyebrow="SYSTEM OVERVIEW"
        title="下午好，电脑状态一目了然"
        description={`实时状态更新于 ${new Date(system.capturedAt || Date.now()).toLocaleTimeString()}，性能数据每 2 秒刷新。`}
        actions={<><button className="button secondary" onClick={() => onNavigate("monitor")}><Activity size={17} />实时监控</button><button className="button primary" onClick={onScan}><ScanLine size={17} />整机扫描</button></>}
      />

      <section className="hero-grid">
        <article className="glass-card score-card">
          <div className="card-label"><CircleGauge size={17} />电脑综合评分<span className="live-tag">实时</span></div>
          <div className="score-layout">
            <div className="score-ring" style={{ "--score": `${system.score.total * 3.6}deg` } as React.CSSProperties}>
              <div><strong>{loading ? "--" : system.score.total}</strong><span>表现优秀</span></div>
              <b>{system.score.grade}</b>
            </div>
            <div className="score-bars">
              {dimensions.map(([name, value]) => (
                <div className="metric-row" key={name}>
                  <span>{name}</span><div><i style={{ width: `${value}%` }} /></div><strong>{value}</strong>
                </div>
              ))}
            </div>
          </div>
          <div className="score-footer"><CheckCircle2 size={17} /><span>较上次体检提升 <strong>3 分</strong></span><button onClick={() => onNavigate("monitor")}>查看报告 <ChevronRight size={15} /></button></div>
        </article>

        <article className="glass-card ai-summary">
          <div className="ai-card-head"><div className="ai-orb"><Sparkles size={22} /></div><div><span>AI INSIGHT</span><h3>智能体检总结</h3></div><span className="ai-badge">AI</span></div>
          <p>{system.summary}</p>
          <div className="bottleneck">
            <TriangleAlert size={18} />
            <div><strong>首要优化项</strong><span>{systemDisk ? `${systemDisk.name} 剩余 ${formatBytes(systemDisk.free)}` : "等待磁盘信息"}</span></div>
            <button onClick={() => onNavigate("cleanup")}>去优化 <ArrowUpRight size={15} /></button>
          </div>
          <button className="text-button" onClick={() => onNavigate("assistant")}><Bot size={17} />与 AI 深入分析 <ChevronRight size={16} /></button>
        </article>
      </section>

      <section className="spec-grid">
        <SpecCard icon={Cpu} color="blue" label="处理器" value={system.cpu} note={`${system.cores} 逻辑核心`} score="性能强劲" />
        <SpecCard icon={Box} color="purple" label="显卡" value={system.gpu} note="图形设备" score="运行正常" />
        <SpecCard icon={MemoryStick} color="cyan" label="内存" value={formatBytes(system.memoryTotal)} note={`当前可用 ${formatBytes(system.memoryFree)}`} score="容量充足" />
        <SpecCard icon={HardDrive} color="orange" label="系统盘" value={systemDisk ? formatBytes(systemDisk.total) : "检测中"} note={systemDisk ? `已使用 ${Math.round(systemDisk.used / systemDisk.total * 100)}%` : "等待读取"} score="建议清理" warning />
      </section>

      <section className="dashboard-lower">
        <article className="glass-card disk-overview">
          <div className="section-heading"><div><h3>磁盘空间</h3><p>实时存储使用情况</p></div><button onClick={() => onNavigate("storage")}>查看详情 <ChevronRight size={15} /></button></div>
          <div className="disk-list">
            {system.disks.map((disk, index) => {
              const usedPercent = Math.round(disk.used / disk.total * 100);
              return (
                <div className="disk-row" key={disk.name}>
                  <div className={`drive-icon drive-${index}`}><HardDrive size={19} /></div>
                  <div className="drive-main">
                    <div><strong>{disk.name} {index === 0 ? "系统盘" : "数据盘"}</strong><span>{formatBytes(disk.free)} 可用，共 {formatBytes(disk.total)}</span></div>
                    <div className="progress"><i style={{ width: `${usedPercent}%` }} /></div>
                  </div>
                  <b className={usedPercent > 85 ? "warning-text" : ""}>{usedPercent}%</b>
                </div>
              );
            })}
          </div>
        </article>

        <article className="glass-card performance-card">
          <div className="section-heading"><div><h3>系统负载</h3><p>实时 2 秒采样趋势</p></div><span className="normal-tag">实时更新</span></div>
          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={usageData}>
                <defs><linearGradient id="loadGradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#5b8cff" stopOpacity={0.45} /><stop offset="100%" stopColor="#5b8cff" stopOpacity={0} /></linearGradient></defs>
                <Area type="monotone" dataKey="value" stroke="#7aa2ff" strokeWidth={2.5} fill="url(#loadGradient)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="load-stats"><span><i className="dot blue" />CPU <strong>{cpuPercent}%</strong></span><span><i className="dot purple" />内存 <strong>{memoryPercent}%</strong></span><span><i className="dot green" />采样 <strong>2 秒</strong></span></div>
        </article>
      </section>
    </>
  );
}

function SpecCard({ icon: Icon, color, label, value, note, score, warning = false }: {
  icon: typeof Cpu; color: string; label: string; value: string; note: string; score: string; warning?: boolean;
}) {
  return (
    <article className="glass-card spec-card">
      <div className={`spec-icon ${color}`}><Icon size={21} /></div>
      <div className="spec-copy"><span>{label}</span><strong title={value}>{value}</strong><small>{note}</small></div>
      <span className={warning ? "chip warning" : "chip"}>{score}</span>
    </article>
  );
}

function StoragePage({ system, scan, scanning, progress, onScan, onDelete }: {
  system: SystemOverview;
  scan: ScanResult;
  scanning: boolean;
  progress: ScanProgress | null;
  onScan: (target: "quick" | "select" | "all" | string) => void;
  onDelete: (file: ScanFile) => void;
}) {
  const treemapData = scan.directories.map((item, index) => ({
    ...item,
    fill: Object.values(categoryColors)[index % Object.values(categoryColors).length],
  }));
  return (
    <>
      <PageHeader
        eyebrow="STORAGE INTELLIGENCE"
        title="存储空间分析"
        description={`当前分析位置：${scan.rootPath}`}
        actions={scanning
          ? <button className="button muted" onClick={() => window.pcApi?.cancelScan()}><X size={17} />停止扫描</button>
          : <><button className="button secondary" onClick={() => onScan("select")}><FolderOpen size={17} />选择目录</button><button className="button primary" onClick={() => onScan("all")}><ScanLine size={17} />整机分析</button></>}
      />
      <div className="volume-actions">
        {system.disks.map((disk) => <button key={disk.name} disabled={scanning} className={scan.rootPath.toLowerCase() === disk.name.toLowerCase() ? "active" : ""} onClick={() => onScan(disk.name)}><HardDrive size={15} /><span>{formatVolumeLabel(disk.name)}</span><small>{formatBytes(disk.free)} 可用</small></button>)}
        <button disabled={scanning} className={scan.rootPath === "此电脑" ? "active" : ""} onClick={() => onScan("all")}><Database size={15} /><span>整个电脑</span><small>同步分析全部固定磁盘</small></button>
      </div>
      {scanning && progress && <div className="scan-progress glass-card"><LoaderCircle className="spin" size={16} /><div><strong>{progress.currentVolume ? `${progress.currentVolume} · ` : ""}已扫描 {(progress.fileCount || 0).toLocaleString()} 个文件 · {formatBytes(progress.totalSize || 0)}</strong><span>{progress.currentPath || progress.rootPath || "准备扫描..."}</span></div></div>}

      <section className="storage-summary">
        <div className="summary-stat"><Database size={19} /><div><span>已分析空间</span><strong>{formatBytes(scan.totalSize)}</strong></div></div>
        <div className="summary-stat"><ScanLine size={19} /><div><span>已扫描文件</span><strong>{scan.fileCount.toLocaleString()}</strong></div></div>
        <div className="summary-stat"><Box size={19} /><div><span>文件分类</span><strong>{scan.categories.length}</strong></div></div>
        <div className="summary-stat warning"><TriangleAlert size={19} /><div><span>超大文件</span><strong>{scan.topFiles.filter((file) => file.size >= GB).length}</strong></div></div>
      </section>

      <section className="storage-charts">
        <article className="glass-card treemap-card">
          <div className="section-heading"><div><h3>目录热力图</h3><p>面积越大，占用空间越多</p></div><span className="scan-path">{scan.truncated ? "已达扫描上限" : "扫描完成"}</span></div>
          <div className="treemap-wrap">
            {treemapData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <Treemap data={treemapData} dataKey="size" stroke="#081321" content={<TreemapCell />} />
              </ResponsiveContainer>
            ) : <EmptyState text="此目录没有可显示的文件" />}
          </div>
        </article>

        <article className="glass-card category-card">
          <div className="section-heading"><div><h3>文件类型</h3><p>按文件内容分类</p></div></div>
          <div className="donut-wrap">
            <ResponsiveContainer width="58%" height="100%">
              <PieChart>
                <Pie data={scan.categories} dataKey="value" nameKey="name" innerRadius={63} outerRadius={92} paddingAngle={3}>
                  {scan.categories.map((item) => <Cell key={item.name} fill={categoryColors[item.name] ?? "#64748b"} />)}
                </Pie>
                <Tooltip formatter={(value) => formatBytes(Number(value))} contentStyle={{ background: "#111d2d", border: "1px solid #27364b", borderRadius: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="category-legend">
              {scan.categories.slice(0, 7).map((item) => <div key={item.name}><i style={{ background: categoryColors[item.name] ?? "#64748b" }} /><span>{item.name}</span><strong>{formatBytes(item.value)}</strong></div>)}
            </div>
          </div>
        </article>
      </section>

      <article className="glass-card file-table-card">
        <div className="section-heading"><div><h3>Top 大文件</h3><p>优先查看最可能释放空间的文件</p></div><span>{scan.topFiles.length} 个结果</span></div>
        <div className="file-table">
          <div className="file-row table-head"><span>文件</span><span>分类</span><span>大小</span><span>AI 判断</span><span>操作</span></div>
          {scan.topFiles.slice(0, 20).map((file) => (
            <div className="file-row" key={file.path}>
              <div className="file-name"><div className={`file-type type-${file.category}`}>{file.name.split(".").pop()?.slice(0, 3).toUpperCase()}</div><div><strong>{file.name}</strong><span title={file.path}>{file.path}</span></div></div>
              <span>{file.category}</span>
              <strong>{formatBytes(file.size)}</strong>
              <span className={`risk-chip ${file.level}`}>{file.level === "safe" ? "可清理" : file.level === "keep" ? "需保留" : "需确认"} · {file.risk}%</span>
              <div className="row-actions"><button title="打开位置" onClick={() => window.pcApi?.openLocation(file.path)}><FolderOpen size={16} /></button><button title="移入回收站" disabled={file.level === "keep"} onClick={() => onDelete(file)}><Trash2 size={16} /></button></div>
            </div>
          ))}
          {!scan.topFiles.length && <EmptyState text="没有发现超过 20 MB 的大文件" />}
        </div>
      </article>
    </>
  );
}

function TreemapCell(props: { x?: number; y?: number; width?: number; height?: number; name?: string; size?: number; fill?: string }) {
  const { x = 0, y = 0, width = 0, height = 0, name = "", size = 0, fill = "#3b82f6" } = props;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} rx={8} fill={fill} fillOpacity={0.84} stroke="#081321" strokeWidth={4} />
      {width > 90 && height > 46 && <><text x={x + 12} y={y + 23} fill="#fff" fontSize={13} fontWeight={700}>{name.slice(0, 18)}</text><text x={x + 12} y={y + 41} fill="rgba(255,255,255,.72)" fontSize={11}>{formatBytes(size)}</text></>}
    </g>
  );
}

function CleanupPage({ candidates, loading, system, scan, onOpen }: {
  candidates: CleanupCandidate[];
  loading: boolean;
  system: SystemOverview;
  scan: ScanResult;
  onOpen: (path: string) => void;
}) {
  const fallback: CleanupCandidate[] = [
    { label: "浏览器与应用缓存", path: "等待桌面端扫描", size: 2.8 * GB, count: 9241, level: "safe", risk: 8, reason: "可重新生成的临时内容。" },
    { label: "下载目录", path: "等待桌面端扫描", size: 8.4 * GB, count: 486, level: "review", risk: 55, reason: "可能包含个人文件。" },
  ];
  const rows = candidates.length ? candidates : fallback;
  const reclaimable = rows.filter((item) => item.level === "safe").reduce((sum, item) => sum + item.size, 0);
  const [generating, setGenerating] = useState(false);
  const [plan, setPlan] = useState<CleanupPlanResult | null>(null);
  const [planError, setPlanError] = useState("");
  const [duplicates, setDuplicates] = useState<Array<{ hash: string; size: number; reclaimable: number; files: ScanFile[] }>>([]);
  const [duplicateLoading, setDuplicateLoading] = useState(false);

  const generatePlan = async () => {
    if (!window.pcApi) {
      setPlanError("请在桌面应用中使用云端 AI 清理方案");
      return;
    }
    setGenerating(true);
    setPlanError("");
    try {
      if (!candidates.length) throw new Error("请先等待清理候选扫描完成");
      const context = JSON.stringify({
        score: system.score,
        cpu: system.cpu,
        memoryTotal: system.memoryTotal,
        disks: system.disks,
        scannedRoot: scan.rootPath,
        scannedBytes: scan.totalSize,
        categories: scan.categories,
      });
      setPlan(await window.pcApi.generateCleanupPlan({ candidates, context }));
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : "AI 清理方案生成失败");
    } finally {
      setGenerating(false);
    }
  };

  const detectDuplicates = async () => {
    if (!window.pcApi) return;
    setDuplicateLoading(true);
    setPlanError("");
    try {
      const result = await window.pcApi.refreshInventory("duplicates");
      setDuplicates(Array.isArray(result.data) ? result.data as typeof duplicates : []);
    } catch (error) {
      setPlanError(error instanceof Error ? error.message : "重复文件检测失败");
    } finally {
      setDuplicateLoading(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="AI CLEANUP ENGINE" title="AI 安全清理" description="先分析风险，再由你确认。应用不会静默删除任何个人文件。" actions={<><button className="button secondary" disabled={duplicateLoading || loading} onClick={() => void detectDuplicates()}>{duplicateLoading ? <LoaderCircle className="spin" size={17} /> : <Search size={17} />}{duplicateLoading ? "检测中..." : "检测重复文件"}</button><button className="button primary" disabled={generating || loading} onClick={generatePlan}>{generating ? <LoaderCircle className="spin" size={17} /> : <Sparkles size={17} />}{generating ? "AI 分析中..." : "生成清理方案"}</button></>} />
      {(plan || planError) && (
        <section className={`ai-plan-panel glass-card ${planError ? "error" : ""}`}>
          {planError ? (
            <><TriangleAlert size={21} /><div><strong>清理方案生成失败</strong><p>{planError}</p></div><button className="button secondary" onClick={generatePlan}>重试</button></>
          ) : plan && (
            <>
              <div className="plan-head">
                <div className="ai-orb"><Sparkles size={20} /></div>
                <div><span className="eyebrow">{plan.provider.toUpperCase()} · {plan.model}</span><h3>AI 清理方案</h3><p>{plan.plan.summary}</p></div>
                <div className="plan-total"><strong>{formatBytes(plan.plan.estimatedBytes)}</strong><span>预计可释放</span></div>
              </div>
              <div className="plan-actions">
                {plan.plan.actions.map((action) => (
                  <div key={action.path}>
                    <span className={`risk-chip ${action.risk}`}>{action.risk === "safe" ? "低风险" : "需确认"}</span>
                    <div><strong>{action.title}</strong><small title={action.path}>{action.path}</small><p>{action.reason}</p></div>
                    <b>{formatBytes(action.size)}</b>
                  </div>
                ))}
              </div>
              <div className="plan-foot"><span>响应耗时 {(plan.latencyMs / 1000).toFixed(1)} 秒 · 方案仅供确认，不会自动删除</span><button className="button secondary" onClick={generatePlan}>重新生成</button></div>
            </>
          )}
        </section>
      )}
      <section className="cleanup-hero glass-card">
        <div className="cleanup-orb"><span>{formatBytes(reclaimable)}</span><small>建议清理</small></div>
        <div className="cleanup-copy"><span className="eyebrow">SMART RECOMMENDATION</span><h2>发现可安全释放的空间</h2><p>AI 已根据路径、文件类型和系统规则完成初步判断。绿色项目风险较低，黄色项目需要你逐项确认。</p><div><span><ShieldCheck size={16} />不删除系统核心文件</span><span><Trash2 size={16} />默认移入回收站</span><span><Search size={16} />支持打开位置检查</span></div></div>
      </section>
      <section className="cleanup-grid">
        {loading ? <div className="loading-panel"><LoaderCircle className="spin" /><span>正在分析常见缓存与下载目录...</span></div> : rows.map((item) => (
          <article className="glass-card cleanup-item" key={item.path}>
            <div className={`cleanup-status ${item.level}`}><span>{item.level === "safe" ? <ShieldCheck size={20} /> : <TriangleAlert size={20} />}</span><div><strong>{item.level === "safe" ? "可安全清理" : "需要确认"}</strong><small>风险 {item.risk}%</small></div></div>
            <h3>{item.label}</h3><p>{item.reason}</p>
            <div className="cleanup-meta"><span>{formatBytes(item.size)}</span><small>{item.count.toLocaleString()} 个文件</small></div>
            <div className="cleanup-actions"><button className="button secondary" onClick={() => onOpen(item.path)}><FolderOpen size={16} />打开位置</button><button className={item.level === "safe" ? "button primary" : "button muted"} disabled>选择文件</button></div>
          </article>
        ))}
        <article className="glass-card cleanup-item blocked">
          <div className="cleanup-status keep"><span><ShieldAlert size={20} /></span><div><strong>禁止直接删除</strong><small>高风险区域</small></div></div>
          <h3>系统与应用目录</h3><p>Windows、Program Files、Boot 和驱动仓库被清理引擎永久保护。</p>
          <div className="cleanup-meta"><span>系统保护</span><small>需通过卸载或系统工具处理</small></div>
          <div className="cleanup-actions"><button className="button secondary" disabled>查看规则</button></div>
        </article>
      </section>
      {duplicates.length > 0 && <section className="glass-card duplicate-results"><div className="section-heading"><div><h3>重复文件组</h3><p>使用大小分组与 SHA-256 文件头校验，删除前仍需逐项确认。</p></div><span>可检查 {formatBytes(duplicates.reduce((sum, group) => sum + group.reclaimable, 0))}</span></div>{duplicates.slice(0, 20).map((group) => <div className="duplicate-group" key={group.hash}><strong>{formatBytes(group.size)} · {group.files.length} 份</strong>{group.files.map((file) => <button key={file.path} onClick={() => onOpen(file.path)}><FolderOpen size={13} />{file.path}</button>)}</div>)}</section>}
    </>
  );
}

function AssistantPage({ system, scan, initialPrompt, onPromptConsumed, onNavigate }: {
  system: SystemOverview;
  scan: ScanResult;
  initialPrompt: string;
  onPromptConsumed: () => void;
  onNavigate: (page: Page) => void;
}) {
  type ChatEntry = {
    id: string;
    role: "ai" | "user";
    text: string;
    meta?: string;
    tools?: string[];
    createdAt?: string;
  };

  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [conversations, setConversations] = useState<AiConversation[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [logs, setLogs] = useState<AiExecutionLog[]>([]);
  const [plans, setPlans] = useState<ActionPlan[]>([]);
  const [logsOpen, setLogsOpen] = useState(false);
  const [loadingConversation, setLoadingConversation] = useState(true);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [service, setService] = useState("读取配置中");
  const requestRef = useRef("");
  const conversationRef = useRef("");
  const suggestions = ["为什么 C 盘满了？", "帮我规划释放 20GB", "我应该升级什么硬件？"];

  const refreshConversations = async () => {
    const items = await window.pcApi?.listConversations() || [];
    setConversations(items);
    return items;
  };

  const loadConversation = async (id: string) => {
    if (!window.pcApi || sending) return;
    setLoadingConversation(true);
    const [conversation, storedLogs, storedPlans] = await Promise.all([
      window.pcApi.getConversation(id),
      window.pcApi.getConversationLogs(id, 800),
      window.pcApi.listActionPlans(id, 50),
    ]);
    if (conversation) {
      conversationRef.current = conversation.id;
      setConversationId(conversation.id);
      setMessages((conversation.messages || []).map((message) => ({
        id: message.id,
        role: message.role === "assistant" ? "ai" : "user",
        text: message.content || String(message.meta?.error || ""),
        meta: [message.meta?.provider, message.meta?.model].filter(Boolean).join(" · "),
        createdAt: message.createdAt,
      })));
      setLogs(storedLogs);
      setPlans(storedPlans);
    }
    setLoadingConversation(false);
  };

  const createNewConversation = async () => {
    if (!window.pcApi || sending) return null;
    const conversation = await window.pcApi.createConversation({ title: "新对话" });
    conversationRef.current = conversation.id;
    setConversationId(conversation.id);
    setMessages([]);
    setLogs([]);
    setPlans([]);
    setInput("");
    await refreshConversations();
    setLoadingConversation(false);
    return conversation;
  };

  const deleteCurrentConversation = async () => {
    if (!window.pcApi || !conversationId || sending) return;
    if (!window.confirm("删除这个对话及其执行日志？此操作无法撤销。")) return;
    await window.pcApi.deleteConversation(conversationId);
    const remaining = await refreshConversations();
    if (remaining[0]) await loadConversation(remaining[0].id);
    else await createNewConversation();
  };

  useEffect(() => {
    window.pcApi?.getAiSettings()
      .then((settings) => setService(settings.provider === "local" ? "本地规则引擎" : `${settings.name || settings.provider} · ${settings.model}`))
      .catch(() => setService("配置读取失败"));
    void (async () => {
      const items = await refreshConversations();
      if (items[0]) await loadConversation(items[0].id);
      else await createNewConversation();
    })();
    const stopAiEvents = window.pcApi?.onAiStreamEvent((event: AiStreamEvent) => {
      if (event.requestId !== requestRef.current) return;
      if (event.type !== "text_delta") {
        const { requestId, type, phase, logId, createdAt, ...payload } = event;
        setLogs((current) => {
          const next: AiExecutionLog = {
            id: logId || `${requestId}_${type}_${createdAt || Date.now()}`,
            requestId,
            type,
            phase,
            payload,
            createdAt: createdAt || new Date().toISOString(),
          };
          return current.some((item) => item.id === next.id) ? current : [...current, next];
        });
      }
      if (event.type === "start") setService(`${event.provider} · ${event.model}`);
      if (event.type === "phase" && event.message) {
        setMessages((current) => current.map((message) =>
          message.id === event.requestId ? { ...message, meta: event.message } : message,
        ));
      }
      if (event.type === "text_delta" && event.delta) {
        setMessages((current) => current.map((message) =>
          message.id === event.requestId ? { ...message, text: message.text + event.delta } : message,
        ));
      }
      if (event.type === "tool_call" && event.tool) {
        const label = toolLabels[event.tool] || event.tool;
        setMessages((current) => current.map((message) =>
          message.id === event.requestId
            ? { ...message, tools: [...(message.tools || []), `正在执行：${label}`] }
            : message,
        ));
      }
      if (event.type === "tool_result" && event.tool) {
        const label = toolLabels[event.tool] || event.tool;
        setMessages((current) => current.map((message) =>
          message.id === event.requestId
            ? { ...message, tools: [...(message.tools || []).filter((item) => !item.includes(label)), `已完成：${label}`] }
            : message,
        ));
      }
      if (event.type === "action_plan" && event.plan) {
        setPlans((current) => [event.plan!, ...current.filter((plan) => plan.id !== event.plan!.id)]);
      }
      if (event.type === "action_error") {
        setMessages((current) => current.map((message) =>
          message.id === event.requestId
            ? { ...message, meta: `操作方案未创建：${event.error || "未知错误"}` }
            : message,
        ));
      }
      if (event.type === "done") {
        setSending(false);
        void refreshConversations();
      }
      if (event.type === "error") {
        setMessages((current) => current.map((message) =>
          message.id === event.requestId
            ? { ...message, text: message.text || `调用失败：${event.error || "未知错误"}`, meta: "可在实时日志中查看详细过程" }
            : message,
        ));
        setSending(false);
        void refreshConversations();
      }
    });
    const stopActionEvents = window.pcApi?.onActionProgress((event: ActionProgressEvent) => {
      const planId = event.planId || event.id || event.plan?.id;
      if (!planId) return;
      setLogs((current) => [...current, {
        id: `action_${planId}_${event.type}_${event.createdAt}`,
        requestId: planId,
        type: "action",
        phase: event.type,
        payload: event as unknown as Record<string, unknown>,
        createdAt: event.createdAt,
      }]);
      void window.pcApi?.getActionPlan(planId).then((updated) => {
        if (!updated || (updated.conversationId && updated.conversationId !== conversationRef.current)) return;
        setPlans((current) => [updated, ...current.filter((plan) => plan.id !== updated.id)]);
      });
    });
    return () => {
      stopAiEvents?.();
      stopActionEvents?.();
    };
  }, []);

  const send = async (value = input) => {
    const text = value.trim();
    if (!text || sending) return;
    let activeConversationId = conversationRef.current;
    if (!activeConversationId) {
      const created = await createNewConversation();
      activeConversationId = created?.id || "";
    }
    if (!activeConversationId) return;
    const requestId = `ai_${Date.now()}_${Math.random().toString(36).slice(2)}`;
    requestRef.current = requestId;
    const history = messages.filter((message) => message.text.trim()).slice(-14).map((message) => ({
      role: message.role === "ai" ? "assistant" as const : "user" as const,
      content: message.text,
    }));
    setMessages((current) => [
      ...current,
      { id: `user_${requestId}`, role: "user", text, createdAt: new Date().toISOString() },
      { id: requestId, role: "ai", text: "", tools: [], createdAt: new Date().toISOString() },
    ]);
    setInput("");
    setSending(true);
    try {
      if (!window.pcApi) throw new Error("流式 AI 仅支持桌面应用");
      await window.pcApi.startAiStream({
        requestId,
        conversationId: activeConversationId,
        messages: [...history, { role: "user", content: text }],
      });
    } catch (error) {
      setMessages((current) => current.map((message) =>
        message.id === requestId
          ? { ...message, text: message.text || `调用失败：${error instanceof Error ? error.message : "未知错误"}` }
          : message,
      ));
      setSending(false);
    }
  };

  const stop = async () => {
    if (requestRef.current) await window.pcApi?.cancelAiStream(requestRef.current);
    setSending(false);
  };

  const executePlanAction = async (plan: ActionPlan, action: "confirm" | "cancel" | "rollback") => {
    if (!window.pcApi) return;
    try {
      const updated = action === "confirm"
        ? await window.pcApi.confirmActionPlan(plan.id, plan.confirmationToken || "")
        : action === "cancel"
          ? await window.pcApi.cancelActionPlan(plan.id)
          : await window.pcApi.rollbackActionPlan(plan.id);
      setPlans((current) => [updated, ...current.filter((item) => item.id !== updated.id)]);
    } catch (error) {
      const updated = await window.pcApi.getActionPlan(plan.id);
      if (updated) setPlans((current) => [updated, ...current.filter((item) => item.id !== updated.id)]);
      window.alert(error instanceof Error ? error.message : "操作失败");
    }
  };

  useEffect(() => {
    if (!initialPrompt || sending || !conversationId) return;
    void send(initialPrompt);
    onPromptConsumed();
  }, [initialPrompt, conversationId]);

  const logTitle = (log: AiExecutionLog) => {
    if (log.type === "phase") {
      const phaseLabels: Record<string, string> = {
        planning: "第一阶段：理解与规划",
        tool_execution: "第一阶段：调用本机工具",
        answering: "第二阶段：生成回答",
        completed: "执行完成",
      };
      return phaseLabels[log.phase || ""] || "阶段更新";
    }
    if (log.type === "tool_call") return `调用工具：${toolLabels[String(log.payload.tool || "")] || log.payload.tool || "未知工具"}`;
    if (log.type === "tool_result") return `工具返回：${toolLabels[String(log.payload.tool || "")] || log.payload.tool || "未知工具"}`;
    if (log.type === "start") return "开始 AI 请求";
    if (log.type === "usage") return "模型用量";
    if (log.type === "done") return "流式响应结束";
    if (log.type === "action") return `文件执行：${log.phase || "状态更新"}`;
    if (log.type === "error") return "执行错误";
    return log.type;
  };

  return (
    <div className="assistant-layout">
      <aside className="conversation-panel glass-card">
        <div className="conversation-heading">
          <div><span className="eyebrow">MEMORY</span><h3>对话记忆</h3></div>
          <button title="新建对话" disabled={sending} onClick={() => void createNewConversation()}><Plus size={16} /></button>
        </div>
        <div className="conversation-list">
          {conversations.map((conversation) => (
            <button
              className={conversation.id === conversationId ? "active" : ""}
              disabled={sending}
              key={conversation.id}
              onClick={() => void loadConversation(conversation.id)}
            >
              <MessageSquareText size={14} />
              <span><strong>{conversation.title}</strong><small>{conversation.preview || "尚无消息"} · {conversation.messageCount || 0} 条</small></span>
            </button>
          ))}
        </div>
        <button className="conversation-new" disabled={sending} onClick={() => void createNewConversation()}><Plus size={14} />新对话</button>
      </aside>

      <section className="assistant-main glass-card">
        <div className="assistant-header">
          <div className="ai-orb"><Bot size={22} /></div>
          <div><h2>wencoreAI 电脑顾问</h2><p>持久记忆 · 二阶段执行 · {service}</p></div>
          <div className="assistant-header-actions">
            <button title="删除当前对话" disabled={sending} onClick={() => void deleteCurrentConversation()}><Trash2 size={15} /></button>
            <button className={logsOpen ? "active" : ""} onClick={() => setLogsOpen((value) => !value)}><ScrollText size={15} />详细日志</button>
            <span className="online-dot" />
          </div>
        </div>
        <div className="chat-stream">
          {!messages.length && !loadingConversation && (
            <div className="assistant-welcome">
              <Sparkles size={22} />
              <h3>你好，我是 WenCore</h3>
              <p>我会记住这个对话，并按需查询 {system.hostname} 的存储、硬件、软件和性能数据。</p>
            </div>
          )}
          {loadingConversation && <div className="assistant-loading"><LoaderCircle className="spin" size={18} />读取对话记忆...</div>}
          {messages.map((message) => (
            <div className={`chat-message ${message.role}`} key={message.id}>
              {message.role === "ai" && <div className="chat-avatar">{sending && message.id === requestRef.current ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}</div>}
              <div>
                {message.tools?.length ? <div className="tool-activity">{message.tools.map((tool) => <span key={tool}><Database size={12} />{tool}</span>)}</div> : null}
                {message.role === "ai"
                  ? <div className="markdown-body"><ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeSanitize]}>{message.text || (sending ? "正在分析..." : "")}</ReactMarkdown></div>
                  : <p>{message.text}</p>}
                {message.role === "ai" && <LocalPathButtons text={message.text} />}
                {message.meta && <small>{message.meta}</small>}
              </div>
            </div>
          ))}
        </div>
        {plans.length > 0 && (
          <div className="action-plan-list">
            {plans.map((plan) => (
              <article className={`action-plan-card ${plan.status}`} key={plan.id}>
                <div className="action-plan-heading">
                  <div>
                    <span className="eyebrow">FILE ACTION PLAN</span>
                    <h3>{plan.summary}</h3>
                    <p>{plan.operations.length} 项 · {formatBytes(plan.totalBytes)} · 状态：{plan.status}</p>
                  </div>
                  <span className={`plan-status ${plan.status}`}>{plan.status}</span>
                </div>
                <div className="action-operation-list">
                  {plan.operations.map((operation) => (
                    <div className="action-operation" key={operation.id}>
                      <div className="action-operation-icon">
                        {operation.type === "trash" ? <Trash2 size={16} /> : <PackageOpen size={16} />}
                      </div>
                      <div>
                        <strong>{operation.type.replace(/_/g, " ")}</strong>
                        <button title={operation.target} onClick={() => void openLocalPath(operation.target)}>
                          {operation.target}
                        </button>
                        <small>
                          {formatBytes(operation.size)}
                          {operation.sha256 ? ` · SHA-256 ${operation.sha256.slice(0, 16)}…` : ""}
                          {operation.pe ? ` · PE ${operation.pe.architecture}` : ""}
                          {operation.before.exists ? " · 将覆盖/删除现有项目" : " · 新建"}
                        </small>
                        {operation.description && <p>{operation.description}</p>}
                        {operation.diff?.preview && (
                          <details className="action-text-diff">
                            <summary>查看文本差异{operation.diff.truncated ? "（已截断）" : ""}</summary>
                            <pre>{operation.diff.preview}</pre>
                          </details>
                        )}
                        {operation.previewUrl && operation.mimeType?.startsWith("image/") && (
                          <img className="action-media-preview" src={operation.previewUrl} alt={operation.description || "生成图片预览"} />
                        )}
                        {operation.previewUrl && operation.mimeType?.startsWith("audio/") && (
                          <audio className="action-media-player" controls src={operation.previewUrl} />
                        )}
                        {operation.previewUrl && operation.mimeType?.startsWith("video/") && (
                          <video className="action-media-preview" controls src={operation.previewUrl} />
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {plan.result?.error && <div className="plan-error"><TriangleAlert size={14} />{plan.result.error}</div>}
                <div className="action-plan-buttons">
                  {plan.status === "pending" && (
                    <>
                      <button className="button secondary" onClick={() => void executePlanAction(plan, "cancel")}>取消方案</button>
                      <button className="button primary" onClick={() => void executePlanAction(plan, "confirm")}><ShieldCheck size={15} />确认全部</button>
                    </>
                  )}
                  {["completed", "partial", "failed"].includes(plan.status) && (
                    <button className="button secondary" onClick={() => void executePlanAction(plan, "rollback")}>回滚可恢复项目</button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="suggestion-row">{suggestions.map((item) => <button key={item} disabled={sending} onClick={() => void send(item)}>{item}</button>)}</div>
        <div className="chat-input">
          <input value={input} disabled={sending || loadingConversation} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => event.key === "Enter" && void send()} placeholder="询问电脑状态，也可以问普通问题..." />
          {sending
            ? <button className="stop-button" onClick={() => void stop()}><X size={18} /></button>
            : <button disabled={!input.trim()} onClick={() => void send()}><ArrowUpRight size={18} /></button>}
        </div>
      </section>

      <aside className="assistant-context">
        <article className="glass-card">
          <div className="context-title"><div><span className="eyebrow">LIVE TRACE</span><h3>执行过程</h3></div><button onClick={() => setLogsOpen(true)}><ScrollText size={15} /></button></div>
          <div className="execution-stages"><span className={sending ? "active" : ""}><b>1</b>理解问题并选择工具</span><span className={sending ? "active" : ""}><b>2</b>结合结果生成回答</span></div>
          <button className="button secondary log-open-button" onClick={() => setLogsOpen(true)}>查看实时详细日志 · {logs.length}</button>
        </article>
        <article className="glass-card"><span className="eyebrow">LOCAL CONTEXT</span><h3>可按需查询</h3><div className="context-list"><span><Cpu size={17} />系统与硬件摘要</span><span><HardDrive size={17} />扫描路径与大小</span><span><AppWindow size={17} />软件、启动项和游戏库</span><span><ShieldCheck size={17} />只读工具自动执行</span></div><small className="scan-memory">最近扫描：{scan.scannedAt ? new Date(scan.scannedAt).toLocaleString() : "暂无"}</small></article>
        <article className="glass-card action-card"><Zap size={22} /><h3>隐私策略</h3><p>普通问题不附加电脑数据；只有相关问题才调用本机只读工具。</p><button className="button primary" onClick={() => onNavigate("cleanup")}>打开清理方案</button></article>
      </aside>

      {logsOpen && (
        <aside className="ai-log-drawer">
          <div className="log-drawer-header"><div><span className="eyebrow">EXECUTION TRACE</span><h3>实时详细日志</h3><p>规划、工具调用和二阶段回答均保存在当前对话中</p></div><button onClick={() => setLogsOpen(false)}><X size={17} /></button></div>
          <div className="log-stream">
            {!logs.length && <div className="log-empty"><ScrollText size={22} /><span>发送消息后，这里会实时显示 AI 执行过程</span></div>}
            {logs.map((log) => (
              <article className={`log-entry ${log.type} ${log.phase || ""}`} key={log.id}>
                <div><span>{new Date(log.createdAt).toLocaleTimeString()}</span><b>{logTitle(log)}</b></div>
                {log.payload.message ? <p>{String(log.payload.message)}</p> : null}
                {Object.keys(log.payload).some((key) => !["type", "phase", "message"].includes(key)) && (
                  <details>
                    <summary>查看参数与返回数据</summary>
                    <pre>{JSON.stringify(log.payload, null, 2)}</pre>
                  </details>
                )}
              </article>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}

function FeaturePage({ page, onNavigate }: { page: Page; onNavigate: (page: Page) => void }) {
  const config = {
    software: { kind: "software" as InventoryKind, icon: AppWindow, title: "软件管理中心", description: "读取系统应用清单，识别大型软件和安装位置。" },
    startup: { kind: "startup" as InventoryKind, icon: Rocket, title: "启动项优化", description: "读取系统启动配置和启动目录，分析开机启动项。" },
    games: { kind: "games" as InventoryKind, icon: Gamepad2, title: "游戏库分析", description: "聚合 Steam 与 Epic 游戏库，展示安装路径和最近更新时间。" },
    monitor: { kind: "hardware" as InventoryKind, icon: Activity, title: "性能与硬件健康", description: "持续追踪 CPU、内存、GPU 温度、电池和磁盘健康。" },
  }[page as "software" | "startup" | "games" | "monitor"];
  const Icon = config.icon;
  const [data, setData] = useState<unknown>(null);
  const [capturedAt, setCapturedAt] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [samples, setSamples] = useState<PerformanceSample[]>([]);

  const refresh = async () => {
    if (!window.pcApi) return;
    setLoading(true);
    setError("");
    try {
      const result = await window.pcApi.refreshInventory(config.kind);
      setData(result.data);
      setCapturedAt(result.capturedAt);
      if (page === "monitor") setSamples(await window.pcApi.getPerformanceHistory(120));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "检测失败");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    window.pcApi?.getInventory(config.kind).then((result) => {
      if (result) {
        setData(result.data);
        setCapturedAt(result.capturedAt);
      }
      void refresh();
    });
    if (page === "monitor") {
      window.pcApi?.getPerformanceHistory(120).then(setSamples);
      return window.pcApi?.onPerformanceSample((sample) => setSamples((current) => [...current.slice(-119), sample]));
    }
  }, [page]);

  const rows = Array.isArray(data) ? data : [];
  const hardware = !Array.isArray(data) && data && typeof data === "object"
    ? data as { disks?: Array<Record<string, unknown>>; battery?: Array<Record<string, unknown>>; gpu?: Array<Record<string, unknown>> }
    : null;
  const itemCount = rows.length
    || (hardware ? (hardware.disks?.length || 0) + (hardware.battery?.length || 0) + (hardware.gpu?.length || 0) : 0);
  return (
    <>
      <PageHeader eyebrow="SMART MODULE" title={config.title} description={config.description} actions={<button className="button primary" disabled={loading} onClick={() => void refresh()}>{loading ? <LoaderCircle className="spin" size={17} /> : <ScanLine size={17} />}{loading ? "检测中..." : "刷新检测"}</button>} />
      {error && <div className="settings-status error"><TriangleAlert size={15} />{error}</div>}
      <section className="feature-hero glass-card live-module">
        <div className="feature-icon"><Icon size={34} /></div>
        <span className="eyebrow">LIVE INVENTORY {capturedAt ? `· ${new Date(capturedAt).toLocaleString()}` : ""}</span>
        <h2>{itemCount} 项真实检测结果</h2>
        <p>检测结果保存在本地数据库，新检测会替换该模块的最新快照。任何禁用、卸载或删除操作都需要再次确认。</p>
        {page === "monitor" && samples.length > 0 && (
          <div className="performance-chart">
            <ResponsiveContainer width="100%" height={210}>
              <AreaChart data={samples}>
                <defs><linearGradient id="cpuFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6d8cff" stopOpacity={0.5} /><stop offset="100%" stopColor="#6d8cff" stopOpacity={0} /></linearGradient></defs>
                <Tooltip formatter={(value) => `${Number(value).toFixed(1)}%`} />
                <Area dataKey="cpuPercent" stroke="#6d8cff" fill="url(#cpuFill)" name="CPU" />
                <Area dataKey="memoryPercent" stroke="#32d296" fill="transparent" name="内存" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
        <div className="inventory-list">
          {rows.slice(0, 80).map((row, index) => {
            const item = row as Record<string, unknown>;
            return <div className="inventory-row" key={`${String(item.name || item.path || index)}-${index}`}><div><strong>{String(item.name || "未命名项目")}</strong><span>{String(item.publisher || item.platform || item.source || item.path || item.command || "")}</span></div><b>{item.size ? formatBytes(Number(item.size)) : String(item.health || item.impact || item.version || "")}</b></div>;
          })}
          {hardware?.disks?.map((disk, index) => <div className="inventory-row" key={`disk-${index}`}><div><strong>{String(disk.name || "磁盘")}</strong><span>{String(disk.mediaType || "")} · {String(disk.busType || "")}</span></div><b>{String(disk.health || disk.operationalStatus || "未知")}</b></div>)}
          {hardware?.gpu?.map((gpu, index) => <div className="inventory-row" key={`gpu-${index}`}><div><strong>{String(gpu.name || "GPU")}</strong><span>利用率 {String(gpu.utilization || 0)}%</span></div><b>{String(gpu.temperature || "--")}℃</b></div>)}
          {!itemCount && !loading && <EmptyState text={page === "games" ? "未发现 Steam 或 Epic 已安装游戏" : "未发现可显示的数据，请查看上方检测错误或重试"} />}
        </div>
        <button className="button secondary" onClick={() => onNavigate("assistant")}><Bot size={17} />让 AI 分析这些结果</button>
      </section>
    </>
  );
}

function SettingsPage() {
  const defaults: Record<AiProvider, { label: string; model: string; baseUrl: string }> = {
    local: { label: "本地规则引擎", model: "local", baseUrl: "" },
    openai: { label: "OpenAI", model: "gpt-4.1-mini", baseUrl: "https://api.openai.com/v1" },
    deepseek: { label: "DeepSeek", model: "deepseek-chat", baseUrl: "https://api.deepseek.com" },
    anthropic: { label: "Claude", model: "claude-sonnet-4-5", baseUrl: "https://api.anthropic.com" },
    gemini: { label: "Gemini", model: "gemini-2.5-flash", baseUrl: "https://generativelanguage.googleapis.com" },
    qwen: { label: "通义千问", model: "qwen-plus", baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
    doubao: { label: "豆包", model: "", baseUrl: "https://ark.cn-beijing.volces.com/api/v3" },
    kimi: { label: "Kimi", model: "kimi-k2.5", baseUrl: "https://api.moonshot.cn/v1" },
    minimax: { label: "MiniMax", model: "MiniMax-M2.7", baseUrl: "https://api.minimax.io/v1" },
    mimo: { label: "小米 MiMo", model: "mimo-v2.5-pro", baseUrl: "https://api.xiaomimimo.com/v1" },
    custom: { label: "自定义兼容接口", model: "", baseUrl: "" },
  };
  const [profiles, setProfiles] = useState<AiSettings[]>([]);
  const [profileId, setProfileId] = useState("");
  const [name, setName] = useState(defaults.local.label);
  const [provider, setProvider] = useState<AiProvider>("local");
  const [model, setModel] = useState(defaults.local.model);
  const [baseUrl, setBaseUrl] = useState(defaults.local.baseUrl);
  const [timeoutMs, setTimeoutMs] = useState(60000);
  const [apiKey, setApiKey] = useState("");
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [secureStorageAvailable, setSecureStorageAvailable] = useState(true);
  const [clearApiKey, setClearApiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testingMedia, setTestingMedia] = useState<"" | "image" | "audio" | "video">("");
  const [media, setMedia] = useState({
    image: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000 },
    audio: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000 },
    video: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 300000 },
  });
  const [status, setStatus] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [scheduler, setScheduler] = useState<SchedulerSettings>({
    enabled: true, startupQuickScan: true, dailyIncremental: true, weeklyFull: true, idleSeconds: 600,
  });
  const [databaseLocation, setDatabaseLocation] = useState<DatabaseLocation | null>(null);
  const [movingDatabase, setMovingDatabase] = useState(false);
  const [databaseStatus, setDatabaseStatus] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const applyProfile = (profile: AiSettings) => {
    setProfileId(profile.id || "");
    setName(profile.name || defaults[profile.provider].label);
    setProvider(profile.provider);
    setModel(profile.model || defaults[profile.provider].model);
    setBaseUrl(profile.baseUrl || defaults[profile.provider].baseUrl);
    setTimeoutMs(profile.timeoutMs || 60000);
    setApiKeyConfigured(profile.apiKeyConfigured);
    setSecureStorageAvailable(profile.secureStorageAvailable);
    setApiKey("");
    setClearApiKey(false);
    const savedMedia = profile.capabilities?.media || {};
    setMedia({
      image: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000, ...savedMedia.image },
      audio: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000, ...savedMedia.audio },
      video: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 300000, ...savedMedia.video },
    });
    setStatus(null);
  };

  useEffect(() => {
    const load = async () => {
      try {
        if (window.pcApi) {
          const savedProfiles = await window.pcApi.listProviderProfiles();
          setProfiles(savedProfiles);
          const active = savedProfiles.find((item) => item.isActive) || savedProfiles[0];
          if (active) applyProfile(active);
          setScheduler(await window.pcApi.getSchedulerSettings());
          setDatabaseLocation(await window.pcApi.getDatabaseLocation());
        } else {
          const stored = localStorage.getItem("ai-pc-analyzer-settings");
          if (stored) {
            const settings = JSON.parse(stored) as Partial<AiSettings>;
            const nextProvider = settings.provider && defaults[settings.provider] ? settings.provider : "local";
            setProvider(nextProvider);
            setModel(settings.model || defaults[nextProvider].model);
            setBaseUrl(settings.baseUrl || defaults[nextProvider].baseUrl);
            setApiKeyConfigured(Boolean(settings.apiKeyConfigured));
          }
        }
      } catch (error) {
        setStatus({ kind: "error", text: error instanceof Error ? error.message : "读取 AI 配置失败" });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const changeProvider = (next: AiProvider) => {
    setApiKeyConfigured(false);
    setProvider(next);
    setName(defaults[next].label);
    setModel(defaults[next].model);
    setBaseUrl(defaults[next].baseUrl);
    setApiKey("");
    setClearApiKey(next === "local");
    setStatus(null);
  };

  const addProfile = () => {
    setProfileId(`provider_${Date.now()}`);
    setName("新 AI 服务");
    setProvider("qwen");
    setModel(defaults.qwen.model);
    setBaseUrl(defaults.qwen.baseUrl);
    setTimeoutMs(60000);
    setApiKey("");
    setApiKeyConfigured(false);
    setClearApiKey(false);
    setMedia({
      image: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000 },
      audio: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 120000 },
      video: { enabled: false, model: "", baseUrl: "", protocol: "openai-compatible", timeoutMs: 300000 },
    });
    setStatus(null);
  };

  const save = async () => {
    setSaving(true);
    setStatus(null);
    try {
      if (window.pcApi) {
        const saved = await window.pcApi.saveProviderProfile({
          id: profileId || `provider_${Date.now()}`, name, provider, model, baseUrl,
          apiKey, clearApiKey, timeoutMs, isActive: true, capabilities: { media },
        });
        setApiKeyConfigured(saved.apiKeyConfigured);
        setSecureStorageAvailable(saved.secureStorageAvailable);
        setProfileId(saved.id || profileId);
        setProfiles(await window.pcApi.listProviderProfiles());
      } else {
        localStorage.setItem("ai-pc-analyzer-settings", JSON.stringify({
          provider, model, baseUrl,
          apiKeyConfigured: provider !== "local" && Boolean(apiKey || apiKeyConfigured) && !clearApiKey,
        }));
        setApiKeyConfigured(provider !== "local" && Boolean(apiKey || apiKeyConfigured) && !clearApiKey);
      }
      setApiKey("");
      setClearApiKey(false);
      setStatus({ kind: "success", text: "AI 服务配置已安全保存" });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "保存失败" });
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    if (!window.pcApi) {
      setStatus({ kind: "error", text: "连接测试仅支持桌面应用" });
      return;
    }
    setTesting(true);
    setStatus(null);
    try {
      const result: AiCallResult = await window.pcApi.testProviderProfile({
        id: profileId || "draft", name, provider, model, baseUrl, apiKey,
        clearApiKey, timeoutMs, isActive: true,
      });
      setStatus({
        kind: "success",
        text: `连接成功：${result.provider} · ${result.model} · 流式响应正常 · ${(result.latencyMs / 1000).toFixed(1)} 秒`,
      });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "连接测试失败" });
    } finally {
      setTesting(false);
    }
  };

  const testMediaConnection = async (mediaType: "image" | "audio" | "video") => {
    if (!window.pcApi) return;
    setTestingMedia(mediaType);
    setStatus(null);
    try {
      const result = await window.pcApi.testMediaProvider({
        id: profileId || "draft",
        name,
        provider,
        model,
        baseUrl,
        apiKey,
        clearApiKey,
        timeoutMs,
        isActive: true,
        capabilities: { media },
      }, mediaType);
      setStatus({ kind: "success", text: `${mediaType} 媒体连接成功 · ${result.model} · ${formatBytes(result.bytes)}` });
    } catch (error) {
      setStatus({ kind: "error", text: error instanceof Error ? error.message : "媒体连接测试失败" });
    } finally {
      setTestingMedia("");
    }
  };

  const chooseDatabaseLocation = async () => {
    if (!window.pcApi || movingDatabase) return;
    const directory = await window.pcApi.selectDatabaseDirectory();
    if (!directory || directory === databaseLocation?.directory) return;
    const confirmed = window.confirm(`将数据库迁移到：\n${directory}\n\n迁移时后台扫描和性能写入会短暂停止。是否继续？`);
    if (!confirmed) return;
    setMovingDatabase(true);
    setDatabaseStatus(null);
    try {
      const location = await window.pcApi.migrateDatabase(directory);
      setDatabaseLocation(location);
      setDatabaseStatus({ kind: "success", text: `数据库已迁移到 ${location.directory}` });
    } catch (error) {
      setDatabaseStatus({ kind: "error", text: error instanceof Error ? error.message : "数据库迁移失败" });
    } finally {
      setMovingDatabase(false);
    }
  };

  const resetDatabaseLocation = async () => {
    if (!window.pcApi || movingDatabase || databaseLocation?.usingPreferredLocation) return;
    const confirmed = window.confirm(`将数据库迁移到默认目录：\n${databaseLocation?.preferredDirectory}\n\n是否继续？`);
    if (!confirmed) return;
    setMovingDatabase(true);
    setDatabaseStatus(null);
    try {
      const location = await window.pcApi.resetDatabaseLocation();
      setDatabaseLocation(location);
      setDatabaseStatus({ kind: "success", text: "数据库已恢复到默认存储位置" });
    } catch (error) {
      setDatabaseStatus({ kind: "error", text: error instanceof Error ? error.message : "恢复默认位置失败" });
    } finally {
      setMovingDatabase(false);
    }
  };

  return (
    <>
      <PageHeader eyebrow="PREFERENCES" title="设置" description="管理扫描范围、AI 服务和安全策略。" />
      <section className="settings-grid">
        <article className="glass-card settings-card provider-manager">
          <div className="settings-title">
            <div><h3>AI 服务配置</h3><p>可保存多个服务商。保存当前配置后，它会成为 AI 对话与清理方案使用的默认服务。</p></div>
            <span className={secureStorageAvailable ? "secure-badge" : "secure-badge unavailable"}>
              {secureStorageAvailable ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
              {secureStorageAvailable ? "安全存储可用" : "安全存储不可用"}
            </span>
          </div>
          <div className="provider-profiles">
            {profiles.map((profile) => <button className={profile.id === profileId ? "active" : ""} key={profile.id} onClick={() => applyProfile(profile)}><span>{profile.name || defaults[profile.provider].label}</span><small>{profile.isActive ? "当前使用" : profile.model}</small></button>)}
            <button className="add-provider" onClick={addProfile}><span>+ 添加服务商</span><small>千问、豆包、Kimi、MiniMax、MiMo 等</small></button>
          </div>
          <label>配置名称
            <input value={name} disabled={loading || saving} onChange={(event) => setName(event.target.value)} placeholder="例如：工作用千问" />
          </label>
          <label>模型提供商
            <select value={provider} disabled={loading || saving} onChange={(event) => changeProvider(event.target.value as AiProvider)}>
              <option value="local">本地规则引擎</option>
              <option value="openai">OpenAI</option>
              <option value="deepseek">DeepSeek</option>
              <option value="anthropic">Claude</option>
              <option value="gemini">Gemini</option>
              <option value="qwen">通义千问</option>
              <option value="doubao">豆包</option>
              <option value="kimi">Kimi</option>
              <option value="minimax">MiniMax</option>
              <option value="mimo">小米 MiMo</option>
              <option value="custom">自定义 OpenAI 兼容接口</option>
            </select>
          </label>
          <label>模型名称
            <input value={model} disabled={loading || saving || provider === "local"} onChange={(event) => setModel(event.target.value)} placeholder="例如 gpt-4.1-mini" />
          </label>
          <label>API 地址
            <input value={baseUrl} disabled={loading || saving || provider === "local"} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://api.example.com/v1" />
          </label>
          <label>API Key
            <div className="key-field">
              <input
                type="password"
                value={apiKey}
                disabled={loading || saving || provider === "local" || clearApiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder={apiKeyConfigured && !clearApiKey ? "已安全保存，留空则保持不变" : "输入 API Key"}
              />
              {apiKeyConfigured && provider !== "local" && (
                <button type="button" className={clearApiKey ? "key-action restore" : "key-action"} onClick={() => setClearApiKey(!clearApiKey)}>
                  {clearApiKey ? "撤销清除" : "清除 Key"}
                </button>
              )}
            </div>
          </label>
          <label>请求超时（秒）
            <input type="number" min={5} max={300} value={Math.round(timeoutMs / 1000)} disabled={loading || saving || provider === "local"} onChange={(event) => setTimeoutMs(Number(event.target.value) * 1000)} />
          </label>
          <div className="media-settings">
            <div className="settings-title">
              <div><h3>媒体生成能力</h3><p>图片、音频、视频使用独立模型和端点。生成结果先暂存，确认完整方案后才写入目标路径。</p></div>
            </div>
            {(["image", "audio", "video"] as const).map((mediaType) => (
              <div className="media-setting-row" key={mediaType}>
                <label className="media-enable">
                  <input
                    type="checkbox"
                    checked={media[mediaType].enabled}
                    disabled={provider === "local" || loading || saving}
                    onChange={(event) => setMedia((current) => ({
                      ...current,
                      [mediaType]: { ...current[mediaType], enabled: event.target.checked },
                    }))}
                  />
                  {mediaType === "image" ? "图片" : mediaType === "audio" ? "音频" : "视频"}
                </label>
                <input
                  value={media[mediaType].model}
                  disabled={!media[mediaType].enabled || provider === "local"}
                  onChange={(event) => setMedia((current) => ({
                    ...current,
                    [mediaType]: { ...current[mediaType], model: event.target.value },
                  }))}
                  placeholder="模型名称"
                />
                <input
                  value={media[mediaType].baseUrl}
                  disabled={!media[mediaType].enabled || provider === "local"}
                  onChange={(event) => setMedia((current) => ({
                    ...current,
                    [mediaType]: { ...current[mediaType], baseUrl: event.target.value },
                  }))}
                  placeholder="HTTPS 生成端点"
                />
                <select
                  value={media[mediaType].protocol}
                  disabled={!media[mediaType].enabled || provider === "local"}
                  onChange={(event) => setMedia((current) => ({
                    ...current,
                    [mediaType]: { ...current[mediaType], protocol: event.target.value },
                  }))}
                >
                  <option value="openai-compatible">OpenAI 兼容</option>
                  <option value="native">服务商原生</option>
                </select>
                <button
                  className="button secondary"
                  disabled={!media[mediaType].enabled || Boolean(testingMedia) || saving}
                  onClick={() => void testMediaConnection(mediaType)}
                >
                  {testingMedia === mediaType ? <LoaderCircle className="spin" size={14} /> : <Zap size={14} />}
                  测试
                </button>
              </div>
            ))}
          </div>
          {clearApiKey && <div className="settings-warning"><TriangleAlert size={15} />保存后将删除当前已配置的 API Key。</div>}
          {status && <div className={`settings-status ${status.kind}`}>{status.kind === "success" ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}{status.text}</div>}
          <div className="settings-save">
            <span>{apiKeyConfigured && !clearApiKey ? "API Key 已配置" : provider === "local" ? "无需 API Key" : "API Key 未配置"}</span>
            <div className="settings-buttons">
              <button className="button secondary" disabled={loading || saving || testing || (provider !== "local" && !apiKey && !apiKeyConfigured)} onClick={testConnection}>
                {testing ? <LoaderCircle className="spin" size={16} /> : <Zap size={16} />}
                {testing ? "测试中..." : "测试连接"}
              </button>
              <button className="button primary" disabled={loading || saving || testing || (provider !== "local" && !apiKey && !apiKeyConfigured && !clearApiKey)} onClick={save}>
              {saving ? <LoaderCircle className="spin" size={16} /> : <ShieldCheck size={16} />}
              {saving ? "保存中..." : "保存配置"}
              </button>
            </div>
          </div>
        </article>
        <article className="glass-card settings-card">
          <h3>后台扫描</h3>
          <Toggle label="启用后台扫描" description="允许托盘任务按计划更新最新状态" checked={scheduler.enabled} onChange={(enabled) => setScheduler((current) => ({ ...current, enabled }))} />
          <Toggle label="启动后快速扫描" description="应用启动 90 秒后更新用户目录摘要" checked={scheduler.startupQuickScan} onChange={(startupQuickScan) => setScheduler((current) => ({ ...current, startupQuickScan }))} />
          <Toggle label="每日空闲增量扫描" description="系统空闲 10 分钟后更新变化数据" checked={scheduler.dailyIncremental} onChange={(dailyIncremental) => setScheduler((current) => ({ ...current, dailyIncremental }))} />
          <Toggle label="每周完整扫描" description="周日 03:00 或下一个空闲窗口执行" checked={scheduler.weeklyFull} onChange={(weeklyFull) => setScheduler((current) => ({ ...current, weeklyFull }))} />
          <button className="button primary settings-full-button" onClick={async () => {
            if (!window.pcApi) return;
            setScheduler(await window.pcApi.saveSchedulerSettings(scheduler));
            setStatus({ kind: "success", text: "后台扫描计划已保存" });
          }}><ShieldCheck size={16} />保存扫描计划</button>
        </article>
        <article className="glass-card settings-card database-settings">
          <div className="settings-title">
            <div><h3>数据库存储</h3><p>扫描快照、AI 配置和性能趋势均保存在本地 SQLite 数据库中。</p></div>
            <span className={databaseLocation?.usingPreferredLocation ? "secure-badge" : "secure-badge neutral"}><Database size={14} />{databaseLocation?.usingPreferredLocation ? "默认位置" : "自定义位置"}</span>
          </div>
          <div className="database-location-card">
            <div className="database-drive"><Database size={24} /></div>
            <div><span>当前数据库</span><strong title={databaseLocation?.path}>{databaseLocation?.path || "正在读取..."}</strong><small>{databaseLocation ? `${formatBytes(databaseLocation.size)} · SQLite WAL 模式` : "读取数据库状态"}</small></div>
          </div>
          <div className="database-default"><HardDrive size={15} /><span>Windows 默认优先存储到 <strong>{databaseLocation?.preferredDirectory || "D:\\WenCore\\Data"}</strong>；D 盘不可用时自动回退到系统用户数据目录。</span></div>
          {databaseStatus && <div className={`settings-status ${databaseStatus.kind}`}>{databaseStatus.kind === "success" ? <CheckCircle2 size={15} /> : <TriangleAlert size={15} />}{databaseStatus.text}</div>}
          <div className="database-actions">
            <button className="button secondary" disabled={!databaseLocation || movingDatabase} onClick={() => void window.pcApi?.openDatabaseDirectory()}><FolderOpen size={16} />打开目录</button>
            <button className="button secondary" disabled={!databaseLocation || movingDatabase || databaseLocation.usingPreferredLocation} onClick={() => void resetDatabaseLocation()}><HardDrive size={16} />恢复默认</button>
            <button className="button primary" disabled={!databaseLocation || movingDatabase} onClick={() => void chooseDatabaseLocation()}>{movingDatabase ? <LoaderCircle className="spin" size={16} /> : <Database size={16} />}{movingDatabase ? "迁移中..." : "更改存储位置"}</button>
          </div>
        </article>
        <article className="glass-card settings-card"><h3>清理安全</h3><Toggle label="始终移入回收站" description="不执行不可恢复的永久删除" checked /><Toggle label="删除前显示风险解释" description="展示路径规则与影响预测" checked /><Toggle label="保护系统与应用目录" description="阻止对关键目录的删除请求" checked /></article>
      </section>
    </>
  );
}

function Toggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange?: (enabled: boolean) => void }) {
  const [enabled, setEnabled] = useState(checked);
  useEffect(() => setEnabled(checked), [checked]);
  return <button className="toggle-row" onClick={() => { setEnabled(!enabled); onChange?.(!enabled); }}><div><strong>{label}</strong><span>{description}</span></div><i className={enabled ? "toggle on" : "toggle"}><b /></i></button>;
}

function EmptyState({ text }: { text: string }) {
  return <div className="empty-state"><Database size={26} /><span>{text}</span></div>;
}

export default App;
