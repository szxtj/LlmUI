const API_URL = 'http://127.0.0.1:5000/v1/chat/completions';

let currentChatId = null;
let currentMessages = [];
let isStreaming = false;
let currentAbortController = null;
const chatContainers = new Map();
const activeGenerations = new Map();

const chatContainer = document.getElementById('chatContainer');
const messageInput = document.getElementById('messageInput');
const sendBtn = document.getElementById('sendBtn');
const newChatBtn = document.getElementById('newChatBtn');
const chatList = document.getElementById('chatList');
const welcomeMessage = document.getElementById('welcomeMessage');

marked.setOptions({
    highlight: function(code, lang) {
        if (lang && hljs.getLanguage(lang)) {
            return hljs.highlight(code, { language: lang }).value;
        }
        return hljs.highlightAuto(code).value;
    },
    breaks: true
});

async function init() {
    // 先设置空状态，不自动加载对话
    setEmptyState();
    
    // 加载对话列表但不自动选择
    await loadChatListWithoutAutoSelect();
    
    messageInput.addEventListener('input', () => {
        adjustTextareaHeight();
        updateInputState();
    });
    
    messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && currentChatId && !messageInput.disabled) {
            e.preventDefault();
            sendMessage();
        }
    });
    
    
    sendBtn.addEventListener('click', sendMessage);
    newChatBtn.addEventListener('click', async () => await createNewChat());
    
    if (window.electronAPI) {
        window.electronAPI.onNewChat(async () => await createNewChat());
        window.electronAPI.onExportChat(async () => await exportCurrentChat());
        
        // 监听窗口恢复事件
        window.electronAPI.onWindowRestored(() => {
            // 重新更新输入框状态
            updateInputState();
        });
    }
}

function adjustTextareaHeight() {
    messageInput.style.height = 'auto';
    messageInput.style.height = Math.min(messageInput.scrollHeight, 200) + 'px';
}

// 统一管理输入框状态的函数
function updateInputState() {
    // 确保元素存在
    if (!messageInput || !sendBtn) {
        console.error('输入框元素未找到');
        return;
    }
    
    const hasChat = currentChatId !== null && currentChatId !== undefined;
    const hasContent = messageInput.value && messageInput.value.trim().length > 0;
    
    if (!hasChat) {
        // 没有对话时，禁用输入框
        messageInput.disabled = true;
        messageInput.placeholder = '请先新建对话...';
        sendBtn.disabled = true;
        messageInput.value = ''; // 清空输入框内容
    } else {
        // 有对话时，启用输入框
        messageInput.disabled = false;
        messageInput.placeholder = '输入消息...';
        sendBtn.disabled = !hasContent || isStreaming;
    }
}

function setEmptyState() {
    currentChatId = null;
    currentMessages = [];
    
    // 清空聊天容器
    chatContainer.innerHTML = '';
    
    // 显示空状态提示
    const emptyMessage = document.createElement('div');
    emptyMessage.className = 'empty-chat-message';
    emptyMessage.innerHTML = `
        <h2>欢迎使用 LLM Chat</h2>
        <p>请点击"新建对话"按钮开始聊天</p>
    `;
    chatContainer.appendChild(emptyMessage);
    
    // 隐藏欢迎消息（因为我们有自定义的空状态消息）
    welcomeMessage.style.display = 'none';
    
    // 更新输入框状态
    updateInputState();
}

async function createNewChat() {
    // 如果正在流式响应，先取消
    if (isStreaming && currentAbortController) {
        currentAbortController.abort();
        isStreaming = false;
        currentAbortController = null;
    }
    
    const newChatId = Date.now().toString();
    currentChatId = newChatId;
    currentMessages = [];
    chatContainer.innerHTML = '';
    welcomeMessage.style.display = 'block';
    
    const chatItem = {
        id: currentChatId,
        title: '新对话',
        messages: [],
        createdAt: new Date().toISOString()
    };
    
    if (window.FileStorage) {
        FileStorage.saveChat(chatItem);
    } else {
        ChatStorage.saveChat(chatItem);
    }
    
    // 先更新输入框状态
    updateInputState();
    
    // 然后加载对话列表
    await loadChatList();
    
    // 简单地聚焦输入框
    setTimeout(() => {
        messageInput.focus();
    }, 100);
}

