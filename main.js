const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const DatabaseHandler = require('./database-handler');
const geminiHandler = require('./gemini-handler');
const zhipuHandler = require('./zhipu-handler');
const storageHandler = require('./storage-handler');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);

  lines.forEach((rawLine) => {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) return;

    const sepIndex = line.indexOf('=');
    if (sepIndex <= 0) return;

    const key = line.slice(0, sepIndex).trim();
    if (!key || process.env[key] !== undefined) return;

    let value = line.slice(sepIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    process.env[key] = value;
  });
}

loadEnvFile(path.join(__dirname, '.env'));

if (process.env.ZHIPU_API_KEY) {
  zhipuHandler.updateApiKey(process.env.ZHIPU_API_KEY);
}

let mainWindow;

function getWindowIconPath() {
  const candidates = [
    path.join(__dirname, 'build', 'icon.ico'),
    path.join(__dirname, 'icon.ico'),
    path.join(__dirname, 'icon.png'),
    path.join(__dirname, 'icon.svg'),
  ];
  return candidates.find(p => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

function createWindow() {
  const iconPath = getWindowIconPath();
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    },
    ...(iconPath ? { icon: iconPath } : {}),
    // macOS 使用 hiddenInset 避免系统按钮遮挡
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    frame: false,
    backgroundColor: '#343541',
    // macOS 特定配置
    ...(isMac ? {
      trafficLightPosition: { x: 10, y: 10 },
      vibrancy: 'under-window',
      visualEffectState: 'active'
    } : {})
  });

  mainWindow.loadFile('index.html');

  // 隐藏菜单栏
  Menu.setApplicationMenu(null);

  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // 窗口获得焦点时通知渲染进程
  mainWindow.on('focus', () => {
    mainWindow.webContents.send('window-focused');
  });

  // 窗口失去焦点时通知渲染进程
  mainWindow.on('blur', () => {
    mainWindow.webContents.send('window-blurred');
  });

  // 窗口恢复时确保焦点正确
  mainWindow.on('restore', () => {
    mainWindow.webContents.send('window-restored');
  });
}

// 窗口控制IPC处理
ipcMain.handle('minimize-window', () => {
  if (mainWindow) {
    mainWindow.minimize();
  }
});

ipcMain.handle('maximize-window', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.handle('close-window', () => {
  if (mainWindow) {
    mainWindow.close();
  }
});

// 数据库相关IPC处理
const dbHandler = new DatabaseHandler();

ipcMain.handle('db-test-connection', async (event, connectionData) => {
  return await dbHandler.testConnection(connectionData);
});

ipcMain.handle('db-connect', async (event, connectionData) => {
  return await dbHandler.connect(connectionData);
});

ipcMain.handle('db-get-schema', async () => {
  return await dbHandler.getSchemaInfo();
});

ipcMain.handle('db-disconnect', async () => {
  return await dbHandler.disconnect();
});

ipcMain.handle('db-execute-query', async (event, query) => {
  return await dbHandler.executeQuery(query);
});

ipcMain.handle('db-get-schema-only', async () => {
  return await dbHandler.getSchemaOnly();
});

ipcMain.handle('db-get-sample-data', async (event, limit) => {
  return await dbHandler.getSampleData(limit);
});

ipcMain.handle('db-get-default-config', async () => {
  return {
    host: process.env.WEB_DB_HOST || 'localhost',
    port: Number(process.env.WEB_DB_PORT || 3306),
    user: process.env.WEB_DB_USER || 'root',
    password: process.env.WEB_DB_PASSWORD || 'root'
  };
});

// Gemini API 相关处理
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isRateLimit429(err) {
  if (!err) return false;
  if (err.status === 429) return true;
  if (err.code === 429) return true;
  const msg = String(err.message || '');
  return /\b429\b/.test(msg);
}

async function withRateLimitRetry(fn, { maxAttempts = 3, baseDelayMs = 800 } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isRateLimit429(err) || attempt === maxAttempts) throw err;
      const backoff = baseDelayMs * Math.pow(2, attempt - 1);
      const jitter = Math.floor(Math.random() * 200);
      await sleep(backoff + jitter);
    }
  }
  throw lastError;
}

