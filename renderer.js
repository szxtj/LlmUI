const API_URL = 'http://127.0.0.1:5000/v1/chat/completions';

let currentChatId = null;
let currentMessages = [];
let isStreaming = false;
let currentAbortController = null;

// 当前对话绑定的 Agent（内存态，用于避免落盘与读取的竞态）
let currentChatAgentId = 'default';
window.currentChatAgentId = 'default';

// 用户消息删除二次确认（与左侧对话列表确认逻辑一致）
const messageDeleteConfirmTimers = new WeakMap();

function resetAllMessageDeleteConfirmations() {
    if (!chatContainer) return;
    chatContainer.querySelectorAll('.message.user.confirming-delete').forEach(el => {
        el.classList.remove('confirming-delete');
        const t = messageDeleteConfirmTimers.get(el);
        if (t) {
            clearTimeout(t);
            messageDeleteConfirmTimers.delete(el);
        }
    });
}

function showUserMessageDeleteConfirmation(messageEl) {
    if (!messageEl) return;

    resetAllMessageDeleteConfirmations();
    messageEl.classList.add('confirming-delete');

    const timeoutId = setTimeout(() => {
        if (messageEl.classList.contains('confirming-delete')) {
            messageEl.classList.remove('confirming-delete');
        }
        messageDeleteConfirmTimers.delete(messageEl);
    }, 3000);

    messageDeleteConfirmTimers.set(messageEl, timeoutId);
}

function createAssistantActionBarHtml() {
    return `
        <div class="message-actions" data-role="assistant-actions">
            <button class="message-action-btn assistant-action-copy" type="button" title="复制">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            </button>
            <button class="message-action-btn assistant-action-retry" type="button" title="重试">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="1 4 1 10 7 10"></polyline>
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
                </svg>
            </button>
        </div>
    `;
}

function createUserActionBarHtml() {
    return `
        <div class="message-actions" data-role="user-actions">
            <button class="message-action-btn user-action-copy" type="button" title="复制问题">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
            </button>
            <button class="message-action-btn user-action-delete" type="button" title="删除问答">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M3 6h18"></path>
                    <path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2"></path>
                    <line x1="10" y1="11" x2="10" y2="17"></line>
                    <line x1="14" y1="11" x2="14" y2="17"></line>
                </svg>
            </button>
                <button class="message-action-btn user-action-confirm-delete" type="button" title="确认删除">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                </button>
        </div>
    `;
}

function computeDeleteRangeFromUserIndex(messages, userIndex) {
    if (!Array.isArray(messages) || !Number.isFinite(userIndex) || userIndex < 0 || userIndex >= messages.length) {
        return null;
    }
    if (!messages[userIndex] || messages[userIndex].role !== 'user') return null;

    let end = userIndex + 1;
    while (end < messages.length && messages[end] && messages[end].role === 'assistant') {
        end += 1;
    }
    return { start: userIndex, end };
}

async function persistCurrentChatMessages() {
    if (!currentChatId) return;
    const chat = await ChatStorage.getChat(currentChatId);
    if (!chat) return;

    const firstUser = Array.isArray(currentMessages)
        ? currentMessages.find(m => m && m.role === 'user')
        : null;
    const titleBase = firstUser ? (firstUser.originalContent || firstUser.content || '') : '';

    await ChatStorage.saveChat({
        ...chat,
        messages: [...currentMessages],
        title: titleBase
            ? (titleBase.substring(0, 50) + (titleBase.length > 50 ? '...' : ''))
            : chat.title
    });
}

function getAssistantMessageCopyText(content) {
    if (!content) return '';
    // 去掉内部标记（用于定位/更新），不影响用户复制体验
    return String(content).replace(/<!--\s*sql_action_id:[^>]*-->/g, '').trim();
}

async function copyTextToClipboard(text) {
    try {
        await navigator.clipboard.writeText(text);
        showToast('已复制到剪贴板', 'info', 2000);
    } catch (e) {
        showToast('复制失败', 'warning', 2000);
    }
}

function updateUserPromptUI({ chatId, userMessageIndex, schemaPrompt }) {
    if (!chatId || !Number.isFinite(userMessageIndex)) return;
    const selector = `.message.user[data-chat-id="${CSS.escape(String(chatId))}"][data-message-index="${CSS.escape(String(userMessageIndex))}"] .prompt-content pre`;
    const pre = chatContainer ? chatContainer.querySelector(selector) : null;
    if (pre) {
        pre.textContent = schemaPrompt || '';
    }
}

async function streamNormalReply({ message, chatIdAtStart, messageDiv, assistantMessage, assistantMessageIndex, modelConfig }) {
    const messageText = messageDiv.querySelector('.message-text');
    const messageContent = messageDiv.querySelector('.message-text-content');
    const loadingIndicator = messageDiv.querySelector('.loading-indicator');

    try {
        // Agent 为中心：每个对话绑定 Agent，并由 Agent 决定 Chat 模式提示词与是否启用该 Agent 的知识库
        if (window.AgentManager && typeof window.AgentManager.init === 'function') {
            try { await window.AgentManager.init(); } catch { /* ignore */ }
        }

        let agentId = (chatIdAtStart === currentChatId)
            ? (currentChatAgentId || 'default')
            : 'default';
        if (agentId === 'default') {
            try {
                const chat = await ChatStorage.getChat(chatIdAtStart);
                agentId = chat?.agentId || 'default';
            } catch { /* ignore */ }
        }

        const agentConfig = (window.AgentManager && typeof window.AgentManager.getEffectiveConfig === 'function')
            ? window.AgentManager.getEffectiveConfig(agentId)
            : null;

        const systemPrompt = agentConfig?.chat?.systemPrompt ? String(agentConfig.chat.systemPrompt) : '';
        const useKb = agentConfig?.chat ? (agentConfig.chat.useKb !== false) : true;

        const kbContext = (useKb && window.AgentManager && typeof window.AgentManager.buildKbContext === 'function')
            ? String(window.AgentManager.buildKbContext(agentId, message) || '')
            : '';

        const messagesToSend = [];
        if (systemPrompt.trim()) messagesToSend.push({ role: 'system', content: systemPrompt });
        if (kbContext.trim()) messagesToSend.push({ role: 'system', content: kbContext });
        messagesToSend.push({ role: 'user', content: message });

        let reader;
        let decoder = new TextDecoder();
        let buffer = '';

        if (modelConfig.provider === 'gemini' || modelConfig.provider === 'zhipu') {
            const geminiOptions = {
                model: modelConfig.model,
                temperature: 0.7,
                max_tokens: 6000,
                stream: true,
            };

            const chunks = modelConfig.provider === 'zhipu'
                ? await window.electronAPI.zhipuChatStream(messagesToSend, geminiOptions)
                : await window.electronAPI.geminiChatStream(messagesToSend, geminiOptions);
            let chunkIndex = 0;
            reader = {
                read: async () => {
                    if (chunkIndex < chunks.length) {
                        const chunk = chunks[chunkIndex++];
                        return { done: false, value: new TextEncoder().encode(chunk) };
                    }
                    return { done: true };
                }
            };
        } else {
            const response = await fetch(modelConfig.apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: modelConfig.model,
                    messages: messagesToSend,
                    stream: true,
                    temperature: 0.7,
                    max_tokens: 6000
                }),
                signal: currentAbortController.signal
            });

            if (!response.ok) {
                throw new Error(`HTTP error! status: ${response.status}`);
            }

            reader = response.body.getReader();
        }

        // 状态管理
        let hasThinkTag = false;
        let thinkingStartTime = null;
        let thinkingElement = null;
        let isInThinking = false;

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;

            if (currentChatId !== chatIdAtStart) {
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
                        const delta = parsed.choices?.[0]?.delta?.content;
                        if (!delta) continue;

                        assistantMessage.content += delta;

                        // 检测思考标签开始
                        if (!hasThinkTag && (assistantMessage.content.includes('<think>') || assistantMessage.content.includes('<thinking>'))) {
                            hasThinkTag = true;
                            isInThinking = true;
                            thinkingStartTime = Date.now();

                            if (loadingIndicator) {
                                loadingIndicator.style.display = 'none';
                            }
                            if (messageContent) {
                                messageContent.innerHTML = '';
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
                                messageContent.appendChild(thinkingElement);
                            }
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
                            const duration = ((Date.now() - thinkingStartTime) / 1000).toFixed(1);
                            const thinkEndTag = assistantMessage.content.includes('</think>') ? '</think>' : '</thinking>';
                            const insertPos = assistantMessage.content.indexOf(thinkEndTag);
                            if (insertPos !== -1) {
                                assistantMessage.content =
                                    assistantMessage.content.slice(0, insertPos) +
                                    `<!-- duration: ${duration}s -->` +
                                    assistantMessage.content.slice(insertPos);
                            }

                            if (thinkingElement) {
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
                            }

                            const resultDiv = document.createElement('div');
                            resultDiv.className = 'message-result';
                            if (messageContent) messageContent.appendChild(resultDiv);
                        }

                        // 显示结果内容（思考结束后）
                        if (hasThinkTag && !isInThinking) {
                            const thinkEndMatch = assistantMessage.content.match(/<\/(?:think|thinking)>/);
                            if (thinkEndMatch) {
                                const thinkEnd = assistantMessage.content.indexOf(thinkEndMatch[0]);
                                const resultContent = assistantMessage.content.substring(thinkEnd + thinkEndMatch[0].length);
                                const resultDiv = messageContent ? messageContent.querySelector('.message-result') : null;
                                if (resultDiv) {
                                    resultDiv.innerHTML = marked.parse(resultContent);
                                }
                            }
                        }

                        // 没有思考标签时直接显示
                        if (!hasThinkTag) {
                            if (loadingIndicator && assistantMessage.content.trim()) {
                                loadingIndicator.style.display = 'none';
                            }
                            const chartProcessedContent = renderChartFromContent(assistantMessage.content, messageText);
                            if (messageContent) {
                                messageContent.innerHTML = marked.parse(chartProcessedContent);
                            }
                        }
                    } catch (e) {
                        // ignore parse errors
                    }
                }
            }

            scrollToBottomIfNeeded();
        }

        // 响应完成后，确保思考内容已更新
        if (hasThinkTag && thinkingElement) {
            const thinkMatch = assistantMessage.content.match(/<(?:think|thinking)>([\s\S]*?)<!-- duration: [\d.]+s -->[\s\S]*?<\/(?:think|thinking)>/);
            if (thinkMatch) {
                const thinkingContent = thinkMatch[1].trim();
                const contentDiv = thinkingElement.querySelector('.thinking-content');
                if (contentDiv) {
                    contentDiv.innerHTML = marked.parse(thinkingContent);
                }
            }
        }
    } catch (error) {
        if (error.name === 'AbortError') {
            if (currentChatId !== chatIdAtStart) {
                return;
            }
            if (assistantMessage.content.trim()) {
                assistantMessage.content += '\n\n[已中断]';
            } else {
                assistantMessage.content = '[已中断]';
            }
            if (loadingIndicator) {
                loadingIndicator.style.display = 'none';
            }
            if (messageContent) {
                messageContent.innerHTML = marked.parse(assistantMessage.content);
            }
        } else {
            const msg = String(error?.message || '');
            if (msg.includes('429')) {
                const providerName = modelConfig.provider === 'zhipu' ? '智谱' : 'Gemini';
                assistantMessage.content = `${providerName} 返回 429（限流/配额）。请稍后重试，或在设置中切换模型并检查 API Key 的配额状态。`;
                showToast(`${providerName} 429：限流/配额不足，请稍后重试`, 'warning', 4000);
            } else {
                assistantMessage.content = '抱歉，发生了错误: ' + msg;
            }
            if (loadingIndicator) {
                loadingIndicator.style.display = 'none';
            }
            if (messageContent) {
                messageContent.innerHTML = marked.parse(assistantMessage.content);
            }
        }
    } finally {
        // 生成完成后保存对话（无论是否切换）
        const chat = await ChatStorage.getChat(chatIdAtStart);
        if (chat) {
            const messagesCopy = [...currentMessages];
            if (chatIdAtStart !== currentChatId) {
                const savedChat = await ChatStorage.getChat(chatIdAtStart);
                if (savedChat) {
                    const idx = Number.isFinite(assistantMessageIndex) ? assistantMessageIndex : NaN;
                    let updated = false;

                    if (Number.isFinite(idx) && idx >= 0 && idx < savedChat.messages.length) {
                        const target = savedChat.messages[idx];
                        if (target && target.role === 'assistant') {
                            target.content = assistantMessage.content;
                            updated = true;
                        }
                    }

                    if (!updated) {
                        for (let i = savedChat.messages.length - 1; i >= 0; i--) {
                            if (savedChat.messages[i] && savedChat.messages[i].role === 'assistant') {
                                savedChat.messages[i].content = assistantMessage.content;
                                break;
                            }
                        }
                    }

                    chat.messages = savedChat.messages;
                }
            } else {
                chat.messages = messagesCopy;
            }

            await ChatStorage.saveChat({
                ...chat,
                messages: chat.messages,
                title: chat.messages.length > 0 && chat.messages[0].role === 'user'
                    ? (chat.messages[0].originalContent || chat.messages[0].content).substring(0, 50) + '...'
                    : chat.title
            });

            if (currentChatId === chatIdAtStart) {
                isStreaming = false;
                updateInputState();
                await loadChatList();
            }
        }

        if (currentChatId === chatIdAtStart && currentAbortController) {
            currentAbortController = null;
        }
    }
}

