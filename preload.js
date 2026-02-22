const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  onNewChat: (callback) => ipcRenderer.on('new-chat', callback),
  onExportChat: (callback) => ipcRenderer.on('export-chat', callback),
  onWindowFocused: (callback) => ipcRenderer.on('window-focused', callback),
  onWindowBlurred: (callback) => ipcRenderer.on('window-blurred', callback),
  onWindowRestored: (callback) => ipcRenderer.on('window-restored', callback),
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel),
  // 窗口控制
  minimizeWindow: () => ipcRenderer.invoke('minimize-window'),
  maximizeWindow: () => ipcRenderer.invoke('maximize-window'),
  closeWindow: () => ipcRenderer.invoke('close-window'),
  
  // 数据库相关API
  testDBConnection: (connectionData) => ipcRenderer.invoke('db-test-connection', connectionData),
  connectDB: (connectionData) => ipcRenderer.invoke('db-connect', connectionData),
  getDBSchema: () => ipcRenderer.invoke('db-get-schema'),
  disconnectDB: () => ipcRenderer.invoke('db-disconnect'),
  executeQuery: (query) => ipcRenderer.invoke('db-execute-query', query),
  getDBSchemaOnly: () => ipcRenderer.invoke('db-get-schema-only'),
  getDBSampleData: (limit) => ipcRenderer.invoke('db-get-sample-data', limit),
  getDBDefaults: () => ipcRenderer.invoke('db-get-default-config'),
  
  // Gemini API
  geminiChat: (messages, options) => ipcRenderer.invoke('gemini-chat', messages, options),
  geminiChatStream: (messages, options) => ipcRenderer.invoke('gemini-chat-stream', messages, options),
  checkGemini: () => ipcRenderer.invoke('gemini-check'),
  updateGeminiKey: (apiKey) => ipcRenderer.invoke('gemini-update-key', apiKey),

  // Zhipu API
  zhipuChat: (messages, options) => ipcRenderer.invoke('zhipu-chat', messages, options),
  zhipuChatStream: (messages, options) => ipcRenderer.invoke('zhipu-chat-stream', messages, options),
  checkZhipu: () => ipcRenderer.invoke('zhipu-check'),
  updateZhipuKey: (apiKey) => ipcRenderer.invoke('zhipu-update-key', apiKey),
  
  // Storage API
  getAllChats: () => ipcRenderer.invoke('storage-get-all-chats'),
  getChat: (chatId) => ipcRenderer.invoke('storage-get-chat', chatId),
  saveChat: (chatData) => ipcRenderer.invoke('storage-save-chat', chatData),
  deleteChat: (chatId) => ipcRenderer.invoke('storage-delete-chat', chatId),
  clearAllChats: () => ipcRenderer.invoke('storage-clear-all-chats'),
  loadSettings: () => ipcRenderer.invoke('storage-load-settings'),
  saveSettings: (settings) => ipcRenderer.invoke('storage-save-settings', settings),
  loadAgents: () => ipcRenderer.invoke('storage-load-agents'),
  saveAgents: (agents) => ipcRenderer.invoke('storage-save-agents', agents),
  migrateStorage: (type, data) => ipcRenderer.invoke('storage-migrate', type, data)
});