ipcMain.handle('gemini-chat', async (event, messages, options) => {
  try {
    if (!geminiHandler.isInitialized()) {
      throw new Error('Gemini API not initialized. Please configure API Key in settings.');
    }
    return await withRateLimitRetry(() => geminiHandler.chat(messages, options));
  } catch (error) {
    console.error('Gemini chat error:', error);
    throw error;
  }
});

ipcMain.handle('gemini-chat-stream', async (event, messages, options) => {
  try {
    if (!geminiHandler.isInitialized()) {
      throw new Error('Gemini API not initialized. Please configure API Key in settings.');
    }

    return await withRateLimitRetry(async () => {
      const stream = await geminiHandler.chatStream(messages, options);
      const chunks = [];

      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      return chunks;
    });
  } catch (error) {
    console.error('Gemini chat stream error:', error);
    throw error;
  }
});

ipcMain.handle('gemini-check', async () => {
  return geminiHandler.isInitialized();
});

ipcMain.handle('gemini-update-key', async (event, apiKey) => {
  geminiHandler.updateApiKey(apiKey);
  return geminiHandler.isInitialized();
});

// Zhipu API 相关处理
ipcMain.handle('zhipu-chat', async (event, messages, options) => {
  try {
    if (!zhipuHandler.isInitialized()) {
      throw new Error('Zhipu API not initialized. Please configure API Key in settings.');
    }
    return await withRateLimitRetry(() => zhipuHandler.chat(messages, options));
  } catch (error) {
    console.error('Zhipu chat error:', error);
    throw error;
  }
});

ipcMain.handle('zhipu-chat-stream', async (event, messages, options) => {
  try {
    if (!zhipuHandler.isInitialized()) {
      throw new Error('Zhipu API not initialized. Please configure API Key in settings.');
    }

    return await withRateLimitRetry(async () => {
      const stream = await zhipuHandler.chatStream(messages, options);
      const chunks = [];

      for await (const chunk of stream) {
        chunks.push(chunk);
      }

      return chunks;
    });
  } catch (error) {
    console.error('Zhipu chat stream error:', error);
    throw error;
  }
});

ipcMain.handle('zhipu-check', async () => {
  return zhipuHandler.isInitialized();
});

ipcMain.handle('zhipu-update-key', async (event, apiKey) => {
  zhipuHandler.updateApiKey(apiKey);
  return zhipuHandler.isInitialized();
});

// 存储相关 IPC 处理
ipcMain.handle('storage-get-all-chats', async () => {
  return storageHandler.getAllChats();
});

ipcMain.handle('storage-get-chat', async (event, chatId) => {
  return storageHandler.getChat(chatId);
});

ipcMain.handle('storage-save-chat', async (event, chatData) => {
  return storageHandler.saveChat(chatData);
});

ipcMain.handle('storage-delete-chat', async (event, chatId) => {
  return storageHandler.deleteChat(chatId);
});

ipcMain.handle('storage-clear-all-chats', async () => {
  return storageHandler.clearAllChats();
});

ipcMain.handle('storage-load-settings', async () => {
  return storageHandler.loadSettings();
});

ipcMain.handle('storage-save-settings', async (event, settings) => {
  return storageHandler.saveSettings(settings);
});

ipcMain.handle('storage-load-agents', async () => {
  return storageHandler.loadAgents();
});

ipcMain.handle('storage-save-agents', async (event, agents) => {
  return storageHandler.saveAgents(agents);
});

ipcMain.handle('storage-migrate', async (event, type, data) => {
  return storageHandler.migrateFromLocalStorage(type, data);
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});