const fs = require('fs');
const path = require('path');

// 获取应用数据目录
const getAppDataPath = () => {
    const { app } = require('electron');
    return app.getPath('userData');
};

// 创建记录目录
const getRecordPath = () => {
    const recordPath = path.join(__dirname, 'record');
    if (!fs.existsSync(recordPath)) {
        fs.mkdirSync(recordPath, { recursive: true });
    }
    return recordPath;
};

// 文件存储模块
const FileStorage = {
    // 获取所有对话
    async getAllChats() {
        try {
            const recordPath = getRecordPath();
            const files = fs.readdirSync(recordPath);
            const chats = [];
            
            for (const file of files) {
                if (file.endsWith('.json')) {
                    const filePath = path.join(recordPath, file);
                    const content = fs.readFileSync(filePath, 'utf8');
                    const chat = JSON.parse(content);
                    chats.push(chat);
                }
            }
            
            // 按更新时间排序
            chats.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
            return chats;
        } catch (error) {
            console.error('Error loading chats:', error);
            return [];
        }
    },
    
    // 获取单个对话
    async getChat(chatId) {
        try {
            const filePath = path.join(getRecordPath(), `${chatId}.json`);
            if (fs.existsSync(filePath)) {
                const content = fs.readFileSync(filePath, 'utf8');
                return JSON.parse(content);
            }
            return null;
        } catch (error) {
            console.error('Error loading chat:', error);
            return null;
        }
    },
    
    // 保存对话
    async saveChat(chatData) {
        try {
            const recordPath = getRecordPath();
            const filePath = path.join(recordPath, `${chatData.id}.json`);
            
            // 更新时间戳
            chatData.updatedAt = new Date().toISOString();
            
            // 格式化JSON以便阅读
            const jsonContent = JSON.stringify(chatData, null, 2);
            fs.writeFileSync(filePath, jsonContent, 'utf8');
            
            return true;
        } catch (error) {
            console.error('Error saving chat:', error);
            return false;
        }
    },
    
    // 删除对话
    async deleteChat(chatId) {
        try {
            const filePath = path.join(getRecordPath(), `${chatId}.json`);
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
            }
            return true;
        } catch (error) {
            console.error('Error deleting chat:', error);
            return false;
        }
    },
    
    // 导出对话为Markdown
    exportChatAsMarkdown(chat) {
        let markdown = `# 对话记录\n\n`;
        markdown += `**创建时间**: ${new Date(chat.createdAt).toLocaleString()}\n`;
        markdown += `**更新时间**: ${new Date(chat.updatedAt).toLocaleString()}\n\n`;
        markdown += `---\n\n`;
        
        chat.messages.forEach(msg => {
            if (msg.role === 'user') {
                markdown += `### 用户\n${msg.content}\n\n`;
            } else {
                markdown += `### 助手\n${msg.content}\n\n`;
            }
        });
        
        return markdown;
    }
};

module.exports = FileStorage;