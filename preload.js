const { contextBridge, ipcRenderer } = require('electron');
const FileStorage = require('./file-storage');

contextBridge.exposeInMainWorld('electronAPI', {
  onNewChat: (callback) => ipcRenderer.on('new-chat', callback),
  onExportChat: (callback) => ipcRenderer.on('export-chat', callback),
  onWindowFocused: (callback) => ipcRenderer.on('window-focused', callback),
  onWindowBlurred: (callback) => ipcRenderer.on('window-blurred', callback),
  onWindowRestored: (callback) => ipcRenderer.on('window-restored', callback),
  removeAllListeners: (channel) => ipcRenderer.removeAllListeners(channel)
});

// Expose file storage API
contextBridge.exposeInMainWorld('FileStorage', {
  getAllChats: () => FileStorage.getAllChats(),
  getChat: (chatId) => FileStorage.getChat(chatId),
  saveChat: (chatData) => FileStorage.saveChat(chatData),
  deleteChat: (chatId) => FileStorage.deleteChat(chatId),
  exportChatAsMarkdown: (chat) => FileStorage.exportChatAsMarkdown(chat)
});