async function loadChatListWithoutAutoSelect() {
    const chats = window.FileStorage ? await FileStorage.getAllChats() : ChatStorage.getAllChats();
    chatList.innerHTML = '';
    
    if (chats.length === 0) {
        // 显示空状态
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state';
        emptyState.textContent = '暂无对话';
        chatList.appendChild(emptyState);
    } else {
        chats.forEach(chat => {
            const chatItem = createChatListItem(chat);
            chatList.appendChild(chatItem);
        });
        
        // 高亮当前选中的对话
        if (currentChatId) {
            const activeItem = chatList.querySelector(`[data-chat-id="${currentChatId}"]`);
            if (activeItem) {
                activeItem.classList.add('active');
            }
        }
    }
}

async function loadChatList() {
    const chats = window.FileStorage ? await FileStorage.getAllChats() : ChatStorage.getAllChats();
    chatList.innerHTML = '';
    
    if (chats.length === 0) {
        // 显示空状态
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state';
        emptyState.textContent = '暂无对话';
        chatList.appendChild(emptyState);
        
        // 只有当前没有选中的对话时才设置空状态
        if (!currentChatId) {
            setEmptyState();
        }
    } else {
        chats.forEach(chat => {
            const chatItem = createChatListItem(chat);
            chatList.appendChild(chatItem);
        });
        
        // 高亮当前选中的对话
        if (currentChatId) {
            const activeItem = chatList.querySelector(`[data-chat-id="${currentChatId}"]`);
            if (activeItem) {
                activeItem.classList.add('active');
            }
        }
        
        // 移除自动选择第一个对话的逻辑
        // 用户需要手动点击对话才会加载
    }
}

function createChatListItem(chat) {
    const div = document.createElement('div');
    div.className = 'chat-item';
    div.dataset.chatId = chat.id;
    
    const title = chat.messages.length > 0 
        ? chat.messages[0].content.substring(0, 30) + '...' 
        : chat.title;
    
    div.innerHTML = `
        <span class="chat-title">${title}</span>
        <div class="chat-actions">
            <button class="delete-btn" data-chat-id="${chat.id}">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M3 6h18"></path>
                    <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                </svg>
            </button>
            <button class="confirm-delete-btn" data-chat-id="${chat.id}" style="display: none;">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
            </button>
        </div>
    `;
    
    // 处理点击事件
    const deleteBtn = div.querySelector('.delete-btn');
    const confirmBtn = div.querySelector('.confirm-delete-btn');
    
    deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        showDeleteConfirmation(chat.id);
    });
    
    confirmBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await executeDelete(chat.id);
    });
    
    div.addEventListener('click', async (e) => {
        if (!e.target.closest('.chat-actions')) {
            await selectChat(chat.id);
        }
    });
    
    if (chat.id === currentChatId) {
        div.classList.add('active');
    }
    
    return div;
}

async function selectChat(chatId) {
    const chat = window.FileStorage ? await FileStorage.getChat(chatId) : ChatStorage.getChat(chatId);
    if (!chat) return;
    
    // 如果正在流式响应，先取消
    if (isStreaming && currentAbortController) {
        currentAbortController.abort();
        isStreaming = false;
        currentAbortController = null;
    }
    
    // 保存当前对话的DOM状态
    if (currentChatId && chatContainer.innerHTML) {
        chatContainers.set(currentChatId, chatContainer.innerHTML);
    }

    currentChatId = chatId;
    currentMessages = chat.messages;
    
    // 更新对话列表的选中状态
    document.querySelectorAll('.chat-item').forEach(item => {
        item.classList.toggle('active', item.dataset.chatId === chatId);
    });
    
    // 检查是否有保存的DOM状态
    if (chatContainers.has(chatId)) {
        // 恢复之前的DOM状态
        chatContainer.innerHTML = chatContainers.get(chatId);
        welcomeMessage.style.display = 'none';
        
        // 重新绑定思考区域的事件
        const thinkingToggles = chatContainer.querySelectorAll('.thinking-toggle');
        thinkingToggles.forEach(toggle => {
            toggle.addEventListener('click', () => {
                toggle.closest('.thinking-container').classList.toggle('expanded');
            });
        });
    } else {
        // 渲染消息
        renderMessages();
    }
    
    // 更新输入框状态
    updateInputState();
    
    // 聚焦输入框
    setTimeout(() => {
        messageInput.focus();
    }, 50);
}