// 停止生成功能
function stopGeneration() {
    if (currentAbortController) {
        currentAbortController.abort();
        isStreaming = false;
        updateInputState();
        showToast('已停止生成', 'info', 2000);
    }
}

// Toast 提示功能
function showToast(message, type = 'warning', duration = 3000) {
    const toastContainer = document.getElementById('toastContainer');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    toast.innerHTML = `<span class="toast-message">${message}</span>`;

    toastContainer.appendChild(toast);

    // 自动移除
    setTimeout(() => {
        toast.classList.add('removing');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, duration);
}

// 供其他模块复用（例如 agent-manager.js）
window.showToast = showToast;

// DOM元素将在init函数中初始化
let chatContainer, messageInput, sendBtn, newChatBtn, chatList, welcomeMessage;

marked.setOptions({
    highlight: function (code, lang) {
        if (lang && hljs.getLanguage(lang)) {
            return hljs.highlight(code, { language: lang }).value;
        }
        return hljs.highlightAuto(code).value;
    },
    breaks: true
});

async function init() {
    // 初始化DOM元素
    // macOS 平台检测 - 添加平台类名以应用特定样式
    if (navigator.platform.includes('Mac')) {
        document.body.classList.add('platform-darwin');
    }

    chatContainer = document.getElementById('chatContainer');
    messageInput = document.getElementById('messageInput');
    sendBtn = document.getElementById('sendBtn');
    newChatBtn = document.getElementById('newChatBtn');
    chatList = document.getElementById('chatList');
    welcomeMessage = document.getElementById('welcomeMessage');
    
    // 验证元素是否存在
    if (!chatList) {
        console.error('Critical DOM elements not found!');
        return;
    }
    
    // 先设置空状态，不自动加载对话
    setEmptyState();

    // 加载对话列表但不自动选择
    try {
        await loadChatListWithoutAutoSelect();
    } catch (error) {
        console.error('Failed to load chat list:', error);
    }

    // Agent 绑定：由 Agent 管理面板触发事件，这里负责落盘到 chat.agentId
    document.addEventListener('chat-agent-changed', async (e) => {
        const { chatId, agentId } = e.detail || {};
        if (!chatId) return;

        try {
            const chat = await ChatStorage.getChat(chatId);
            if (!chat) return;
            chat.agentId = agentId || 'default';

            // 立即更新内存态（用户切换后马上提问也能生效）
            if (chatId === currentChatId) {
                currentChatAgentId = chat.agentId;
                window.currentChatAgentId = chat.agentId;
            }

            const ok = await ChatStorage.saveChat(chat);
            if (!ok) {
                throw new Error('saveChat returned false');
            }

            // 通知其它模块（如 Agent 面板）刷新当前对话状态
            try {
                document.dispatchEvent(new CustomEvent('chat-changed', { detail: { chatId, chat } }));
            } catch { /* ignore */ }
        } catch (err) {
            // 不再静默：否则用户会以为“切换了但没生效”
            console.error('Failed to persist chat agent binding:', err);
            showToast('保存当前对话 Agent 绑定失败，请重试', 'warning', 2500);
        }
    });

    // 使用事件委托处理思考内容/提示词/消息操作按钮的点击事件
    chatContainer.addEventListener('click', (e) => {
        // 用户消息：复制
        const userCopyBtn = e.target.closest('.user-action-copy');
        if (userCopyBtn) {
            e.preventDefault();
            e.stopPropagation();

            const msgEl = userCopyBtn.closest('.message.user');
            const messageIndex = msgEl ? Number(msgEl.dataset.messageIndex) : NaN;
            const chatId = msgEl ? msgEl.dataset.chatId : null;

            if (!msgEl || !chatId || Number.isNaN(messageIndex)) {
                showToast('无法定位要复制的问题', 'warning', 2000);
                return;
            }
            if (chatId !== currentChatId) {
                showToast('仅支持复制当前对话内的消息', 'info', 2000);
                return;
            }

            const msg = currentMessages[messageIndex];
            const text = msg ? (msg.originalContent || msg.content || '') : '';
            copyTextToClipboard(String(text));
            return;
        }

        // 用户消息：删除（进入确认态）
        const userDeleteBtn = e.target.closest('.user-action-delete');
        if (userDeleteBtn) {
            e.preventDefault();
            e.stopPropagation();

            if (isStreaming) {
                showToast('请先停止生成再删除', 'info', 2000);
                return;
            }

            const msgEl = userDeleteBtn.closest('.message.user');
            const chatId = msgEl ? msgEl.dataset.chatId : null;
            if (!msgEl) {
                showToast('无法定位要删除的消息', 'warning', 2000);
                return;
            }
            // 当前视图内点击，默认认为是当前对话；若有 chatId 则做一致性校验
            if (chatId && chatId !== currentChatId) {
                showToast('仅支持删除当前对话内的消息', 'info', 2000);
                return;
            }

            showUserMessageDeleteConfirmation(msgEl);
            showToast('再次点击对勾确认删除', 'info', 1500);
            return;
        }

        // 用户消息：确认删除
        const userConfirmDeleteBtn = e.target.closest('.user-action-confirm-delete');
        if (userConfirmDeleteBtn) {
            e.preventDefault();
            e.stopPropagation();

            if (isStreaming) {
                showToast('请先停止生成再删除', 'info', 2000);
                return;
            }

            const msgEl = userConfirmDeleteBtn.closest('.message.user');
            const userIndex = msgEl ? Number(msgEl.dataset.messageIndex) : NaN;
            const chatId = msgEl ? msgEl.dataset.chatId : null;

            if (!msgEl || !chatId || Number.isNaN(userIndex)) {
                showToast('无法定位要删除的消息', 'warning', 2000);
                return;
            }
            if (chatId !== currentChatId) {
                showToast('仅支持删除当前对话内的消息', 'info', 2000);
                return;
            }

            const range = computeDeleteRangeFromUserIndex(currentMessages, userIndex);
            if (!range) {
                showToast('删除失败：目标不是用户消息', 'warning', 2000);
                return;
            }

            currentMessages.splice(range.start, range.end - range.start);
            resetAllMessageDeleteConfirmations();

            (async () => {
                try {
                    await persistCurrentChatMessages();
                    renderMessages();
                    await loadChatList();
                    if (window.dbManager) {
                        await window.dbManager.loadDatabaseInfoFromCurrentChat();
                    }
                    showToast('已删除', 'info', 2000);
                } catch (err) {
                    showToast('删除失败: ' + (err?.message || '未知错误'), 'warning', 3000);
                }
            })();

            return;
        }

        // 助手消息：复制
        const copyBtn = e.target.closest('.assistant-action-copy');
        if (copyBtn) {
            e.preventDefault();
            e.stopPropagation();

            const msgEl = copyBtn.closest('.message.assistant');
            const messageIndex = msgEl ? Number(msgEl.dataset.messageIndex) : NaN;
            const chatId = msgEl ? msgEl.dataset.chatId : null;

            if (!msgEl || !chatId || Number.isNaN(messageIndex)) {
                showToast('无法定位要复制的消息', 'warning', 2000);
                return;
            }

            const msg = (chatId === currentChatId) ? currentMessages[messageIndex] : null;
            const text = msg ? getAssistantMessageCopyText(msg.content) : '';
            copyTextToClipboard(String(text));
            return;
        }

        // 助手消息：重试
        const retryBtn = e.target.closest('.assistant-action-retry');
        if (retryBtn) {
            e.preventDefault();
            e.stopPropagation();

            if (!currentChatId) {
                showToast('请先选择一个对话', 'info', 2000);
                return;
            }

            const msgEl = retryBtn.closest('.message.assistant');
            const messageIndex = msgEl ? Number(msgEl.dataset.messageIndex) : NaN;
            const chatId = msgEl ? msgEl.dataset.chatId : null;

            if (!msgEl || !chatId || Number.isNaN(messageIndex)) {
                showToast('无法定位要重试的消息', 'warning', 2000);
                return;
            }

            if (chatId !== currentChatId) {
                showToast('仅支持重试当前对话内的消息', 'info', 2000);
                return;
            }

            if (isStreaming) {
                showToast('请先停止当前生成再重试', 'info', 2000);
                return;
            }

            const assistantMsg = currentMessages[messageIndex];
            if (!assistantMsg || assistantMsg.role !== 'assistant') {
                showToast('目标不是助手消息', 'warning', 2000);
                return;
            }

            // 找到上一条用户消息
            let userMsg = null;
            let userMessageIndex = -1;
            for (let i = messageIndex - 1; i >= 0; i--) {
                if (currentMessages[i].role === 'user') {
                    userMsg = currentMessages[i];
                    userMessageIndex = i;
                    break;
                }
            }
            if (!userMsg) {
                showToast('未找到对应的用户提问', 'warning', 2000);
                return;
            }

            const userQuestion = userMsg.originalContent || userMsg.content;

            // 重置 UI
            const loadingIndicator = msgEl.querySelector('.loading-indicator');
            const contentEl = msgEl.querySelector('.message-text-content');
            if (contentEl) contentEl.innerHTML = '';
            if (loadingIndicator) loadingIndicator.style.display = 'inline-block';

            // 重置消息内容
            assistantMsg.content = '';

            isStreaming = true;
            currentAbortController = new AbortController();
            updateInputState();

            const modelConfig = window.settingsManager ?
                window.settingsManager.getCurrentModelConfig() :
                { apiUrl: API_URL, model: 'local-model' };

            const isSmartMode = window.dbManager &&
                window.dbManager.isConnected &&
                window.settingsManager &&
                window.settingsManager.isSmartQueryMode() &&
                userMsg.databaseInfo;

            // smart 模式下，重试时刷新一次 RAG/schemaPrompt 展示（避免仍显示旧检索内容）
            if (isSmartMode && window.dbManager && typeof window.dbManager.getAugmentationPromptForQuery === 'function') {
                const refreshedPrompt = window.dbManager.getAugmentationPromptForQuery(userQuestion);
                if (userMsg.databaseInfo) {
                    userMsg.databaseInfo.schemaPrompt = refreshedPrompt;
                }
                userMsg.content = userQuestion + refreshedPrompt;
                updateUserPromptUI({ chatId: currentChatId, userMessageIndex, schemaPrompt: refreshedPrompt });
            }

            (async () => {
                try {
                    if (isSmartMode) {
                        await handleSmartQueryMode(userQuestion, currentChatId, msgEl, { assistantMessageIndex: messageIndex });
                        if (currentChatId === chatId) {
                            isStreaming = false;
                            updateInputState();
                            await loadChatList();
                        }
                        if (currentChatId === chatId && currentAbortController) {
                            currentAbortController = null;
                        }
                    } else {
                        await streamNormalReply({
                            message: userQuestion,
                            chatIdAtStart: currentChatId,
                            messageDiv: msgEl,
                            assistantMessage: assistantMsg,
                            assistantMessageIndex: messageIndex,
                            modelConfig
                        });
                    }
                } catch (err) {
                    showToast('重试失败: ' + (err?.message || '未知错误'), 'warning', 3000);
                    isStreaming = false;
                    updateInputState();
                }
            })();

            return;
        }

        const thinkingToggle = e.target.closest('.thinking-toggle');
        if (thinkingToggle) {
            e.preventDefault();
            e.stopPropagation();
            const thinkingContainer = thinkingToggle.closest('.thinking-container');
            if (thinkingContainer) {
                thinkingContainer.classList.toggle('expanded');
            }
        }

        const promptToggle = e.target.closest('.prompt-toggle');
        if (promptToggle) {
            e.preventDefault();
            e.stopPropagation();
            const promptContainer = promptToggle.closest('.prompt-container');
            if (promptContainer) {
                promptContainer.classList.toggle('expanded');
            }
        }
    });

    messageInput.addEventListener('input', () => {
        adjustTextareaHeight();
        updateInputState();
    });

    messageInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && currentChatId && !messageInput.disabled) {
            e.preventDefault();
            if (isStreaming) {
                stopGeneration();
            } else {
                sendMessage();
            }
        }
    });


    sendBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isStreaming) {
            stopGeneration();
        } else {
            sendMessage();
        }
    });
    newChatBtn.addEventListener('click', () => createNewChat());

    // 标题栏按钮事件
    const minimizeBtn = document.getElementById('minimizeBtn');
    const maximizeBtn = document.getElementById('maximizeBtn');
    const closeBtn = document.getElementById('closeBtn');

    if (minimizeBtn && window.electronAPI) {
        minimizeBtn.addEventListener('click', () => {
            window.electronAPI.minimizeWindow();
        });
    }

    if (maximizeBtn && window.electronAPI) {
        maximizeBtn.addEventListener('click', () => {
            window.electronAPI.maximizeWindow();
        });
    }

    if (closeBtn && window.electronAPI) {
        closeBtn.addEventListener('click', () => {
            window.electronAPI.closeWindow();
        });
    }

    if (window.electronAPI) {
        window.electronAPI.onNewChat(() => createNewChat());
        window.electronAPI.onExportChat(() => exportCurrentChat());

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
        // console.error('输入框元素未找到');
        return;
    }

    const inputContainer = document.querySelector('.input-container');
    const hasChat = currentChatId !== null && currentChatId !== undefined;
    const hasContent = messageInput.value && messageInput.value.trim().length > 0;

    if (!hasChat) {
        // 没有对话时，隐藏整个输入容器
        if (inputContainer) {
            inputContainer.style.display = 'none';
        }
        // 禁用输入框
        messageInput.disabled = true;
        messageInput.placeholder = '请先新建对话...';
        sendBtn.disabled = true;
        messageInput.value = ''; // 清空输入框内容
    } else {
        // 有对话时，显示输入容器
        if (inputContainer) {
            inputContainer.style.display = 'block';
        }
        // 启用输入框
        messageInput.disabled = false;
        messageInput.placeholder = '输入消息...';

        if (isStreaming) {
            // 正在生成时，显示停止按钮
            sendBtn.disabled = false;
            sendBtn.classList.add('stop-mode');
            sendBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <rect x="6" y="6" width="12" height="12"></rect>
                </svg>
            `;
        } else {
            // 未生成时，显示发送按钮
            sendBtn.disabled = !hasContent;
            sendBtn.classList.remove('stop-mode');
            sendBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <line x1="22" y1="2" x2="11" y2="13"></line>
                    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
                </svg>
            `;
        }
    }
}

