const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, listener) {
  const wrapped = (_, payload) => listener(payload);
  ipcRenderer.on(channel, wrapped);
  return () => ipcRenderer.removeListener(channel, wrapped);
}

contextBridge.exposeInMainWorld("pcApi", {
  getSystemOverview: () => ipcRenderer.invoke("system:overview"),
  getDashboardState: () => ipcRenderer.invoke("state:dashboard"),
  getLiveState: () => ipcRenderer.invoke("state:live"),
  quickScan: () => ipcRenderer.invoke("storage:quick-scan"),
  scanVolume: (volume) => ipcRenderer.invoke("storage:scan-volume", volume),
  scanAllVolumes: () => ipcRenderer.invoke("storage:scan-all"),
  selectAndScan: () => ipcRenderer.invoke("storage:select-scan"),
  getLatestScan: () => ipcRenderer.invoke("scan:get-latest"),
  pauseScan: () => ipcRenderer.invoke("scan:pause"),
  resumeScan: () => ipcRenderer.invoke("scan:resume"),
  cancelScan: () => ipcRenderer.invoke("scan:cancel"),
  getDirectoryChildren: (input) => ipcRenderer.invoke("scan:directory-children", input),
  searchLargeFiles: (input) => ipcRenderer.invoke("scan:large-files", input),
  searchFiles: (input) => ipcRenderer.invoke("scan:search", input),
  onScanProgress: (listener) => subscribe("scan:progress", listener),

  openLocation: (filePath) => ipcRenderer.invoke("file:open-path", filePath),
  readExplicitFile: (input) => ipcRenderer.invoke("file:read-explicit", input),
  createActionPlan: (input) => ipcRenderer.invoke("actions:create-plan", input),
  getActionPlan: (id) => ipcRenderer.invoke("actions:get-plan", id),
  listActionPlans: (conversationId, limit) => ipcRenderer.invoke("actions:list-plans", { conversationId, limit }),
  confirmActionPlan: (id, confirmationToken) => ipcRenderer.invoke("actions:confirm-plan", { id, confirmationToken }),
  cancelActionPlan: (id) => ipcRenderer.invoke("actions:cancel-plan", id),
  rollbackActionPlan: (id) => ipcRenderer.invoke("actions:rollback-plan", id),
  onActionProgress: (listener) => subscribe("actions:progress", listener),
  getCleanupCandidates: () => ipcRenderer.invoke("cleanup:candidates"),

  getProviderDefinitions: () => ipcRenderer.invoke("providers:definitions"),
  listProviderProfiles: () => ipcRenderer.invoke("providers:list"),
  saveProviderProfile: (profile) => ipcRenderer.invoke("providers:save", profile),
  testProviderProfile: (profile) => ipcRenderer.invoke("providers:test", profile),
  testMediaProvider: (profile, mediaType) => ipcRenderer.invoke("media:test-provider", { profile, mediaType }),
  setActiveProvider: (id) => ipcRenderer.invoke("providers:set-active", id),
  deleteProviderProfile: (id) => ipcRenderer.invoke("providers:delete", id),

  getAiSettings: () => ipcRenderer.invoke("settings:ai:get"),
  saveAiSettings: (settings) => ipcRenderer.invoke("settings:ai:save", settings),
  testAiSettings: (settings) => ipcRenderer.invoke("ai:test", settings),
  sendAiMessage: (request) => ipcRenderer.invoke("ai:chat", request),
  startAiStream: (request) => ipcRenderer.invoke("ai:stream-start", request),
  cancelAiStream: (requestId) => ipcRenderer.invoke("ai:stream-cancel", requestId),
  onAiStreamEvent: (listener) => subscribe("ai:stream-event", listener),
  listConversations: () => ipcRenderer.invoke("conversations:list"),
  createConversation: (input) => ipcRenderer.invoke("conversations:create", input),
  getConversation: (id) => ipcRenderer.invoke("conversations:get", id),
  deleteConversation: (id) => ipcRenderer.invoke("conversations:delete", id),
  getConversationLogs: (id, limit) => ipcRenderer.invoke("conversations:logs", { id, limit }),
  generateCleanupPlan: (request) => ipcRenderer.invoke("ai:cleanup-plan", request),

  getInventory: (kind) => ipcRenderer.invoke("inventory:get", kind),
  refreshInventory: (kind) => ipcRenderer.invoke("inventory:refresh", kind),
  getPerformanceCurrent: () => ipcRenderer.invoke("performance:current"),
  getPerformanceHistory: (limit) => ipcRenderer.invoke("performance:history", limit),
  onPerformanceSample: (listener) => subscribe("performance:sample", listener),

  getSchedulerSettings: () => ipcRenderer.invoke("scheduler:get"),
  saveSchedulerSettings: (settings) => ipcRenderer.invoke("scheduler:save", settings),
  getDatabaseLocation: () => ipcRenderer.invoke("database:get-location"),
  selectDatabaseDirectory: () => ipcRenderer.invoke("database:select-directory"),
  migrateDatabase: (directory) => ipcRenderer.invoke("database:migrate", directory),
  resetDatabaseLocation: () => ipcRenderer.invoke("database:reset-default"),
  openDatabaseDirectory: () => ipcRenderer.invoke("database:open-directory"),
});