// 显示删除确认按钮
function showDeleteConfirmation(chatId) {
    // 先隐藏所有其他的确认按钮
    document.querySelectorAll('.chat-item').forEach(item => {
        const deleteBtn = item.querySelector('.delete-btn');
        const confirmBtn = item.querySelector('.confirm-delete-btn');
        if (deleteBtn) deleteBtn.style.display = 'block';
        if (confirmBtn) confirmBtn.style.display = 'none';
        item.classList.remove('confirming-delete');
    });
    
    // 显示当前项的确认按钮
    const chatItem = document.querySelector(`[data-chat-id="${chatId}"]`);
    if (chatItem) {
        const deleteBtn = chatItem.querySelector('.delete-btn');
        const confirmBtn = chatItem.querySelector('.confirm-delete-btn');
        if (deleteBtn) deleteBtn.style.display = 'none';
        if (confirmBtn) confirmBtn.style.display = 'block';
        chatItem.classList.add('confirming-delete');
        
        // 3秒后自动取消确认状态
        setTimeout(() => {
            if (deleteBtn && confirmBtn && chatItem.classList.contains('confirming-delete')) {
                deleteBtn.style.display = 'block';
                confirmBtn.style.display = 'none';
                chatItem.classList.remove('confirming-delete');
            }
        }, 3000);
    }
}

// 执行删除操作
async function executeDelete(chatId) {
    if (window.FileStorage) {
        await FileStorage.deleteChat(chatId);
    } else {
        ChatStorage.deleteChat(chatId);
    }
    
    if (chatId === currentChatId) {
        const chats = window.FileStorage ? await FileStorage.getAllChats() : ChatStorage.getAllChats();
        if (chats.length > 0) {
            // 选择第一个对话
            await selectChat(chats[0].id);
        } else {
            // 清空当前状态而不是创建新对话
            setEmptyState();
        }
    }
    
    // 重新加载对话列表
    await loadChatList();
}

// 保留原函数以兼容可能的外部调用
function deleteChat(chatId) {
    showDeleteConfirmation(chatId);
}

function renderMessages() {
    chatContainer.innerHTML = '';
    welcomeMessage.style.display = currentMessages.length === 0 ? 'block' : 'none';
    
    currentMessages.forEach(msg => {
        addMessageToUI(msg.role, msg.content, false);
    });
    
    chatContainer.scrollTop = chatContainer.scrollHeight;
}


// 处理思考内容 - 用于流式响应完成后
function processThinkingContent(messageElement, content) {
    const thinkRegex = /<(?:think|thinking)>([\s\S]*?)<!-- duration: ([\d.]+)s -->[\s\S]*?<\/(?:think|thinking)>/;
    const match = content.match(thinkRegex);
    
    messageElement.innerHTML = '';
    
    if (match) {
        const thinkingContent = match[1].trim();
        const duration = match[2];
        const resultContent = content.replace(match[0], '').trim();
        
        // 创建思考容器
        const thinkingDiv = document.createElement('div');
        thinkingDiv.className = 'thinking-container';
        thinkingDiv.innerHTML = `
            <button class="thinking-toggle">
                <svg class="thinking-complete" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
                <span>思考完成 (${duration}s)</span>
                <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="6 9 12 15 18 9"></polyline>
                </svg>
            </button>
            <div class="thinking-content">${marked.parse(thinkingContent)}</div>
        `;
        
        thinkingDiv.querySelector('.thinking-toggle').addEventListener('click', () => {
            thinkingDiv.classList.toggle('expanded');
        });
        
        messageElement.appendChild(thinkingDiv);
        
        // 添加结果内容
        if (resultContent) {
            const resultDiv = document.createElement('div');
            resultDiv.className = 'message-result';
            resultDiv.innerHTML = marked.parse(resultContent);
            messageElement.appendChild(resultDiv);
        }
    } else {
        // 没有duration标记的旧格式，兼容处理
        const fallbackRegex = /<(?:think|thinking)>([\s\S]*?)<\/(?:think|thinking)>/;
        const fallbackMatch = content.match(fallbackRegex);
        
        if (fallbackMatch) {
            const thinkingContent = fallbackMatch[1].trim();
            const resultContent = content.replace(fallbackMatch[0], '').trim();
            
            const thinkingDiv = document.createElement('div');
            thinkingDiv.className = 'thinking-container';
            thinkingDiv.innerHTML = `
                <button class="thinking-toggle">
                    <svg class="thinking-complete" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                    <span>思考完成</span>
                    <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="6 9 12 15 18 9"></polyline>
                    </svg>
                </button>
                <div class="thinking-content">${marked.parse(thinkingContent)}</div>
            `;
            
            thinkingDiv.querySelector('.thinking-toggle').addEventListener('click', () => {
                thinkingDiv.classList.toggle('expanded');
            });
            
            messageElement.appendChild(thinkingDiv);
            
            if (resultContent) {
                const resultDiv = document.createElement('div');
                resultDiv.className = 'message-result';
                resultDiv.innerHTML = marked.parse(resultContent);
                messageElement.appendChild(resultDiv);
            }
        } else {
            // 没有思考内容，直接显示
            messageElement.innerHTML = marked.parse(content);
        }
    }
}

