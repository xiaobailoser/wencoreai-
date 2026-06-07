export type DiskInfo = {
  name: string;
  total: number;
  free: number;
  used: number;
  format: string;
};

export type SystemOverview = {
  hostname: string;
  platform: string;
  arch: string;
  cpu: string;
  cores: number;
  memoryTotal: number;
  memoryFree: number;
  gpu: string;
  disks: DiskInfo[];
  capturedAt?: string;
  score: { total: number; grade: string; dimensions: Record<string, number> };
  summary: string;
};

export type ScanFile = {
  name: string;
  path: string;
  size: number;
  allocatedSize?: number;
  modified: string;
  category: string;
  level: "safe" | "review" | "keep";
  risk: number;
  reason: string;
  kind?: "file" | "directory";
};

export type ScanResult = {
  scanId?: string;
  rootPath: string;
  totalSize: number;
  fileCount: number;
  inaccessibleCount?: number;
  truncated: boolean;
  scannedAt: string;
  categories: { name: string; value: number }[];
  topFiles: ScanFile[];
  directories: { name: string; path: string; size: number }[];
};

export type ScanProgress = {
  requestId: string;
  phase: "start" | "scanning" | "done" | "cancelled" | "error";
  rootPath?: string;
  currentPath?: string;
  currentVolume?: string;
  volumeIndex?: number;
  volumeCount?: number;
  fileCount?: number;
  totalSize?: number;
  inaccessibleCount?: number;
  result?: ScanResult;
  error?: string;
};

export type CleanupCandidate = {
  path: string;
  label: string;
  level: "safe" | "review";
  size: number;
  count: number;
  risk: number;
  reason: string;
};

export type AiProvider =
  | "local" | "openai" | "deepseek" | "anthropic" | "gemini"
  | "qwen" | "doubao" | "kimi" | "minimax" | "mimo" | "custom";

export type AiSettings = {
  id?: string;
  name?: string;
  provider: AiProvider;
  model: string;
  baseUrl: string;
  timeoutMs?: number;
  isActive?: boolean;
  apiKeyConfigured: boolean;
  secureStorageAvailable: boolean;
  capabilities?: Record<string, unknown>;
};

export type AiSettingsInput = {
  id?: string;
  name?: string;
  provider: AiProvider;
  model: string;
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  isActive?: boolean;
  clearApiKey?: boolean;
};

export type AiCallResult = {
  text: string;
  provider: AiProvider;
  model: string;
  latencyMs: number;
  streaming?: boolean;
};

export type AiChatMessage = { role: "user" | "assistant"; content: string };

export type AiStreamEvent = {
  requestId: string;
  type: "start" | "phase" | "text_delta" | "tool_call" | "tool_result" | "usage" | "done" | "error";
  logId?: string;
  createdAt?: string;
  phase?: "planning" | "tool_execution" | "answering" | "completed";
  message?: string;
  delta?: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  provider?: AiProvider;
  model?: string;
  latencyMs?: number;
  error?: string;
};

export type AiStoredMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  meta: Record<string, unknown>;
  createdAt: string;
};

export type AiConversation = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount?: number;
  preview?: string;
  messages?: AiStoredMessage[];
};

export type AiExecutionLog = {
  id: string;
  requestId: string;
  type: AiStreamEvent["type"];
  phase?: AiStreamEvent["phase"];
  payload: Record<string, unknown>;
  createdAt: string;
};

export type CleanupPlanResult = AiCallResult & {
  plan: {
    summary: string;
    estimatedBytes: number;
    actions: { title: string; path: string; size: number; risk: "safe" | "review"; reason: string }[];
  };
};

export type InventoryKind = "software" | "startup" | "games" | "hardware" | "duplicates";
export type InventoryResult = { kind?: InventoryKind; capturedAt: string; data: unknown };
export type PerformanceSample = {
  capturedAt: string;
  cpuPercent: number;
  memoryPercent: number;
  memoryUsed: number;
  memoryTotal: number;
};

export type SchedulerSettings = {
  enabled: boolean;
  startupQuickScan: boolean;
  dailyIncremental: boolean;
  weeklyFull: boolean;
  idleSeconds: number;
};

export type DatabaseLocation = {
  path: string;
  directory: string;
  size: number;
  preferredDirectory: string;
  usingPreferredLocation: boolean;
  locationConfigPath: string;
};