function setEmptyState() {
    currentChatId = null;
    currentMessages = [];
    window.currentChatId = null;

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

    // 更新数据库连接按钮状态
    if (window.dbManager) {
        window.dbManager.updateConnectionStatus();
    }
}

async function createNewChat() {
    // 如果正在生成内容，阻止新建
    if (isStreaming) {
        showToast('正在生成内容，请稍后再新建对话');
        return;
    }

    const newChatId = Date.now().toString();
    currentChatId = newChatId;
    currentMessages = [];
    window.currentChatId = newChatId;

    // 清空聊天容器
    chatContainer.innerHTML = '';

    // 显示新对话的欢迎消息，与空状态保持一致的样式
    const newChatWelcome = document.createElement('div');
    newChatWelcome.className = 'empty-chat-message';
    newChatWelcome.innerHTML = `
        <h2>新对话已创建</h2>
        <p>开始输入消息与AI对话吧</p>
    `;
    chatContainer.appendChild(newChatWelcome);

    // 隐藏原始欢迎消息
    welcomeMessage.style.display = 'none';

    const chatItem = {
        id: currentChatId,
        title: '新对话',
        messages: [],
        agentId: 'default',
        createdAt: new Date().toISOString()
    };

    currentChatAgentId = chatItem.agentId || 'default';
    window.currentChatAgentId = currentChatAgentId;

    await ChatStorage.saveChat(chatItem);

    try {
        document.dispatchEvent(new CustomEvent('chat-changed', { detail: { chatId: newChatId, chat: chatItem } }));
    } catch {
        // ignore
    }

    // 先更新输入框状态
    updateInputState();

    // 然后加载对话列表
    await loadChatList();

    // 简单地聚焦输入框
    setTimeout(() => {
        messageInput.focus();
    }, 100);

    // 清空数据库信息（新对话没有数据库连接）
    if (window.dbManager) {
        window.dbManager.clearDatabaseInfo();
    }
}