// 创建静态的思考元素（用于加载历史消息）
function createThinkingElement(thinkingContent) {
    const thinkingDiv = document.createElement('div');
    thinkingDiv.className = 'thinking-container';
    
    const toggleBtn = document.createElement('button');
    toggleBtn.className = 'thinking-toggle';
    toggleBtn.innerHTML = `
        <svg class="thinking-complete" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="20 6 9 17 4 12"></polyline>
        </svg>
        <span>思考完成</span>
        <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
    `;
    
    const contentDiv = document.createElement('div');
    contentDiv.className = 'thinking-content';
    contentDiv.innerHTML = marked.parse(thinkingContent);
    
    toggleBtn.addEventListener('click', () => {
        thinkingDiv.classList.toggle('expanded');
    });
    
    thinkingDiv.appendChild(toggleBtn);
    thinkingDiv.appendChild(contentDiv);
    
    return thinkingDiv;
}

function addMessageToUI(role, content, isStreaming = false) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;
    
    const avatar = role === 'user' ? '用户' : 'AI';
    const avatarClass = role === 'user' ? 'user' : 'assistant';
    
    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="avatar ${avatarClass}">${avatar.charAt(0)}</div>
            <div class="message-text"></div>
        </div>
    `;
    
    const messageText = messageDiv.querySelector('.message-text');
    
    if (role === 'assistant' && !isStreaming) {
        // 处理历史消息中的思考内容
        processThinkingContent(messageText, content);
    } else {
        // 用户消息或流式响应中
        messageText.textContent = content;
    }
    
    chatContainer.appendChild(messageDiv);
    welcomeMessage.style.display = 'none';
    
    return messageText;
}

async function sendMessage() {
    const message = messageInput.value.trim();
    if (!message || isStreaming || !currentChatId) return;
    
    isStreaming = true;
    sendBtn.disabled = true;
    messageInput.value = '';
    adjustTextareaHeight();
    
    const chatIdAtStart = currentChatId;
    
    // 标记这个对话正在生成
    activeGenerations.set(chatIdAtStart, true);
    
    currentMessages.push({ role: 'user', content: message });
    addMessageToUI('user', message);
    
    const assistantMessage = { role: 'assistant', content: '' };
    currentMessages.push(assistantMessage);
    
    // 创建助手消息UI - 使用新的方法来处理流式响应
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message assistant';
    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="avatar assistant">A</div>
            <div class="message-text">
                <span class="loading-indicator"></span>
            </div>
        </div>
    `;
    chatContainer.appendChild(messageDiv);
    welcomeMessage.style.display = 'none';
    
    const messageText = messageDiv.querySelector('.message-text');
    
    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: 'local-model',
                messages: currentMessages.slice(0, -1),
                stream: true,
                temperature: 0.7,
                max_tokens: 2000
            })
        });
        
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        
        console.log('=== 开始接收模型响应 ===');
        console.log(`用户消息: ${message}`);
        
        // 状态管理
        let hasThinkTag = false;
        let thinkingStartTime = null;
        let thinkingElement = null;
        let isInThinking = false;
        
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            
            // 检查是否仍在同一个对话
            if (currentChatId !== chatIdAtStart) {
                console.log('对话已切换，中止当前响应');
                break;
            }
            
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop();
            
            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    const data = line.slice(6);
                    if (data === '[DONE]') continue;
                    
                    try {
                        const parsed = JSON.parse(data);
                        const content = parsed.choices?.[0]?.delta?.content;
                        if (content) {
                            assistantMessage.content += content;
                            
                            // 检测思考标签开始
                            if (!hasThinkTag && (assistantMessage.content.includes('<think>') || assistantMessage.content.includes('<thinking>'))) {
                                hasThinkTag = true;
                                isInThinking = true;
                                thinkingStartTime = Date.now();
                                
                                // 清空loading，显示思考状态
                                messageText.innerHTML = '';
                                thinkingElement = document.createElement('div');
                                thinkingElement.className = 'thinking-container thinking-active';
                                thinkingElement.innerHTML = `
                                    <button class="thinking-toggle">
                                        <span class="thinking-indicator"></span>
                                        <span>Thinking...</span>
                                        <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                            <polyline points="6 9 12 15 18 9"></polyline>
                                        </svg>
                                    </button>
                                    <div class="thinking-content"></div>
                                `;
                                
                                // 立即绑定展开/收起事件
                                const toggleBtn = thinkingElement.querySelector('.thinking-toggle');
                                toggleBtn.addEventListener('click', () => {
                                    thinkingElement.classList.toggle('expanded');
                                });
                                
                                messageText.appendChild(thinkingElement);
                            }
                            
                            // 实时更新思考内容
                            if (hasThinkTag && isInThinking && thinkingElement) {
                                const thinkTagPattern = /<(?:think|thinking)>([\s\S]*?)$/;
                                const currentMatch = assistantMessage.content.match(thinkTagPattern);
                                if (currentMatch) {
                                    const currentThinkingContent = currentMatch[1];
                                    const contentDiv = thinkingElement.querySelector('.thinking-content');
                                    if (contentDiv) {
                                        contentDiv.innerHTML = marked.parse(currentThinkingContent);
                                    }
                                }
                            }
                            
                            // 检测思考标签结束
                            if (isInThinking && (assistantMessage.content.includes('</think>') || assistantMessage.content.includes('</thinking>'))) {
                                isInThinking = false;
                                
                                // 更新思考状态为完成
                                const duration = ((Date.now() - thinkingStartTime) / 1000).toFixed(1);
                                
                                // 在内容中嵌入计时信息
                                const thinkEndTag = assistantMessage.content.includes('</think>') ? '</think>' : '</thinking>';
                                const insertPos = assistantMessage.content.indexOf(thinkEndTag);
                                if (insertPos !== -1) {
                                    assistantMessage.content = 
                                        assistantMessage.content.slice(0, insertPos) + 
                                        `<!-- duration: ${duration}s -->` +
                                        assistantMessage.content.slice(insertPos);
                                }
                                
                                thinkingElement.classList.remove('thinking-active');
                                thinkingElement.querySelector('.thinking-toggle').innerHTML = `
                                    <svg class="thinking-complete" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <polyline points="20 6 9 17 4 12"></polyline>
                                    </svg>
                                    <span>思考完成 (${duration}s)</span>
                                    <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <polyline points="6 9 12 15 18 9"></polyline>
                                    </svg>
                                `;
                                
                                // 创建结果区域
                                const resultDiv = document.createElement('div');
                                resultDiv.className = 'message-result';
                                messageText.appendChild(resultDiv);
                            }
                            
                            // 显示结果内容（思考结束后）
                            if (hasThinkTag && !isInThinking) {
                                const thinkEndMatch = assistantMessage.content.match(/<\/(?:think|thinking)>/);
                                if (thinkEndMatch) {
                                    const thinkEnd = assistantMessage.content.indexOf(thinkEndMatch[0]);
                                    const resultContent = assistantMessage.content.substring(thinkEnd + thinkEndMatch[0].length);
                                    const resultDiv = messageText.querySelector('.message-result');
                                    if (resultDiv) {
                                        resultDiv.innerHTML = marked.parse(resultContent);
                                    }
                                }
                            }
                            
                            // 没有思考标签时直接显示
                            if (!hasThinkTag) {
                                messageText.innerHTML = marked.parse(assistantMessage.content);
                            }
                        }
                    } catch (e) {
                        console.error('Parse error:', e);
                    }
                }
            }
            
            chatContainer.scrollTop = chatContainer.scrollHeight;
        }
        
        console.log('=== 响应接收完成 ===');
        
        // 响应完成后，确保思考内容已更新
        if (hasThinkTag && thinkingElement) {
            const thinkMatch = assistantMessage.content.match(/<(?:think|thinking)>([\s\S]*?)<!-- duration: [\d.]+s -->[\s\S]*?<\/(?:think|thinking)>/);
            if (thinkMatch) {
                const thinkingContent = thinkMatch[1].trim();
                
                // 最终更新思考内容（确保完整）
                const contentDiv = thinkingElement.querySelector('.thinking-content');
                if (contentDiv) {
                    contentDiv.innerHTML = marked.parse(thinkingContent);
                }
            }
        }
        
    } catch (error) {
        // 处理中止请求
        if (error.name === 'AbortError') {
            console.log('请求已中止');
            // 如果对话已切换，不显示错误
            if (currentChatId !== chatIdAtStart) {
                return;
            }
        } else {
            console.error('Error:', error);
            assistantMessage.content = '抱歉，发生了错误: ' + error.message;
            messageText.innerHTML = marked.parse(assistantMessage.content);
        }
    } finally {
        // 标记生成完成
        activeGenerations.delete(chatIdAtStart);
        
        // 生成完成后保存对话（无论是否切换）
        const chat = window.FileStorage ? await FileStorage.getChat(chatIdAtStart) : ChatStorage.getChat(chatIdAtStart);
        if (chat) {
            // 更新对话消息
            const messagesCopy = [...currentMessages];
            if (chatIdAtStart !== currentChatId) {
                // 如果已切换对话，从保存的聊天中获取正确的消息列表
                const savedChat = window.FileStorage ? await FileStorage.getChat(chatIdAtStart) : ChatStorage.getChat(chatIdAtStart);
                if (savedChat) {
                    // 找到对应的助手消息并更新
                    const lastMessage = savedChat.messages[savedChat.messages.length - 1];
                    if (lastMessage && lastMessage.role === 'assistant') {
                        lastMessage.content = assistantMessage.content;
                    }
                    chat.messages = savedChat.messages;
                }
            } else {
                chat.messages = messagesCopy;
            }
            
            if (window.FileStorage) {
                await FileStorage.saveChat(chat);
            } else {
                ChatStorage.saveChat(chat);
            }
            
            // 如果当前对话，更新UI
            if (currentChatId === chatIdAtStart) {
                isStreaming = false;
                updateInputState();
                await loadChatList();
            }
        }
        
        // 保存最终的DOM状态
        if (chatIdAtStart === currentChatId) {
            chatContainers.set(chatIdAtStart, chatContainer.innerHTML);
        } else {
            // 后台生成完成，获取对应的消息元素并更新缓存
            const tempContainer = document.createElement('div');
            tempContainer.innerHTML = chatContainers.get(chatIdAtStart) || '';
            
            // 找到最后的助手消息并更新
            const assistantMessages = tempContainer.querySelectorAll('.message.assistant');
            if (assistantMessages.length > 0) {
                const lastAssistantMsg = assistantMessages[assistantMessages.length - 1];
                const msgText = lastAssistantMsg.querySelector('.message-text');
                if (msgText) {
                    processThinkingContent(msgText, assistantMessage.content);
                }
            }
            
            chatContainers.set(chatIdAtStart, tempContainer.innerHTML);
        }
    }
}

async function exportCurrentChat() {
    if (!currentChatId || currentMessages.length === 0) {
        alert('没有可导出的对话');
        return;
    }
    
    const chat = window.FileStorage ? await FileStorage.getChat(currentChatId) : ChatStorage.getChat(currentChatId);
    if (!chat) return;
    
    const content = window.FileStorage ? FileStorage.exportChatAsMarkdown(chat) : ChatStorage.exportChatAsMarkdown(chat);
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-${currentChatId}.md`;
    a.click();
    
    URL.revokeObjectURL(url);
}

document.addEventListener('DOMContentLoaded', () => init());