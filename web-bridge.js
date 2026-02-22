(function initWebBridge() {
    if (typeof window === 'undefined') return;
    if (window.electronAPI) return;

    document.documentElement.classList.add('web-mode');

    const redirectToLogin = () => {
        if (window.location.pathname !== '/login') {
            window.location.href = '/login';
        }
    };

    async function request(path, options = {}) {
        const response = await fetch(path, {
            credentials: 'include',
            headers: {
                'Content-Type': 'application/json',
                ...(options.headers || {})
            },
            ...options
        });

        if (response.status === 401) {
            redirectToLogin();
            throw new Error('Unauthorized');
        }

        const contentType = response.headers.get('content-type') || '';
        const isJson = contentType.includes('application/json');
        const data = isJson ? await response.json() : await response.text();

        if (!response.ok) {
            if (data && typeof data === 'object' && data.error) {
                throw new Error(data.error);
            }
            throw new Error(`HTTP ${response.status}`);
        }

        return data;
    }

    const noop = () => {};

    window.electronAPI = {
        onNewChat: noop,
        onExportChat: noop,
        onWindowFocused: noop,
        onWindowBlurred: noop,
        onWindowRestored: noop,
        removeAllListeners: noop,

        minimizeWindow: async () => true,
        maximizeWindow: async () => true,
        closeWindow: async () => true,

        testDBConnection: async (connectionData) => request('/api/db/test-connection', {
            method: 'POST',
            body: JSON.stringify(connectionData || {})
        }),
        connectDB: async (connectionData) => request('/api/db/connect', {
            method: 'POST',
            body: JSON.stringify(connectionData || {})
        }),
        getDBSchema: async () => request('/api/db/schema'),
        disconnectDB: async () => request('/api/db/disconnect', { method: 'POST' }),
        executeQuery: async (query) => request('/api/db/execute-query', {
            method: 'POST',
            body: JSON.stringify({ query })
        }),
        getDBSchemaOnly: async () => request('/api/db/schema-only'),
        getDBSampleData: async (limit) => request(`/api/db/sample-data?limit=${encodeURIComponent(limit || 5)}`),
        getDBDefaults: async () => request('/api/config/db-defaults'),

        geminiChat: async (messages, options) => {
            const result = await request('/api/gemini/chat', {
                method: 'POST',
                body: JSON.stringify({ messages, options })
            });
            if (!result.success) throw new Error(result.error || 'Gemini request failed');
            return result.content;
        },
        geminiChatStream: async (messages, options) => {
            const result = await request('/api/gemini/chat-stream', {
                method: 'POST',
                body: JSON.stringify({ messages, options })
            });
            if (!result.success) throw new Error(result.error || 'Gemini stream request failed');
            return result.chunks || [];
        },
        checkGemini: async () => {
            const result = await request('/api/gemini/check');
            return !!result.initialized;
        },
        updateGeminiKey: async (apiKey) => {
            const result = await request('/api/gemini/update-key', {
                method: 'POST',
                body: JSON.stringify({ apiKey })
            });
            return !!result.initialized;
        },

        zhipuChat: async (messages, options) => {
            const result = await request('/api/zhipu/chat', {
                method: 'POST',
                body: JSON.stringify({ messages, options })
            });
            if (!result.success) throw new Error(result.error || 'Zhipu request failed');
            return result.content;
        },
        zhipuChatStream: async (messages, options) => {
            const result = await request('/api/zhipu/chat-stream', {
                method: 'POST',
                body: JSON.stringify({ messages, options })
            });
            if (!result.success) throw new Error(result.error || 'Zhipu stream request failed');
            return result.chunks || [];
        },
        checkZhipu: async () => {
            const result = await request('/api/zhipu/check');
            return !!result.initialized;
        },
        updateZhipuKey: async (apiKey) => {
            const result = await request('/api/zhipu/update-key', {
                method: 'POST',
                body: JSON.stringify({ apiKey })
            });
            return !!result.initialized;
        },

        getAllChats: async () => request('/api/storage/chats'),
        getChat: async (chatId) => request(`/api/storage/chats/${encodeURIComponent(chatId)}`),
        saveChat: async (chatData) => request('/api/storage/chats', {
            method: 'PUT',
            body: JSON.stringify(chatData || {})
        }),
        deleteChat: async (chatId) => request(`/api/storage/chats/${encodeURIComponent(chatId)}`, {
            method: 'DELETE'
        }),
        clearAllChats: async () => request('/api/storage/chats', {
            method: 'DELETE'
        }),
        loadSettings: async () => request('/api/storage/settings'),
        saveSettings: async (settings) => request('/api/storage/settings', {
            method: 'PUT',
            body: JSON.stringify(settings || {})
        }),
        loadAgents: async () => request('/api/storage/agents'),
        saveAgents: async (agents) => request('/api/storage/agents', {
            method: 'PUT',
            body: JSON.stringify(agents || {})
        }),
        migrateStorage: async (type, data) => request('/api/storage/migrate', {
            method: 'POST',
            body: JSON.stringify({ type, data })
        })
    };
})();
