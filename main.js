const { app, BrowserWindow, Menu, ipcMain } = require('electron');
const path = require('path');

let mainWindow;

function createWindow() {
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
    icon: path.join(__dirname, 'resource', 'Text2SQL.png'),
    titleBarStyle: 'hidden',
    frame: false,
    backgroundColor: '#343541'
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