async function loadChatListWithoutAutoSelect() {
    const chats = await ChatStorage.getAllChats();
    
    if (!chatList) {
        console.error('chatList element not found!');
        return;
    }
    
    chatList.innerHTML = '';

    if (chats.length === 0) {
        // 显示空状态
        const emptyState = document.createElement('div');
        emptyState.className = 'empty-state';
        emptyState.textContent = '暂无对话';
        chatList.appendChild(emptyState);
    } else {
        chats.forEach(chat => {
            try {
                const chatItem = createChatListItem(chat);
                chatList.appendChild(chatItem);
            } catch (error) {
                console.error('Error creating chat item:', error, chat);
            }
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
    const chats = await ChatStorage.getAllChats();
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
            try {
                const chatItem = createChatListItem(chat);
                chatList.appendChild(chatItem);
            } catch (error) {
                console.error('Error creating chat item:', error, chat);
            }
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

    // 获取第一条用户消息的原始内容作为标题
    let title = chat.title;
    let fullTitle = chat.title;
    
    if (chat.messages.length > 0) {
        // 查找第一条用户消息
        const firstUserMessage = chat.messages.find(msg => msg.role === 'user');
        if (firstUserMessage) {
            // 使用原始内容（不包含数据库提示词）
            const content = firstUserMessage.originalContent || firstUserMessage.content;
            fullTitle = content;
            title = content.length > 30 ? content.substring(0, 30) + '...' : content;
        }
    }

    div.innerHTML = `
        <span class="chat-title" title="${fullTitle.replace(/"/g, '&quot;')}">${title}</span>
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

    confirmBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        executeDelete(chat.id);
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
    // 如果正在生成内容，阻止切换
    if (isStreaming) {
        showToast('正在生成内容，请稍后再切换对话');
        return;
    }

    const chat = await ChatStorage.getChat(chatId);
    if (!chat) return;

    currentChatId = chatId;
    currentMessages = chat.messages;
    window.currentChatId = chatId;

    currentChatAgentId = chat.agentId || 'default';
    window.currentChatAgentId = currentChatAgentId;

    try {
        document.dispatchEvent(new CustomEvent('chat-changed', { detail: { chatId, chat } }));
    } catch (e) {
        // ignore
    }

    // 更新对话列表的选中状态
    document.querySelectorAll('.chat-item').forEach(item => {
        item.classList.toggle('active', item.dataset.chatId === chatId);
    });

    // 渲染消息
    renderMessages();

    // 更新输入框状态
    updateInputState();

    // 聚焦输入框
    setTimeout(() => {
        messageInput.focus();
    }, 50);

    // 加载该对话的数据库信息
    if (window.dbManager) {
        await window.dbManager.loadDatabaseInfoFromCurrentChat();
    }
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
    await ChatStorage.deleteChat(chatId);

    if (chatId === currentChatId) {
        const chats = await ChatStorage.getAllChats();
        if (chats.length > 0) {
            // 选择第一个对话
            selectChat(chats[0].id);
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

    if (currentMessages.length === 0) {
        // 显示新对话的欢迎消息
        const newChatWelcome = document.createElement('div');
        newChatWelcome.className = 'empty-chat-message';
        newChatWelcome.innerHTML = `
            <h2>新对话已创建</h2>
            <p>开始输入消息与AI对话吧</p>
        `;
        chatContainer.appendChild(newChatWelcome);
        welcomeMessage.style.display = 'none';
    } else {
        welcomeMessage.style.display = 'none';
        currentMessages.forEach((msg, idx) => {
            // 如果是用户消息且有原始内容，显示原始内容
            const displayContent = msg.role === 'user' && msg.originalContent ? msg.originalContent : msg.content;
            addMessageToUI(msg.role, displayContent, false, msg.databaseInfo, { chatId: currentChatId, messageIndex: idx });
        });
    }

    // 加载历史对话时总是滚动到底部
    setTimeout(() => {
        chatContainer.scrollTop = chatContainer.scrollHeight;
    }, 100);
}

// 检查是否应该自动滚动到底部
function shouldAutoScroll() {
    const threshold = 100; // 距离底部100px以内认为是在底部
    const isNearBottom = chatContainer.scrollHeight - chatContainer.scrollTop - chatContainer.clientHeight < threshold;
    return isNearBottom;
}

// 根据需要滚动到底部
function scrollToBottomIfNeeded() {
    if (shouldAutoScroll()) {
        chatContainer.scrollTop = chatContainer.scrollHeight;
    }
}

// 创建提示词容器（用于用户消息中的数据库提示词）
function createPromptContainer(messageElement, userContent, databaseInfo) {
    messageElement.innerHTML = '';
    
    // 显示用户消息
    const userContentDiv = document.createElement('div');
    userContentDiv.className = 'user-content';
    userContentDiv.textContent = userContent;
    messageElement.appendChild(userContentDiv);
    
    // 创建提示词容器
    const promptDiv = document.createElement('div');
    promptDiv.className = 'prompt-container';
    promptDiv.innerHTML = `
        <button class="prompt-toggle">
            <svg class="prompt-check" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="20 6 9 17 4 12"></polyline>
            </svg>
            <span>已连接: ${databaseInfo.host} / ${databaseInfo.database}</span>
            <svg class="toggle-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="6 9 12 15 18 9"></polyline>
            </svg>
        </button>
        <div class="prompt-content">
            <pre>${escapeHtml(databaseInfo.schemaPrompt)}</pre>
        </div>
    `;
    
    messageElement.appendChild(promptDiv);

    // 用户消息操作栏（复制/删除）
    const actionsWrapper = document.createElement('div');
    actionsWrapper.innerHTML = createUserActionBarHtml();
    messageElement.appendChild(actionsWrapper.firstElementChild);
}

// HTML转义函数
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}


// 存储所有图表实例，用于主题切换时更新
const chartInstances = [];

// 更新所有图表的主题
function updateChartsTheme() {
    const isDarkMode = !document.body.classList.contains('light-mode');
    const textColor = isDarkMode ? '#ffffff' : '#333333';
    const gridColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)';
    
    chartInstances.forEach(({ chart, originalConfig }) => {
        // 更新图表配置
        chart.options.plugins.legend.labels.color = textColor;
        if (chart.options.plugins.title) {
            chart.options.plugins.title.color = textColor;
        }
        
        chart.options.scales.x.ticks.color = textColor;
        chart.options.scales.x.grid.color = gridColor;
        chart.options.scales.y.ticks.color = textColor;
        chart.options.scales.y.grid.color = gridColor;
        
        // 重新渲染图表
        chart.update();
    });
}

// 监听主题切换
document.addEventListener('DOMContentLoaded', () => {
    // 监听body的class变化
    const observer = new MutationObserver((mutations) => {
        mutations.forEach((mutation) => {
            if (mutation.type === 'attributes' && mutation.attributeName === 'class') {
                updateChartsTheme();
            }
        });
    });
    
    observer.observe(document.body, {
        attributes: true,
        attributeFilter: ['class']
    });
});

// 解析并渲染图表
function renderChartFromContent(content, messageElement) {
    // 查找 chart 代码块
    const chartRegex = /```chart\n([\s\S]*?)\n```/g;
    let match;
    const charts = [];
    
    while ((match = chartRegex.exec(content)) !== null) {
        try {
            const chartConfig = JSON.parse(match[1]);
            charts.push({ config: chartConfig, originalText: match[0] });
        } catch (e) {
            console.error('图表配置解析错误:', e);
        }
    }
    
    if (charts.length === 0) return content;
    
    // 替换图表代码块为占位符
    let processedContent = content;
    charts.forEach((chart, index) => {
        const chartId = `chart-${Date.now()}-${index}`;
        const placeholder = `<div class="chart-container" id="${chartId}"></div>`;
        processedContent = processedContent.replace(chart.originalText, placeholder);
        
        // 延迟渲染图表，确保DOM已更新
        setTimeout(() => {
            const chartContainer = document.getElementById(chartId);
            if (chartContainer) {
                const canvas = document.createElement('canvas');
                chartContainer.appendChild(canvas);
                
                // 判断当前主题
                const isDarkMode = !document.body.classList.contains('light-mode');
                
                // 根据主题设置颜色
                const textColor = isDarkMode ? '#ffffff' : '#333333';
                const gridColor = isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)';
                
                // 构建图表配置，为两种模式都设置明确的颜色
                const chartOptions = {
                    ...chart.config.options,
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        ...chart.config.options?.plugins,
                        legend: {
                            ...chart.config.options?.plugins?.legend,
                            labels: {
                                ...chart.config.options?.plugins?.legend?.labels,
                                color: textColor,
                                font: {
                                    size: 14
                                }
                            }
                        },
                        title: {
                            ...chart.config.options?.plugins?.title,
                            color: textColor,
                            font: {
                                size: 16,
                                weight: 'bold'
                            }
                        }
                    }
                };
                
                // 只为需要坐标轴的图表类型添加scales配置
                const chartTypesWithScales = ['bar', 'line', 'scatter', 'bubble'];
                if (chartTypesWithScales.includes(chart.config.type)) {
                    chartOptions.scales = {
                        x: {
                            ...chart.config.options?.scales?.x,
                            ticks: {
                                ...chart.config.options?.scales?.x?.ticks,
                                color: textColor,
                                font: {
                                    size: 12
                                }
                            },
                            grid: {
                                ...chart.config.options?.scales?.x?.grid,
                                color: gridColor
                            }
                        },
                        y: {
                            ...chart.config.options?.scales?.y,
                            ticks: {
                                ...chart.config.options?.scales?.y?.ticks,
                                color: textColor,
                                font: {
                                    size: 12
                                }
                            },
                            grid: {
                                ...chart.config.options?.scales?.y?.grid,
                                color: gridColor
                            }
                        }
                    };
                }
                
                // 使用Chart.js渲染图表
                const chartInstance = new Chart(canvas, {
                    type: chart.config.type, // 明确指定图表类型
                    data: chart.config.data,
                    options: chartOptions
                });
                
                // 保存图表实例和配置
                chartInstances.push({
                    chart: chartInstance,
                    canvas: canvas,
                    originalConfig: chart.config
                });
            }
        }, 100);
    });
    
    return processedContent;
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

        // 事件委托已经处理了点击事件，不需要单独绑定

        messageElement.appendChild(thinkingDiv);

        // 添加结果内容
        if (resultContent) {
            const resultDiv = document.createElement('div');
            resultDiv.className = 'message-result';
            const chartProcessedContent = renderChartFromContent(resultContent, messageElement);
            resultDiv.innerHTML = marked.parse(chartProcessedContent);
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

            // 事件委托已经处理了点击事件，不需要单独绑定

            messageElement.appendChild(thinkingDiv);

            if (resultContent) {
                const resultDiv = document.createElement('div');
                resultDiv.className = 'message-result';
                const chartProcessedContent = renderChartFromContent(resultContent, messageElement);
                resultDiv.innerHTML = marked.parse(chartProcessedContent);
                messageElement.appendChild(resultDiv);
            }
        } else {
            // 没有思考内容，直接显示
            const chartProcessedContent = renderChartFromContent(content, messageElement);
            messageElement.innerHTML = marked.parse(chartProcessedContent);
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

    // 事件委托已经处理了点击事件，不需要单独绑定

    thinkingDiv.appendChild(toggleBtn);
    thinkingDiv.appendChild(contentDiv);

    return thinkingDiv;
}

function addMessageToUI(role, content, isStreaming = false, databaseInfo = null, meta = null) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;

    if (meta && meta.chatId) {
        messageDiv.dataset.chatId = meta.chatId;
    }
    if (meta && typeof meta.messageIndex === 'number') {
        messageDiv.dataset.messageIndex = String(meta.messageIndex);
    }

    const avatarClass = role === 'user' ? 'user' : 'assistant';

    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="avatar ${avatarClass}"></div>
            <div class="message-text"></div>
        </div>
    `;

    // 单独设置头像内容以避免innerHTML解析问题
    const avatarElement = messageDiv.querySelector('.avatar');
    if (role === 'user') {
        avatarElement.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
            <circle cx="12" cy="7" r="4"></circle>
        </svg>`;
    } else {
        avatarElement.textContent = 'AI';
    }

    const messageText = messageDiv.querySelector('.message-text');

    if (role === 'assistant' && !isStreaming) {
        // 统一助手消息结构（便于复制/重试）
        messageText.innerHTML = `
            <span class="loading-indicator" style="display:none"></span>
            <div class="message-text-content"></div>
            ${createAssistantActionBarHtml()}
        `;
        const contentDiv = messageText.querySelector('.message-text-content');
        if (contentDiv) {
            processThinkingContent(contentDiv, content);
        }
    } else if (role === 'user' && databaseInfo) {
        // 用户消息且有数据库信息，创建可折叠的提示词显示
        createPromptContainer(messageText, content, databaseInfo);
    } else if (role === 'user') {
        messageText.innerHTML = `
            <div class="user-content"></div>
            ${createUserActionBarHtml()}
        `;
        const userContentDiv = messageText.querySelector('.user-content');
        if (userContentDiv) userContentDiv.textContent = content;
    } else {
        // 用户消息或流式响应中
        messageText.textContent = content;
    }

    // 清除任何现有的欢迎消息
    const existingWelcome = chatContainer.querySelector('.empty-chat-message');
    if (existingWelcome) {
        existingWelcome.remove();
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

    // 创建 AbortController
    currentAbortController = new AbortController();

    const chatIdAtStart = currentChatId;

    // 更新输入框状态，显示停止按钮
    updateInputState();

    // 构建用户消息，如果连接了数据库则添加结构信息
    let userMessage = message;
    let databaseInfo = null;
    if (window.dbManager && window.dbManager.isConnected) {
        const augmentedPrompt = window.dbManager.getAugmentationPromptForQuery(message);
        userMessage = message + augmentedPrompt;
        databaseInfo = {
            host: window.dbManager.connectionInfo.host,
            database: window.dbManager.connectionInfo.database,
            schemaPrompt: augmentedPrompt,
            queryMode: 'smart'
        };
    }

    // 存储消息时包含原始内容和数据库信息
    const userMessageIndex = currentMessages.length;
    currentMessages.push({ 
        role: 'user', 
        content: userMessage,
        originalContent: message,
        databaseInfo: databaseInfo
    });
    // UI中只显示用户输入的原始消息
    addMessageToUI('user', message, false, databaseInfo, { chatId: chatIdAtStart, messageIndex: userMessageIndex });

    const assistantMessage = { role: 'assistant', content: '' };
    currentMessages.push(assistantMessage);

    const assistantIndex = currentMessages.length - 1;

    // 创建助手消息UI - 使用新的方法来处理流式响应
    const messageDiv = document.createElement('div');
    messageDiv.className = 'message assistant';
    messageDiv.dataset.chatId = chatIdAtStart;
    messageDiv.dataset.messageIndex = String(assistantIndex);
    messageDiv.innerHTML = `
        <div class="message-content">
            <div class="avatar assistant">AI</div>
            <div class="message-text">
                <span class="loading-indicator"></span>
                <div class="message-text-content"></div>
                ${createAssistantActionBarHtml()}
            </div>
        </div>
    `;

    // 清除任何现有的欢迎消息
    const existingWelcome = chatContainer.querySelector('.empty-chat-message');
    if (existingWelcome) {
        existingWelcome.remove();
    }

    chatContainer.appendChild(messageDiv);
    welcomeMessage.style.display = 'none';
    
    // 用户发送消息后总是滚动到底部
    chatContainer.scrollTop = chatContainer.scrollHeight;

    const messageText = messageDiv.querySelector('.message-text');
    const messageContent = messageDiv.querySelector('.message-text-content');
    const loadingIndicator = messageDiv.querySelector('.loading-indicator');

    // 检查是否已连接数据库并使用智能查询模式
    const isSmartMode = window.dbManager && 
                       window.dbManager.isConnected && 
                       window.settingsManager && 
                       window.settingsManager.isSmartQueryMode();

    if (isSmartMode) {
        // 使用 Text2SQL 查询
        await handleSmartQueryMode(message, chatIdAtStart, messageDiv, { assistantMessageIndex: assistantIndex });
        
        // 完成后更新状态
        isStreaming = false;
        updateInputState();
        await loadChatList();
        
        // 清除 abort controller
        if (currentChatId === chatIdAtStart && currentAbortController) {
            currentAbortController = null;
        }
        
        return;
    }

    // 获取模型配置
    const modelConfig = window.settingsManager ? 
        window.settingsManager.getCurrentModelConfig() : 
        { apiUrl: API_URL, model: 'local-model' };

    await streamNormalReply({ message, chatIdAtStart, messageDiv, assistantMessage, assistantMessageIndex: assistantIndex, modelConfig });
}

async function exportCurrentChat() {
    if (!currentChatId || currentMessages.length === 0) {
        alert('没有可导出的对话');
        return;
    }

    const chat = await ChatStorage.getChat(currentChatId);
    if (!chat) return;

    const content = ChatStorage.exportChatAsMarkdown(chat);
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-${currentChatId}.md`;
    a.click();

    URL.revokeObjectURL(url);
}

// Text2SQL 相关函数
function generateSqlActionId() {
    return `sql_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function extractSqlFromModelResponse(text) {
    if (!text) return null;
    const raw = String(text).trim();

    // 1) ```sql fenced
    const fencedSql = raw.match(/```sql\s*\n([\s\S]*?)\n```/i);
    if (fencedSql && fencedSql[1]) return fencedSql[1].trim();

    // 2) 通用 fenced（模型可能没写 sql 标记）
    const fencedAny = raw.match(/```\s*\n([\s\S]*?)\n```/);
    if (fencedAny && fencedAny[1]) return fencedAny[1].trim();

    // 3) 兜底：从首个 DML/SELECT 关键字开始截取，到空行或 fenced 前
    const m = raw.match(/\b(select|insert|update)\b[\s\S]*/i);
    if (!m) return null;

    let candidate = m[0];
    const fencePos = candidate.indexOf('```');
    if (fencePos !== -1) candidate = candidate.slice(0, fencePos);
    const blankPos = candidate.indexOf('\n\n');
    if (blankPos !== -1) candidate = candidate.slice(0, blankPos);
    return candidate.trim();
}

function normalizeSql(sql) {
    if (!sql) return '';
    return sql.trim().replace(/;\s*$/, '').trim();
}

function classifySqlType(sql) {
    const s = normalizeSql(sql).toLowerCase();
    if (s.startsWith('select')) return 'select';
    if (s.startsWith('insert')) return 'insert';
    if (s.startsWith('update')) return 'update';
    return 'other';
}

function validateSqlSafety(sql, sqlType) {
    const normalized = normalizeSql(sql);
    if (!normalized) return { ok: false, reason: 'SQL 为空' };

    // 禁止多语句（保守：不允许中间出现分号）
    if (normalized.includes(';')) {
        return { ok: false, reason: '不允许多语句 SQL（检测到分号）' };
    }

    // 禁止注释（避免隐藏危险语句）
    if (/(--\s|\/\*|\*\/|#)/.test(normalized)) {
        return { ok: false, reason: '不允许 SQL 注释' };
    }

    // 禁止高危语句/特权操作
    const forbidden = /(\bdrop\b|\bdelete\b|\btruncate\b|\balter\b|\bcreate\b|\bgrant\b|\brevoke\b|\bcall\b|\bload_file\b|\boutfile\b|\binfile\b|\bshutdown\b|\bkill\b|\block\s+tables\b|\bunlock\s+tables\b|\bset\b|\buse\b)/i;
    if (forbidden.test(normalized)) {
        return { ok: false, reason: 'SQL 包含不允许的高危关键字（仅支持 SELECT / INSERT / UPDATE）' };
    }

    if (!['select', 'insert', 'update'].includes(sqlType)) {
        return { ok: false, reason: '仅支持 SELECT / INSERT / UPDATE' };
    }

    if (sqlType === 'update' && !/\bwhere\b/i.test(normalized)) {
        return { ok: false, reason: 'UPDATE 必须包含 WHERE 条件（避免全表更新）' };
    }

    return { ok: true };
}

function constrainSelectSql(sql) {
    const normalized = normalizeSql(sql);
    const hasLimit = /\blimit\b/i.test(normalized);
    if (hasLimit) return { sql: normalized, didAddLimit: false };
    return { sql: `${normalized} LIMIT 200`, didAddLimit: true };
}

async function saveAssistantContentForChat({ chatId, actionId, content }) {
    // 尝试更新当前内存消息（仅当仍处于同一对话）
    if (currentChatId === chatId && Array.isArray(currentMessages) && currentMessages.length > 0) {
        if (actionId) {
            const marker = `sql_action_id:${actionId}`;
            const idx = currentMessages.findIndex(m => m.role === 'assistant' && typeof m.content === 'string' && m.content.includes(marker));
            if (idx !== -1 && currentMessages[idx]) {
                currentMessages[idx].content = content;
            }
        } else {
            // 回退：更新最后一条 assistant
            for (let i = currentMessages.length - 1; i >= 0; i--) {
                if (currentMessages[i] && currentMessages[i].role === 'assistant') {
                    currentMessages[i].content = content;
                    break;
                }
            }
        }
    }

    const chat = await ChatStorage.getChat(chatId);
    if (!chat) return;

    let targetIndex = -1;
    if (actionId) {
        const marker = `sql_action_id:${actionId}`;
        targetIndex = chat.messages.findIndex(m => m.role === 'assistant' && typeof m.content === 'string' && m.content.includes(marker));
    }
    if (targetIndex === -1) targetIndex = chat.messages.length - 1;

    if (chat.messages[targetIndex] && chat.messages[targetIndex].role === 'assistant') {
        chat.messages[targetIndex].content = content;
        await ChatStorage.saveChat(chat);
    }
}

async function callChatModelOnce(modelConfig, messages, { temperature, max_tokens }, signal) {
    if (modelConfig.provider === 'gemini') {
        return await window.electronAPI.geminiChat(messages, {
            model: modelConfig.model,
            temperature,
            max_tokens
        });
    }

    if (modelConfig.provider === 'zhipu') {
        return await window.electronAPI.zhipuChat(messages, {
            model: modelConfig.model,
            temperature,
            max_tokens
        });
    }

    const response = await fetch(modelConfig.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: modelConfig.model,
            messages,
            stream: false,
            temperature,
            max_tokens
        }),
        signal
    });

    if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
    }

    const result = await response.json();
    return result.choices[0].message.content;
}

async function attemptFixSql({ modelConfig, question, ragPrompt, failedSql, mysqlError, fixSystemPrompt, signal }) {
    const fixPrompt = [
        `用户问题：${question}`,
        '',
        '下面这条 MySQL SQL 执行失败，请你基于错误信息修复 SQL，并确保可执行。',
        '',
        '原 SQL：',
        '```sql',
        failedSql,
        '```',
        '',
        'MySQL 报错：',
        '```',
        mysqlError,
        '```',
        '',
        '重要要求：',
        '1. 只能输出一条 SQL（单语句），并用三个反引号包围：',
        '```sql',
        'SELECT ...',
        '```',
        '2. 只允许 SELECT / INSERT / UPDATE，禁止 DELETE / DROP / ALTER / CREATE 等高危操作',
        '3. UPDATE 必须带 WHERE',
        '4. 不要输出解释文字'
    ].join('\n');

    const messages = [];
    const fixSp = fixSystemPrompt && String(fixSystemPrompt).trim() ? String(fixSystemPrompt) : '你是一个专业的 MySQL SQL 修复助手。';
    messages.push({ role: 'system', content: fixSp });
    messages.push({ role: 'user', content: fixPrompt + (ragPrompt || '') });

    const content = await callChatModelOnce(modelConfig, messages, { temperature: 0.2, max_tokens: 3000 }, signal);
    const extracted = extractSqlFromModelResponse(content);
    if (!extracted) return null;

    const normalized = normalizeSql(extracted);
    const sqlType = classifySqlType(normalized);
    const safety = validateSqlSafety(normalized, sqlType);
    if (!safety.ok) return null;

    if (sqlType === 'select') {
        return constrainSelectSql(normalized).sql;
    }
    return normalized;
}

async function executeSqlWithAutoFix({ sql, sqlType, message, ragPrompt, modelConfig, fixSystemPrompt, signal, onStatus }) {
    let currentSql = sql;
    let lastError = null;

    const maxAttempts = sqlType === 'select' ? 3 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        if (attempt > 1 && typeof onStatus === 'function') {
            onStatus('SQL 执行失败，正在尝试自动修复并重试...');
        }

        const result = await window.electronAPI.executeQuery(currentSql);
        if (result && result.success) {
            return { sqlUsed: currentSql, queryResult: result };
        }

        lastError = (result && result.error) ? result.error : '未知错误';
        if (attempt >= maxAttempts) break;

        const fixed = await attemptFixSql({
            modelConfig,
            question: message,
            ragPrompt,
            failedSql: currentSql,
            mysqlError: lastError,
            fixSystemPrompt,
            signal
        });

        if (!fixed) break;
        // 即便模型返回同一条 SQL，也允许继续一次（有些情况下错误为临时/上下文差异）
        currentSql = fixed;
    }

    const err = new Error(lastError || 'SQL 执行失败');
    err.sql = currentSql;
    throw err;
}

