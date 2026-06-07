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
  capabilities?: AiCapabilities;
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
  capabilities?: AiCapabilities;
};

export type MediaCapability = {
  enabled?: boolean;
  model?: string;
  baseUrl?: string;
  protocol?: string;
  timeoutMs?: number;
};

export type AiCapabilities = {
  media?: {
    image?: MediaCapability;
    audio?: MediaCapability;
    video?: MediaCapability;
  };
  [key: string]: unknown;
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
  type: "start" | "phase" | "text_delta" | "tool_call" | "tool_result" | "usage" | "done" | "error" | "action_plan" | "action_error" | "action";
  logId?: string;
  createdAt?: string;
  phase?: "planning" | "tool_execution" | "action_planning" | "answering" | "completed" | string;
  message?: string;
  delta?: string;
  tool?: string;
  arguments?: Record<string, unknown>;
  result?: unknown;
  provider?: AiProvider;
  model?: string;
  latencyMs?: number;
  error?: string;
  plan?: ActionPlan;
};

export type ActionStatus =
  | "pending"
  | "confirmed"
  | "staging"
  | "executing"
  | "completed"
  | "partial"
  | "failed"
  | "rolled_back"
  | "expired"
  | "cancelled";

export type ActionOperation = {
  id: string;
  type: "create_directory" | "write_text" | "write_base64" | "create_docx" | "create_pdf" | "create_zip" | "generate_media" | "trash";
  target: string;
  description?: string;
  risk: "medium" | "high";
  size: number;
  sha256?: string;
  mimeType?: string;
  mediaModel?: string;
  pe?: { machine: number; architecture: string };
  diff?: { kind: string; preview: string; truncated: boolean };
  previewUrl?: string;
  before: { exists: boolean; kind?: string; size?: number; modifiedMs?: number; sha256?: string };
  status: string;
};

export type ActionPlan = {
  id: string;
  confirmationToken?: string;
  conversationId?: string | null;
  requestId?: string | null;
  status: ActionStatus;
  summary: string;
  operations: ActionOperation[];
  totalBytes: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  confirmedAt?: string;
  result?: {
    error?: string;
    completed?: Array<Record<string, unknown>>;
    rolledBackAt?: string;
  };
};

export type ActionProgressEvent = {
  type: string;
  id?: string;
  planId?: string;
  target?: string;
  status?: string;
  createdAt: string;
  operations?: ActionOperation[];
  plan?: ActionPlan;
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
  readExplicitFile: (input: { path: string; question: string }) => Promise<Record<string, unknown>>;
  createActionPlan: (input: {
    conversationId?: string;
    requestId?: string;
    summary: string;
    operations: Array<Record<string, unknown>>;
  }) => Promise<ActionPlan>;
  getActionPlan: (id: string) => Promise<ActionPlan | null>;
  listActionPlans: (conversationId: string, limit?: number) => Promise<ActionPlan[]>;
  confirmActionPlan: (id: string, confirmationToken: string) => Promise<ActionPlan>;
  cancelActionPlan: (id: string) => Promise<ActionPlan>;
  rollbackActionPlan: (id: string) => Promise<ActionPlan>;
  onActionProgress: (listener: (event: ActionProgressEvent) => void) => () => void;
  getCleanupCandidates: () => Promise<CleanupCandidate[]>;
  getProviderDefinitions: () => Promise<Record<AiProvider, { label: string; model: string; baseUrl: string; protocol: string }>>;
  listProviderProfiles: () => Promise<AiSettings[]>;
  saveProviderProfile: (profile: AiSettingsInput) => Promise<AiSettings>;
  testProviderProfile: (profile: AiSettingsInput) => Promise<AiCallResult>;
  testMediaProvider: (profile: AiSettingsInput, mediaType: "image" | "audio" | "video") => Promise<{ ok: boolean; mediaType: string; model: string; bytes: number; mimeType: string }>;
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
