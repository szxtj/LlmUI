const ChatStorage = {
    STORAGE_KEY: 'llm_chat_history',
    
    getAllChats() {
        try {
            const data = localStorage.getItem(this.STORAGE_KEY);
            return data ? JSON.parse(data) : [];
        } catch (error) {
            console.error('Error loading chats:', error);
            return [];
        }
    },
    
    getChat(chatId) {
        const chats = this.getAllChats();
        return chats.find(chat => chat.id === chatId);
    },
    
    saveChat(chatData) {
        try {
            const chats = this.getAllChats();
            const existingIndex = chats.findIndex(chat => chat.id === chatData.id);
            
            if (existingIndex >= 0) {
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
            
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(chats));
            return true;
        } catch (error) {
            console.error('Error saving chat:', error);
            return false;
        }
    },
    
    deleteChat(chatId) {
        try {
            const chats = this.getAllChats();
            const filteredChats = chats.filter(chat => chat.id !== chatId);
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(filteredChats));
            return true;
        } catch (error) {
            console.error('Error deleting chat:', error);
            return false;
        }
    },
    
    clearAllChats() {
        try {
            localStorage.removeItem(this.STORAGE_KEY);
            return true;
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
        const chats = this.getAllChats();
        return JSON.stringify(chats, null, 2);
    },
    
    importChatsFromJSON(jsonString) {
        try {
            const importedChats = JSON.parse(jsonString);
            if (!Array.isArray(importedChats)) {
                throw new Error('Invalid format');
            }
            
            const currentChats = this.getAllChats();
            const mergedChats = [...currentChats];
            
            importedChats.forEach(importedChat => {
                const existingIndex = mergedChats.findIndex(
                    chat => chat.id === importedChat.id
                );
                
                if (existingIndex >= 0) {
                    mergedChats[existingIndex] = importedChat;
                } else {
                    mergedChats.push(importedChat);
                }
            });
            
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(mergedChats));
            return true;
        } catch (error) {
            console.error('Error importing chats:', error);
            return false;
        }
    }
};