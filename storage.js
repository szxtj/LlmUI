// 客户端存储接口 - 通过 IPC 与主进程通信
const ChatStorage = {
    STORAGE_KEY: 'llm_chat_history', // 保留以兼容
    
    async migrateOldData() {
        try {
            // 迁移聊天记录
            const oldChats = localStorage.getItem('llm_chat_history');
            if (oldChats) {
                const chats = JSON.parse(oldChats);
                const success = await window.electronAPI.migrateStorage('chats', chats);
                if (success) {
                    localStorage.removeItem('llm_chat_history');
                    console.log('Migrated chat history from localStorage');
                }
            }
            
            // 迁移设置
            const oldSettings = localStorage.getItem('appSettings');
            if (oldSettings) {
                const settings = JSON.parse(oldSettings);
                const success = await window.electronAPI.migrateStorage('settings', settings);
                if (success) {
                    localStorage.removeItem('appSettings');
                    console.log('Migrated settings from localStorage');
                }
            }
        } catch (error) {
            console.error('Error migrating old data:', error);
        }
    },
    
    async getAllChats() {
        try {
            if (!window.electronAPI) {
                console.error('window.electronAPI is not available');
                return [];
            }
            const chats = await window.electronAPI.getAllChats();
            return chats || [];
        } catch (error) {
            console.error('Error loading chats:', error);
            return [];
        }
    },
    
    async getChat(chatId) {
        try {
            const chat = await window.electronAPI.getChat(chatId);
            return chat;
        } catch (error) {
            console.error('Error loading chat:', error);
            return null;
        }
    },
    
    async saveChat(chatData) {
        try {
            return await window.electronAPI.saveChat(chatData);
        } catch (error) {
            console.error('Error saving chat:', error);
            return false;
        }
    },
    
    async deleteChat(chatId) {
        try {
            return await window.electronAPI.deleteChat(chatId);
        } catch (error) {
            console.error('Error deleting chat:', error);
            return false;
        }
    },
    
    async clearAllChats() {
        try {
            return await window.electronAPI.clearAllChats();
        } catch (error) {
            console.error('Error clearing chats:', error);
            return false;
        }
    },
    
    exportChatAsMarkdown(chat) {
        let markdown = `# 对话记录\n\n`;
        markdown += `**创建时间**: ${new Date(chat.createdAt).toLocaleString()}\n`;
        markdown += `**更新时间**: ${new Date(chat.updatedAt).toLocaleString()}\n\n`;
        markdown += `---\n\n`;
        
        chat.messages.forEach(msg => {
            if (msg.role === 'user') {
                // 导出时显示原始消息，如果有数据库信息则注明
                const displayContent = msg.originalContent || msg.content;
                markdown += `### 用户\n${displayContent}\n`;
                if (msg.databaseInfo) {
                    markdown += `*[已连接数据库: ${msg.databaseInfo.host} / ${msg.databaseInfo.database}]*\n`;
                }
                markdown += `\n`;
            } else {
                markdown += `### 助手\n${msg.content}\n\n`;
            }
        });
        
        return markdown;
    },
    
    exportAllChatsAsJSON() {
        // 这个方法现在需要异步
        return this.getAllChats().then(chats => {
            return JSON.stringify(chats, null, 2);
        });
    },
    
    async importChatsFromJSON(jsonString) {
        try {
            const importedChats = JSON.parse(jsonString);
            if (!Array.isArray(importedChats)) {
                throw new Error('Invalid format');
            }
            
            // 逐个保存导入的聊天
            for (const chat of importedChats) {
                await this.saveChat(chat);
            }
            
            return true;
        } catch (error) {
            console.error('Error importing chats:', error);
            return false;
        }
    }
};

// 初始化时尝试迁移旧数据
if (typeof window !== 'undefined') {
    // 将 ChatStorage 暴露到全局
    window.ChatStorage = ChatStorage;
    
    window.addEventListener('DOMContentLoaded', () => {
        setTimeout(() => {
            ChatStorage.migrateOldData();
        }, 1000);
    });
}