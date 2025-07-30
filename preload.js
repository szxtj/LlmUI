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
  getDBDataDump: (limit) => ipcRenderer.invoke('db-get-data-dump', limit),
  disconnectDB: () => ipcRenderer.invoke('db-disconnect'),
  executeQuery: (query) => ipcRenderer.invoke('db-execute-query', query)
});