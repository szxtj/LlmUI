const fs = require('fs');
const path = require('path');
const { app } = require('electron');

class StorageHandler {
    constructor() {
        // 判断是否为打包后的应用
        if (app.isPackaged) {
            // 打包后：使用 Electron 的用户数据目录
            // Windows: C:\Users\{username}\AppData\Roaming\{appname}
            // 这样既保证了权限，又保证了每个应用的数据隔离
            this.storagePath = path.join(app.getPath('userData'), 'storage');
        } else {
            // 开发模式：使用项目目录下的 storage 文件夹
            this.storagePath = path.join(__dirname, 'storage');
        }
        
        // 确保 storage 目录存在
        if (!fs.existsSync(this.storagePath)) {
            fs.mkdirSync(this.storagePath, { recursive: true });
        }
        
        console.log('Storage path:', this.storagePath);
    }

    // 聊天记录文件路径
    getChatFilePath() {
        return path.join(this.storagePath, 'chats.json');
    }

    // 设置文件路径
    getSettingsFilePath() {
        return path.join(this.storagePath, 'settings.json');
    }

    // Agent 配置文件路径
    getAgentsFilePath() {
        return path.join(this.storagePath, 'agents.json');
    }

    // 从文件读取数据
    readFromFile(filePath, defaultValue = null) {
        try {
            if (fs.existsSync(filePath)) {
                const content = fs.readFileSync(filePath, 'utf8');
                return JSON.parse(content);
            }
            return defaultValue;
        } catch (error) {
            console.error('Error reading file:', filePath, error);
            return defaultValue;
        }
    }

    // 写入数据到文件
    writeToFile(filePath, data) {
        try {
            // 先写入临时文件
            const tempPath = filePath + '.tmp';
            const jsonContent = JSON.stringify(data, null, 2);
            fs.writeFileSync(tempPath, jsonContent, 'utf8');
            
            // 然后原子性地替换原文件
            fs.renameSync(tempPath, filePath);
            return true;
        } catch (error) {
            console.error('Error writing file:', filePath, error);
            // 尝试删除临时文件
            try {
                const tempPath = filePath + '.tmp';
                if (fs.existsSync(tempPath)) {
                    fs.unlinkSync(tempPath);
                }
            } catch (e) {
                // 忽略清理错误
            }
            return false;
        }
    }

    // 聊天相关操作
    getAllChats() {
        const chats = this.readFromFile(this.getChatFilePath(), []);
        return chats;
    }

    getChat(chatId) {
        const chats = this.getAllChats();
        return chats.find(chat => chat.id === chatId);
    }

    saveChat(chatData) {
        try {
            const chats = this.getAllChats();
            const existingIndex = chats.findIndex(chat => chat.id === chatData.id);
            
            if (existingIndex >= 0) {
                // 保留原有的所有字段，只更新提供的字段
                chats[existingIndex] = {
                    ...chats[existingIndex],
                    ...chatData,
                    updatedAt: new Date().toISOString()
                };
            } else {
                chats.unshift({
                    ...chatData,
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString()
                });
            }
            
            chats.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
            
            return this.writeToFile(this.getChatFilePath(), chats);
        } catch (error) {
            console.error('Error saving chat:', error);
            return false;
        }
    }

    deleteChat(chatId) {
        try {
            const chats = this.getAllChats();
            const filteredChats = chats.filter(chat => chat.id !== chatId);
            return this.writeToFile(this.getChatFilePath(), filteredChats);
        } catch (error) {
            console.error('Error deleting chat:', error);
            return false;
        }
    }

    clearAllChats() {
        try {
            return this.writeToFile(this.getChatFilePath(), []);
        } catch (error) {
            console.error('Error clearing chats:', error);
            return false;
        }
    }

    // 设置相关操作
    loadSettings() {
        const settingsPath = this.getSettingsFilePath();
        const existing = this.readFromFile(settingsPath, null);
        if (existing) return existing;

        // 首次启动：从随应用打包的默认配置引导生成 settings.json
        try {
            const defaultPath = path.join(__dirname, 'default-settings.json');
            const defaults = this.readFromFile(defaultPath, null);
            if (defaults) {
                this.writeToFile(settingsPath, defaults);
                return defaults;
            }
        } catch (e) {
            // ignore
        }

        return null;
    }

    saveSettings(settings) {
        return this.writeToFile(this.getSettingsFilePath(), settings);
    }

    // Agent 相关操作
    loadAgents() {
        return this.readFromFile(this.getAgentsFilePath(), null);
    }

    saveAgents(agents) {
        return this.writeToFile(this.getAgentsFilePath(), agents);
    }

    // 迁移旧数据
    migrateFromLocalStorage(type, data) {
        try {
            if (type === 'chats' && !fs.existsSync(this.getChatFilePath())) {
                return this.writeToFile(this.getChatFilePath(), data);
            } else if (type === 'settings' && !fs.existsSync(this.getSettingsFilePath())) {
                return this.writeToFile(this.getSettingsFilePath(), data);
            }
            return false;
        } catch (error) {
            console.error('Error migrating data:', error);
            return false;
        }
    }
}

module.exports = new StorageHandler();