async function handleSmartQueryMode(message, chatIdAtStart, messageDiv, options = {}) {
    const messageText = messageDiv.querySelector('.message-text');
    const messageContent = messageDiv.querySelector('.message-text-content');
    const loadingIndicator = messageDiv.querySelector('.loading-indicator');

    const idxFromDataset = messageDiv ? Number(messageDiv.dataset.messageIndex) : NaN;
    const assistantMessageIndex = Number.isFinite(options.assistantMessageIndex)
        ? options.assistantMessageIndex
        : (Number.isFinite(idxFromDataset) ? idxFromDataset : (currentMessages.length - 1));

    const getTargetAssistantMessage = () => {
        const candidate = currentMessages[assistantMessageIndex];
        if (candidate && candidate.role === 'assistant') return candidate;
        const fallback = currentMessages[currentMessages.length - 1];
        return (fallback && fallback.role === 'assistant') ? fallback : candidate;
    };
    
    try {
        // 第一步：让 AI 生成 SQL 查询
        // console.log('=== Text2SQL: 开始生成 SQL 查询 ===');
        
        // 显示 SQL 生成状态
        messageContent.innerHTML = `
            <div class="sql-generation-status">
                <div class="status-icon">
                    <svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                        <path d="M12 8v4l2 2"/>
                    </svg>
                </div>
                <span>正在分析您的问题并生成 SQL 查询...</span>
            </div>
        `;
        loadingIndicator.style.display = 'none';
        
        // 单轮无上下文：不引入上一轮问答信息
        const contextInfo = '';

            const actionId = generateSqlActionId();

            // Agent 为中心：Text2SQL 的系统提示词与 KB 由 Agent.text2sql 决定
            if (window.AgentManager && typeof window.AgentManager.init === 'function') {
                try { await window.AgentManager.init(); } catch { /* ignore */ }
            }

            let agentId = (chatIdAtStart === currentChatId)
                ? (currentChatAgentId || 'default')
                : 'default';
            if (agentId === 'default') {
                try {
                    const chat = await ChatStorage.getChat(chatIdAtStart);
                    agentId = chat?.agentId || 'default';
                } catch { /* ignore */ }
            }

            const agentConfig = (window.AgentManager && typeof window.AgentManager.getEffectiveConfig === 'function')
                ? window.AgentManager.getEffectiveConfig(agentId)
                : null;

            const dbRagPrompt = window.dbManager ? window.dbManager.getAugmentationPromptForQuery(message) : '';
            const kbRagPrompt = (agentConfig?.text2sql ? (agentConfig.text2sql.useKb !== false) : true) && window.AgentManager && typeof window.AgentManager.buildKbContext === 'function'
                ? String(window.AgentManager.buildKbContext(agentId, message) || '')
                : '';

            const ragPrompt = `${dbRagPrompt || ''}${kbRagPrompt || ''}`;
        
        // 构建生成 SQL 的提示词
        const sqlGenerationPrompt = `${message}${contextInfo}

        请根据用户的问题生成一条 MySQL SQL 语句（可用于查询或写入）。

重要要求：
1. 只返回 SQL 语句，用三个反引号包围，如：
\`\`\`sql
        SELECT * FROM users LIMIT 10;
\`\`\`

        2. 只能输出一条 SQL（单语句），不要输出多语句
        3. 只允许 SELECT / INSERT / UPDATE，禁止 DELETE / DROP / ALTER / CREATE 等高危操作
        4. UPDATE 必须带 WHERE 条件
        5. 如果问题不明确或需要更多信息，请说明原因，不要生成 SQL
        6. 对于可能返回大量数据的 SELECT，请添加合理的 LIMIT 限制`;
        
        // 获取模型配置
        const modelConfig = window.settingsManager ? 
            window.settingsManager.getCurrentModelConfig() : 
            { apiUrl: API_URL, model: 'local-model' };
        
        // 生成 SQL
        let sqlContent;
        const sqlSystemPrompt = agentConfig?.text2sql?.sqlSystemPrompt ? String(agentConfig.text2sql.sqlSystemPrompt) : '';
        const fixSystemPrompt = agentConfig?.text2sql?.fixSystemPrompt ? String(agentConfig.text2sql.fixSystemPrompt) : '';
        const analysisSystemPrompt = agentConfig?.text2sql?.analysisSystemPrompt ? String(agentConfig.text2sql.analysisSystemPrompt) : '';

        const sqlMessages = [];
        sqlMessages.push({
            role: 'system',
            content: sqlSystemPrompt.trim() ? sqlSystemPrompt : '你是一个专业的数据库查询助手，精通MySQL语法。'
        });
        sqlMessages.push({ role: 'user', content: sqlGenerationPrompt + ragPrompt });
        
        if (modelConfig.provider === 'gemini' || modelConfig.provider === 'zhipu') {
            // 使用 Gemini API
            const geminiOptions = {
                model: modelConfig.model,
                temperature: 0.3, // 降低温度以获得更精确的 SQL
                max_tokens: 6000,
            };
            
            sqlContent = modelConfig.provider === 'zhipu'
                ? await window.electronAPI.zhipuChat(sqlMessages, geminiOptions)
                : await window.electronAPI.geminiChat(sqlMessages, geminiOptions);
        } else {
            // 使用本地 LLM API
            const sqlResponse = await fetch(modelConfig.apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: modelConfig.model,
                    messages: sqlMessages,
                    stream: false,
                    temperature: 0.3,
                    max_tokens: 6000
                }),
                signal: currentAbortController.signal
            });
            
            if (!sqlResponse.ok) {
                throw new Error(`HTTP error! status: ${sqlResponse.status}`);
            }
            
            const sqlResult = await sqlResponse.json();
            sqlContent = sqlResult.choices[0].message.content;
        }
        
        // console.log('=== AI 生成的 SQL 响应 ===', sqlContent);
        
        const extractedSql = extractSqlFromModelResponse(sqlContent);
        if (!extractedSql) {
            // 没有找到 SQL，可能是 AI 需要澄清问题
            messageContent.innerHTML = marked.parse(sqlContent);
            
            // 更新消息内容
            const assistantMessage = getTargetAssistantMessage();
            if (assistantMessage) {
                assistantMessage.content = `<!-- sql_action_id:${actionId} -->\n${sqlContent}`;
            }
            
            // 保存对话
            const chat = await ChatStorage.getChat(chatIdAtStart);
            if (chat) {
                // 只更新消息，保持其他字段不变
                await ChatStorage.saveChat({
                    ...chat,
                    messages: [...currentMessages],
                    title: currentMessages.length > 0 && currentMessages[0].role === 'user' 
                        ? (currentMessages[0].originalContent || currentMessages[0].content).substring(0, 50) + '...'
                        : chat.title
                });
            }
            
            return;
        }

        let sql = normalizeSql(extractedSql);
        const sqlType = classifySqlType(sql);
        const safety = validateSqlSafety(sql, sqlType);
        if (!safety.ok) {
            const warning = `生成的 SQL 不安全或不被允许：${safety.reason}`;
            messageContent.innerHTML = `${marked.parse(sqlContent)}<div class="sql-error-message">${marked.parse(warning)}</div>`;

            const assistantMessage = getTargetAssistantMessage();
            if (assistantMessage) {
                assistantMessage.content = `<!-- sql_action_id:${actionId} -->\n${sqlContent}\n\n${warning}`;
            }

            const chat = await ChatStorage.getChat(chatIdAtStart);
            if (chat) {
                await ChatStorage.saveChat({
                    ...chat,
                    messages: [...currentMessages],
                    title: currentMessages.length > 0 && currentMessages[0].role === 'user'
                        ? (currentMessages[0].originalContent || currentMessages[0].content).substring(0, 50) + '...'
                        : chat.title
                });
            }

            return;
        }

        let didAddLimit = false;
        if (sqlType === 'select') {
            const constrained = constrainSelectSql(sql);
            sql = constrained.sql;
            didAddLimit = constrained.didAddLimit;
        }
        
        // 显示生成的 SQL
        messageContent.innerHTML = `
            <div class="sql-execution-container">
                <div class="sql-display">
                    <div class="sql-header">
                        <span class="sql-label">生成的 SQL：</span>
                        <button class="copy-sql-btn" onclick="copyToClipboard(\`${sql.replace(/`/g, '\\`')}\`)">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                            </svg>
                            复制
                        </button>
                    </div>
                    <pre class="sql-code"><code class="language-sql">${hljs.highlight(sql, {language: 'sql'}).value}</code></pre>
                </div>
                <div class="sql-execution-status">
                    <div class="status-icon">
                        <svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                            <path d="M9 12l2 2 4-4"/>
                        </svg>
                    </div>
                    <span>${sqlType === 'select' ? '正在执行 SQL 查询...' : '此 SQL 将写入数据库，请点击“确认执行”后再执行'}</span>
                </div>
                ${didAddLimit ? '<div class="sql-error-message">已自动添加 LIMIT 200 以避免返回过多数据</div>' : ''}
                ${sqlType === 'select' ? '' : '<div class="sql-actions"><button class="copy-sql-btn confirm-sql-btn">确认执行</button></div>'}
            </div>
        `;
        
        // 更新执行状态
        const statusElement = messageContent.querySelector('.sql-execution-status');

        // INSERT/UPDATE：用户确认后才执行
        if (sqlType === 'insert' || sqlType === 'update') {
            const assistantMessage = getTargetAssistantMessage();
            if (assistantMessage) {
                assistantMessage.content = `### SQL 查询分析\n\n<!-- sql_action_id:${actionId} -->\n\n**生成的 SQL：**\n\`\`\`sql\n${sql}\n\`\`\`\n\n**状态：** 等待用户确认执行（${sqlType.toUpperCase()}）`;
            }

            // 先保存一份完整对话（包含“等待确认”状态）
            const chat = await ChatStorage.getChat(chatIdAtStart);
            if (chat) {
                await ChatStorage.saveChat({
                    ...chat,
                    messages: [...currentMessages],
                    title: currentMessages.length > 0 && currentMessages[0].role === 'user'
                        ? (currentMessages[0].originalContent || currentMessages[0].content).substring(0, 50) + '...'
                        : chat.title
                });
            }

            const confirmBtn = messageContent.querySelector('.confirm-sql-btn');
            if (confirmBtn) {
                confirmBtn.addEventListener('click', async () => {
                    confirmBtn.disabled = true;
                    if (statusElement) {
                        statusElement.innerHTML = `
                            <div class="status-icon">
                                <svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                    <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                                    <path d="M12 8v4l2 2"/>
                                </svg>
                            </div>
                            <span>正在执行写入 SQL...</span>
                        `;
                    }

                    try {
                        const execResult = await window.electronAPI.executeQuery(sql);
                        if (!execResult || !execResult.success) {
                            throw new Error(execResult?.error || 'SQL 执行失败');
                        }

                        const ok = execResult.ok || {};
                        const okSummary = `影响行数: ${ok.affectedRows ?? 0}`
                            + (ok.insertId ? `，insertId: ${ok.insertId}` : '')
                            + (ok.changedRows !== undefined ? `，changedRows: ${ok.changedRows}` : '');

                        if (statusElement) {
                            statusElement.innerHTML = `
                                <div class="status-icon success">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <polyline points="20 6 9 17 4 12"></polyline>
                                    </svg>
                                </div>
                                <span class="success-text">执行成功（${okSummary}）</span>
                            `;
                        }

                        await saveAssistantContentForChat({
                            chatId: chatIdAtStart,
                            actionId,
                            content: `### SQL 查询分析\n\n<!-- sql_action_id:${actionId} -->\n\n**生成的 SQL：**\n\`\`\`sql\n${sql}\n\`\`\`\n\n**执行结果：** ${okSummary}`
                        });
                    } catch (e) {
                        if (statusElement) {
                            statusElement.innerHTML = `
                                <div class="status-icon error">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                                        <circle cx="12" cy="12" r="10"></circle>
                                        <line x1="12" y1="8" x2="12" y2="12"></line>
                                        <line x1="12" y1="16" x2="12.01" y2="16"></line>
                                    </svg>
                                </div>
                                <span class="error-text">SQL 执行失败: ${e.message}</span>
                            `;
                        }

                        await saveAssistantContentForChat({
                            chatId: chatIdAtStart,
                            actionId,
                            content: `### SQL 查询分析\n\n<!-- sql_action_id:${actionId} -->\n\n**生成的 SQL：**\n\`\`\`sql\n${sql}\n\`\`\`\n\n**执行失败：**\n\`\`\`\n${e.message}\n\`\`\``
                        });
                    }
                });
            }

            return;
        }

        // 第二步：执行 SQL 查询（SELECT：自动修复重试）
        let queryResult;
        let sqlUsed = sql;
        try {
            const exec = await executeSqlWithAutoFix({
                sql,
                sqlType,
                message,
                ragPrompt,
                modelConfig,
                fixSystemPrompt,
                signal: currentAbortController.signal,
                onStatus: (text) => {
                    const span = statusElement ? statusElement.querySelector('span') : null;
                    if (span) span.textContent = text;
                }
            });
            sqlUsed = exec.sqlUsed;
            queryResult = exec.queryResult;
        } catch (error) {
            const queryError = error?.message || 'SQL 执行失败';
            if (statusElement) {
                statusElement.innerHTML = `
                    <div class="status-icon error">
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <circle cx="12" cy="12" r="10"></circle>
                            <line x1="12" y1="8" x2="12" y2="12"></line>
                            <line x1="12" y1="16" x2="12.01" y2="16"></line>
                        </svg>
                    </div>
                    <span class="error-text">SQL 执行失败: ${queryError}</span>
                `;
            }

            const errorMessage = `SQL 查询执行失败：\n\n\`\`\`\n${queryError}\n\`\`\`\n\n请检查查询语句是否正确。`;
            messageContent.innerHTML += `<div class="sql-error-message">${marked.parse(errorMessage)}</div>`;

            const assistantMessage = getTargetAssistantMessage();
            if (assistantMessage) {
                assistantMessage.content = `### SQL 查询分析\n\n<!-- sql_action_id:${actionId} -->\n\n**生成的查询：**\n\`\`\`sql\n${sqlUsed}\n\`\`\`\n\n${errorMessage}`;
            }

            const chat = await ChatStorage.getChat(chatIdAtStart);
            if (chat) {
                await ChatStorage.saveChat({
                    ...chat,
                    messages: [...currentMessages],
                    title: currentMessages.length > 0 && currentMessages[0].role === 'user'
                        ? (currentMessages[0].originalContent || currentMessages[0].content).substring(0, 50) + '...'
                        : chat.title
                });
            }
            return;
        }

        // 如果自动修复后 SQL 变化了，同步更新展示与复制按钮
        if (sqlUsed && sqlUsed !== sql) {
            sql = sqlUsed;
            const codeEl = messageContent.querySelector('.sql-code code');
            if (codeEl) {
                codeEl.innerHTML = hljs.highlight(sql, { language: 'sql' }).value;
            }
            const copyBtn = messageContent.querySelector('.copy-sql-btn');
            if (copyBtn) {
                copyBtn.setAttribute('onclick', `copyToClipboard(\`${sql.replace(/`/g, '\\`')}\`)`);
            }
        }

        // SQL 执行成功
        const resultRows = Array.isArray(queryResult.rows) ? queryResult.rows : [];
        const rowCount = resultRows.length;
        statusElement.innerHTML = `
            <div class="status-icon success">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
            </div>
            <span class="success-text">查询成功，返回 ${rowCount} 条记录</span>
        `;
        
        // 第三步：让 AI 分析结果并生成回答
        // console.log('=== Text2SQL: 分析查询结果 ===');
        
        // 构建结果分析提示词
        let resultData = '';
        if (rowCount > 0) {
            // 将结果转换为表格格式
            const columns = Object.keys(resultRows[0]);
            resultData = columns.join(' | ') + '\n';
            resultData += columns.map(() => '---').join(' | ') + '\n';
            
            resultRows.forEach(row => {
                resultData += columns.map(col => {
                    const value = row[col];
                    if (value === null) return 'NULL';
                    if (typeof value === 'string' && value.length > 50) {
                        return value.substring(0, 47) + '...';
                    }
                    return String(value);
                }).join(' | ') + '\n';
            });
        }
        
        // 获取分析的上下文（与SQL生成时相同的逻辑）
        let analysisContextInfo = '';
        if (currentMessages.length >= 3) {  // 至少需要3条消息（之前的用户+助手+当前用户）
            // 获取上一轮对话
            for (let i = currentMessages.length - 3; i >= 0; i--) {
                if (currentMessages[i].role === 'user' && currentMessages[i].originalContent) {
                    const prevUserMsg = currentMessages[i];
                    // 查找对应的助手回复
                    if (i + 1 < currentMessages.length && currentMessages[i + 1].role === 'assistant') {
                        const prevAssistantMsg = currentMessages[i + 1];
                        if (prevAssistantMsg.content.includes('SQL 查询分析')) {
                            analysisContextInfo = `\n参考上下文：\n上一个问题：${prevUserMsg.originalContent}\n（注意：当前问题可能与上一个问题相关，请在回答时考虑上下文）\n`;
                            break;
                        }
                    }
                }
            }
        }
        
        const analysisPrompt = `用户问题：${message}
${analysisContextInfo}
执行的 SQL 查询：
\`\`\`sql
${sql}
\`\`\`

查询结果（${rowCount} 条记录）：
${rowCount > 0 ? '```\n' + resultData + '```' : '查询未返回任何数据'}

请根据查询结果，用自然语言回答用户的问题。要求：
1. 直接回答问题，不要提及 SQL 查询过程
2. 如果数据量大，进行适当的总结和分析
3. 使用友好、易懂的语言
4. 如果结果为空，解释可能的原因
5. 如果数据适合可视化展示（如趋势、对比、分布等），请生成一个 Chart.js 配置的图表，格式如下：
\`\`\`chart
{
  "type": "bar|line|pie|doughnut|radar|polarArea",
  "data": {
    "labels": ["标签1", "标签2", ...],
    "datasets": [{
      "label": "数据集名称",
      "data": [数值1, 数值2, ...],
      "backgroundColor": "颜色或颜色数组",
      "borderColor": "边框颜色"
    }]
  },
  "options": {
    "title": {
      "display": true,
      "text": "图表标题"
    }
  }
}
\`\`\`
注意：只在数据适合可视化时才生成图表配置`;
        
        // 显示分析状态
        const analysisStatusDiv = document.createElement('div');
        analysisStatusDiv.className = 'result-analysis-status';
        analysisStatusDiv.innerHTML = `
            <div class="status-icon">
                <svg class="spin" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/>
                    <path d="M12 2v4m0 12v4m10-10h-4M6 12H2"/>
                </svg>
            </div>
            <span>正在分析查询结果...</span>
        `;
        messageContent.appendChild(analysisStatusDiv);
        
        // 发送分析请求
        let analysisReader;
        const analysisMessages = [];
        analysisMessages.push({
            role: 'system',
            content: analysisSystemPrompt && analysisSystemPrompt.trim() ? analysisSystemPrompt : '你是一个数据分析助手。'
        });
        analysisMessages.push({ role: 'user', content: analysisPrompt });
        
        if (modelConfig.provider === 'gemini' || modelConfig.provider === 'zhipu') {
            // 使用 Gemini API
            const geminiOptions = {
                model: modelConfig.model,
                temperature: 0.7,
                max_tokens: 6000,
                stream: true,
            };
            
            const chunks = modelConfig.provider === 'zhipu'
                ? await window.electronAPI.zhipuChatStream(analysisMessages, geminiOptions)
                : await window.electronAPI.geminiChatStream(analysisMessages, geminiOptions);
            
            // 创建模拟的 reader
            let chunkIndex = 0;
            analysisReader = {
                read: async () => {
                    if (chunkIndex < chunks.length) {
                        const chunk = chunks[chunkIndex++];
                        return { done: false, value: new TextEncoder().encode(chunk) };
                    }
                    return { done: true };
                }
            };
        } else {
            // 使用本地 LLM API
            const analysisResponse = await fetch(modelConfig.apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: modelConfig.model,
                    messages: analysisMessages,
                    stream: true,
                    temperature: 0.7,
                    max_tokens: 6000
                }),
                signal: currentAbortController.signal
            });
            
            if (!analysisResponse.ok) {
                throw new Error(`HTTP error! status: ${analysisResponse.status}`);
            }
            
            analysisReader = analysisResponse.body.getReader();
        }
        
        // 延迟一点时间确保加载动画可见
        await new Promise(resolve => setTimeout(resolve, 100));
        
        // 添加最终回答容器
        const finalAnswerDiv = document.createElement('div');
        finalAnswerDiv.className = 'final-answer';
        finalAnswerDiv.innerHTML = '<div class="answer-content"></div>';
        messageContent.appendChild(finalAnswerDiv);
        
        const answerContent = finalAnswerDiv.querySelector('.answer-content');
        
        // 处理流式响应
        const decoder = new TextDecoder();
        let buffer = '';
        let analysisContent = '';
        
        // 思考标签状态管理
        let hasThinkTag = false;
        let thinkingStartTime = null;
        let thinkingElement = null;
        let isInThinking = false;
        
        while (true) {
            const { done, value } = await analysisReader.read();
            if (done) break;
            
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
                            analysisContent += content;
                            
                            // 检测思考标签开始
                            if (!hasThinkTag && (analysisContent.includes('<think>') || analysisContent.includes('<thinking>'))) {
                                hasThinkTag = true;
                                isInThinking = true;
                                thinkingStartTime = Date.now();
                                
                                // 清除分析状态
                                const analysisStatus = messageContent.querySelector('.result-analysis-status');
                                if (analysisStatus) {
                                    analysisStatus.remove();
                                }
                                
                                // 清空最终回答容器，准备显示思考内容
                                answerContent.innerHTML = '';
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
                                answerContent.appendChild(thinkingElement);
                            }
                            
                            // 实时更新思考内容
                            if (hasThinkTag && isInThinking && thinkingElement) {
                                const thinkTagPattern = /<(?:think|thinking)>([\s\S]*?)$/;
                                const currentMatch = analysisContent.match(thinkTagPattern);
                                if (currentMatch) {
                                    const currentThinkingContent = currentMatch[1];
                                    const contentDiv = thinkingElement.querySelector('.thinking-content');
                                    if (contentDiv) {
                                        contentDiv.innerHTML = marked.parse(currentThinkingContent);
                                    }
                                }
                            }
                            
                            // 检测思考标签结束
                            if (isInThinking && (analysisContent.includes('</think>') || analysisContent.includes('</thinking>'))) {
                                isInThinking = false;
                                
                                // 更新思考状态为完成
                                const duration = ((Date.now() - thinkingStartTime) / 1000).toFixed(1);
                                
                                // 在内容中嵌入计时信息
                                const thinkEndTag = analysisContent.includes('</think>') ? '</think>' : '</thinking>';
                                const insertPos = analysisContent.indexOf(thinkEndTag);
                                if (insertPos !== -1) {
                                    analysisContent = 
                                        analysisContent.slice(0, insertPos) +
                                        `<!-- duration: ${duration}s -->` +
                                        analysisContent.slice(insertPos);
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
                                answerContent.appendChild(resultDiv);
                            }
                            
                            // 显示结果内容（思考结束后）
                            if (hasThinkTag && !isInThinking) {
                                const thinkEndMatch = analysisContent.match(/<\/(?:think|thinking)>/);
                                if (thinkEndMatch) {
                                    const thinkEnd = analysisContent.indexOf(thinkEndMatch[0]);
                                    const resultContent = analysisContent.substring(thinkEnd + thinkEndMatch[0].length);
                                    const resultDiv = answerContent.querySelector('.message-result');
                                    if (resultDiv) {
                                        const chartProcessedContent = renderChartFromContent(resultContent, answerContent);
                                        resultDiv.innerHTML = marked.parse(chartProcessedContent);
                                    }
                                }
                            }
                            
                            // 如果没有思考标签，直接显示内容
                            if (!hasThinkTag) {
                                // 首次收到内容时清除分析状态
                                if (analysisContent.trim() && messageContent.querySelector('.result-analysis-status')) {
                                    const analysisStatus = messageContent.querySelector('.result-analysis-status');
                                    if (analysisStatus) {
                                        analysisStatus.remove();
                                    }
                                }
                                const chartProcessedContent = renderChartFromContent(analysisContent, answerContent);
                                answerContent.innerHTML = marked.parse(chartProcessedContent);
                            }
                        }
                    } catch (e) {
                        // console.error('解析响应失败:', e);
                    }
                }
            }
        }
        
        // 保存完整的对话内容
        const assistantMessage = getTargetAssistantMessage();
        if (assistantMessage) {
            assistantMessage.content = `### SQL 查询分析\n\n**生成的查询：**\n\`\`\`sql\n${sql}\n\`\`\`\n\n**查询结果：** ${rowCount} 条记录\n\n**分析结果：**\n\n${analysisContent}`;
        }
        
        // 保存对话
        const chat = await ChatStorage.getChat(chatIdAtStart);
        if (chat) {
            chat.messages = [...currentMessages];
            await ChatStorage.saveChat(chat);
        }
        
    } catch (error) {
        // console.error('Text2SQL 处理失败:', error);
        
        if (error.name === 'AbortError') {
            // console.log('请求被取消');
            return;
        }
        
        // 显示错误信息
        messageContent.innerHTML = `
            <div class="error-message">
                <div class="error-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" y1="8" x2="12" y2="12"></line>
                        <line x1="12" y1="16" x2="12.01" y2="16"></line>
                    </svg>
                </div>
                <div class="error-content">
                    <strong>处理失败</strong>
                    <p>${error.message}</p>
                </div>
            </div>
        `;
        
        // 更新消息
        const assistantMessage = getTargetAssistantMessage();
        if (assistantMessage) {
            assistantMessage.content = `处理失败: ${error.message}`;
        }
        
        // 保存对话
        const chat = await ChatStorage.getChat(chatIdAtStart);
        if (chat) {
            chat.messages = [...currentMessages];
            await ChatStorage.saveChat(chat);
        }
    }
}

// 复制到剪贴板函数
function copyToClipboard(text) {
    navigator.clipboard.writeText(text).then(() => {
        showToast('SQL 已复制到剪贴板', 'info');
    }).catch(err => {
        // console.error('复制失败:', err);
        showToast('复制失败', 'warning');
    });
}

document.addEventListener('DOMContentLoaded', async () => {
    await init();
});