export type PcApi = {
  getSystemOverview: () => Promise<SystemOverview>;
  getDashboardState: () => Promise<{ system: SystemOverview; scan: ScanResult | null; freshness: unknown; scheduler: SchedulerSettings }>;
  getLiveState: () => Promise<{ system: SystemOverview; performance: PerformanceSample }>;
  quickScan: () => Promise<ScanResult>;
  scanVolume: (volume: string) => Promise<ScanResult>;
  scanAllVolumes: () => Promise<ScanResult>;
  selectAndScan: () => Promise<ScanResult | null>;
  getLatestScan: () => Promise<ScanResult | null>;
  pauseScan: () => Promise<boolean>;
  resumeScan: () => Promise<boolean>;
  cancelScan: () => Promise<boolean>;
  getDirectoryChildren: (input: { path: string; limit?: number }) => Promise<ScanFile[]>;
  searchLargeFiles: (input?: { minSize?: number; category?: string; limit?: number }) => Promise<ScanFile[]>;
  searchFiles: (input: { query: string; limit?: number }) => Promise<ScanFile[]>;
  onScanProgress: (listener: (event: ScanProgress) => void) => () => void;
  openLocation: (path: string) => Promise<boolean>;
  trashItem: (path: string) => Promise<boolean>;
  prepareAction: (input: { action: "trash"; target: string }) => Promise<{ token: string; target: string; expiresAt: number }>;
  confirmAction: (token: string) => Promise<boolean>;
  getCleanupCandidates: () => Promise<CleanupCandidate[]>;
  getProviderDefinitions: () => Promise<Record<AiProvider, { label: string; model: string; baseUrl: string; protocol: string }>>;
  listProviderProfiles: () => Promise<AiSettings[]>;
  saveProviderProfile: (profile: AiSettingsInput) => Promise<AiSettings>;
  testProviderProfile: (profile: AiSettingsInput) => Promise<AiCallResult>;
  setActiveProvider: (id: string) => Promise<AiSettings>;
  deleteProviderProfile: (id: string) => Promise<boolean>;
  getAiSettings: () => Promise<AiSettings>;
  saveAiSettings: (settings: AiSettingsInput) => Promise<AiSettings>;
  testAiSettings: (settings: AiSettingsInput) => Promise<AiCallResult>;
  sendAiMessage: (request: { messages: AiChatMessage[]; context?: string }) => Promise<AiCallResult>;
  startAiStream: (request: { requestId: string; conversationId: string; messages: AiChatMessage[] }) => Promise<AiCallResult | { requestId: string }>;
  cancelAiStream: (requestId: string) => Promise<boolean>;
  onAiStreamEvent: (listener: (event: AiStreamEvent) => void) => () => void;
  listConversations: () => Promise<AiConversation[]>;
  createConversation: (input?: { title?: string }) => Promise<AiConversation>;
  getConversation: (id: string) => Promise<AiConversation | null>;
  deleteConversation: (id: string) => Promise<boolean>;
  getConversationLogs: (id: string, limit?: number) => Promise<AiExecutionLog[]>;
  generateCleanupPlan: (request: { candidates: CleanupCandidate[]; context?: string }) => Promise<CleanupPlanResult>;
  getInventory: (kind: InventoryKind) => Promise<InventoryResult | null>;
  refreshInventory: (kind: InventoryKind) => Promise<InventoryResult>;
  getPerformanceCurrent: () => Promise<PerformanceSample>;
  getPerformanceHistory: (limit?: number) => Promise<PerformanceSample[]>;
  onPerformanceSample: (listener: (sample: PerformanceSample) => void) => () => void;
  getSchedulerSettings: () => Promise<SchedulerSettings>;
  saveSchedulerSettings: (settings: SchedulerSettings) => Promise<SchedulerSettings>;
  getDatabaseLocation: () => Promise<DatabaseLocation>;
  selectDatabaseDirectory: () => Promise<string | null>;
  migrateDatabase: (directory: string) => Promise<DatabaseLocation>;
  resetDatabaseLocation: () => Promise<DatabaseLocation>;
  openDatabaseDirectory: () => Promise<boolean>;
};

declare global {
  interface Window {
    pcApi?: PcApi;
  }
}
