// 设置管理器
class SettingsManager {
    constructor() {
        this.settings = {
            darkMode: true,  // 默认深色模式
            queryMode: 'smart',  // 默认智能查询模式
            modelProvider: 'gemini',  // 默认使用 Gemini
            // 模型配置
            models: {
                // 本地 LLM 配置
                local: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions'
                },
                // 全量数据模式使用的模型
                full: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                },
                // 智能查询模式使用的模型（目前与全量模式相同）
                smart: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                },
                // Gemini 配置
                gemini: {
                    model: 'gemini-2.5-flash',  // 默认模型
                    apiKey: 'AIzaSyDCIJujjm2Q1fAWyJK7vXbbXWc3wKJXkG8'  // 默认测试API Key
                }
            }
        };
        this.init();
    }

    init() {
        // 加载保存的设置
        this.loadSettings();
        // 迁移旧设置
        this.migrateSettings();
        // 应用设置
        this.applySettings();
        // 绑定事件
        this.bindEvents();
    }

    // 从localStorage加载设置
    loadSettings() {
        const savedSettings = localStorage.getItem('appSettings');
        if (savedSettings) {
            try {
                const loaded = JSON.parse(savedSettings);
                // 合并加载的设置，确保新增的字段有默认值
                this.settings = {
                    ...this.settings,
                    ...loaded,
                    // 确保models字段存在
                    models: {
                        ...this.settings.models,
                        ...(loaded.models || {})
                    }
                };
            } catch (e) {
                console.error('Failed to load settings:', e);
            }
        }
    }

    // 保存设置到localStorage
    saveSettings() {
        try {
            localStorage.setItem('appSettings', JSON.stringify(this.settings));
        } catch (e) {
            console.error('Failed to save settings:', e);
        }
    }
    
    // 迁移旧设置
    migrateSettings() {
        // 如果没有本地配置，创建它
        if (!this.settings.models.local) {
            this.settings.models.local = {
                apiUrl: 'http://127.0.0.1:5000/v1/chat/completions'
            };
        }
        
        // 确保本地API URL同步到其他模式
        if (this.settings.models.local.apiUrl) {
            this.settings.models.full.apiUrl = this.settings.models.local.apiUrl;
            this.settings.models.smart.apiUrl = this.settings.models.local.apiUrl;
        }
        
        
        this.saveSettings();
    }

    // 应用设置
    applySettings() {
        // 应用深色模式
        this.applyDarkMode(this.settings.darkMode);

        // 应用查询模式
        const queryModeInputs = document.querySelectorAll('input[name="queryMode"]');
        queryModeInputs.forEach(input => {
            input.checked = input.value === this.settings.queryMode;
        });

        // 应用模型提供商
        const modelProviderInputs = document.querySelectorAll('input[name="modelProvider"]');
        modelProviderInputs.forEach(input => {
            input.checked = input.value === this.settings.modelProvider;
        });

        // 应用 Gemini 配置
        const geminiModel = document.getElementById('geminiModel');
        if (geminiModel) {
            geminiModel.value = this.settings.models.gemini.model;
        }
        
        const geminiApiKey = document.getElementById('geminiApiKey');
        if (geminiApiKey) {
            geminiApiKey.value = this.settings.models.gemini.apiKey || '';
        }



        // 应用本地 LLM 配置
        const localApiUrl = document.getElementById('localApiUrl');
        if (localApiUrl) {
            localApiUrl.value = this.settings.models.local.apiUrl;
        }
        
        // 根据模型提供商显示/隐藏相应的设置
        this.updateProviderVisibility();
    }

    // 应用深色模式
    applyDarkMode(isDark) {
        if (isDark) {
            document.body.classList.remove('light-mode');
        } else {
            document.body.classList.add('light-mode');
        }

        // 更新toggle状态
        const darkModeToggle = document.getElementById('darkModeToggle');
        if (darkModeToggle) {
            darkModeToggle.checked = isDark;
        }
    }

    // 更新提供商相关UI的可见性
    updateProviderVisibility() {
        const geminiSettings = document.querySelector('.gemini-settings');
        const localSettings = document.querySelector('.local-settings');

        if (this.settings.modelProvider === 'gemini') {
            if (geminiSettings) geminiSettings.style.display = 'block';
            if (localSettings) localSettings.style.display = 'none';
            this.updateGeminiApiKey();
        } else {
            if (geminiSettings) geminiSettings.style.display = 'none';
            if (localSettings) localSettings.style.display = 'block';
            this.checkLocalStatus();
        }
    }

    // 检查 Gemini API 状态
    async checkGeminiStatus() {
        const statusElement = document.getElementById('geminiStatus');
        if (!statusElement) return;

        try {
            const isInitialized = await window.electronAPI.checkGemini();
            if (isInitialized) {
                statusElement.textContent = 'API Key 已配置 ✓';
                statusElement.classList.add('success');
                statusElement.classList.remove('error');
            } else {
                statusElement.textContent = '请输入 API Key';
                statusElement.classList.add('error');
                statusElement.classList.remove('success');
            }
        } catch (error) {
            statusElement.textContent = '检查失败';
            statusElement.classList.add('error');
            statusElement.classList.remove('success');
        }
    }
    
    // 更新 Gemini API Key
    async updateGeminiApiKey() {
        const apiKey = this.settings.models.gemini.apiKey;
        if (!apiKey) {
            await this.checkGeminiStatus();
            return;
        }
        
        const statusElement = document.getElementById('geminiStatus');
        if (statusElement) {
            statusElement.textContent = '正在验证 API Key...';
            statusElement.classList.remove('success', 'error');
        }
        
        try {
            const isInitialized = await window.electronAPI.updateGeminiKey(apiKey);
            if (isInitialized) {
                if (statusElement) {
                    statusElement.textContent = 'API Key 已配置 ✓';
                    statusElement.classList.add('success');
                    statusElement.classList.remove('error');
                }
            } else {
                if (statusElement) {
                    statusElement.textContent = 'API Key 无效';
                    statusElement.classList.add('error');
                    statusElement.classList.remove('success');
                }
            }
        } catch (error) {
            if (statusElement) {
                statusElement.textContent = '验证失败';
                statusElement.classList.add('error');
                statusElement.classList.remove('success');
            }
        }
    }
    
    // 检查本地 LLM 状态
    async checkLocalStatus() {
        const statusElement = document.getElementById('localStatus');
        if (!statusElement) return;
        
        statusElement.textContent = '检查连接...';
        statusElement.classList.remove('success', 'error');
        
        try {
            const apiUrl = this.settings.models.local.apiUrl;
            if (!apiUrl) {
                statusElement.textContent = '请输入 API 地址';
                statusElement.classList.add('error');
                return;
            }
            
            // 尝试连接本地 API
            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: 'local-model',
                    messages: [{ role: 'user', content: 'test' }],
                    max_tokens: 1
                })
            });
            
            if (response.ok || response.status === 400) {
                // 200 OK 或 400 Bad Request 都表示服务器在运行
                statusElement.textContent = '已连接到服务器 ✓';
                statusElement.classList.add('success');
                statusElement.classList.remove('error');
            } else {
                statusElement.textContent = `连接失败 (${response.status})`;
                statusElement.classList.add('error');
                statusElement.classList.remove('success');
            }
        } catch (error) {
            statusElement.textContent = '无法连接到服务器';
            statusElement.classList.add('error');
            statusElement.classList.remove('success');
        }
    }


    // 绑定事件
    bindEvents() {
        // 设置按钮点击事件
        const settingsBtn = document.getElementById('settingsBtn');
        const settingsModal = document.getElementById('settingsModalOverlay');
        const settingsClose = document.getElementById('settingsModalClose');

        if (settingsBtn) {
            settingsBtn.addEventListener('click', () => {
                this.openSettingsModal();
            });
        }

        if (settingsClose) {
            settingsClose.addEventListener('click', () => {
                this.closeSettingsModal();
            });
        }

        // 点击模态框外部关闭
        if (settingsModal) {
            settingsModal.addEventListener('click', (e) => {
                if (e.target === settingsModal) {
                    this.closeSettingsModal();
                }
            });
        }

        // 深色模式切换
        const darkModeToggle = document.getElementById('darkModeToggle');
        if (darkModeToggle) {
            darkModeToggle.addEventListener('change', (e) => {
                this.settings.darkMode = e.target.checked;
                this.applyDarkMode(this.settings.darkMode);
                this.saveSettings();

                // 显示切换提示
                const mode = this.settings.darkMode ? '深色' : '浅色';
                showToast(`已切换到${mode}模式`, 'info');
            });
        }

        // 查询模式切换
        const queryModeInputs = document.querySelectorAll('input[name="queryMode"]');
        queryModeInputs.forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) {
                    const oldMode = this.settings.queryMode;
                    const newMode = e.target.value;

                    this.settings.queryMode = newMode;
                    this.saveSettings();

                    const modeName = newMode === 'full' ? '全量数据' : '智能查询';
                    showToast(`查询模式已切换为${modeName}模式`, 'info');

                    // 如果已连接数据库且模式发生变化，提醒用户需要重新连接
                    if (window.dbManager && window.dbManager.isConnected && oldMode !== newMode) {
                        showToast('模式已切换，请重新连接数据库以应用新模式', 'warning');
                    }
                }
            });
        });

        // 模型提供商切换
        const modelProviderInputs = document.querySelectorAll('input[name="modelProvider"]');
        modelProviderInputs.forEach(input => {
            input.addEventListener('change', (e) => {
                if (e.target.checked) {
                    this.settings.modelProvider = e.target.value;
                    this.saveSettings();
                    this.updateProviderVisibility();

                    const providerName = e.target.value === 'gemini' ? 'Gemini' : '本地LLM';
                    showToast(`已切换到 ${providerName}`, 'info');
                }
            });
        });

        
        // 本地 LLM 配置
        const localApiUrl = document.getElementById('localApiUrl');
        if (localApiUrl) {
            localApiUrl.addEventListener('input', (e) => {
                this.settings.models.local.apiUrl = e.target.value;
                this.settings.models.full.apiUrl = e.target.value;
                this.settings.models.smart.apiUrl = e.target.value;
                this.saveSettings();
                this.checkLocalStatus();
            });
        }
        
        // Gemini API Key 配置
        const geminiApiKey = document.getElementById('geminiApiKey');
        if (geminiApiKey) {
            geminiApiKey.addEventListener('input', (e) => {
                this.settings.models.gemini.apiKey = e.target.value;
                this.saveSettings();
                this.updateGeminiApiKey();
            });
        }


        // ESC键关闭设置
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const settingsModal = document.getElementById('settingsModalOverlay');
                if (settingsModal && settingsModal.classList.contains('active')) {
                    this.closeSettingsModal();
                }
            }
        });
    }

    // 打开设置模态框
    openSettingsModal() {
        const modal = document.getElementById('settingsModalOverlay');
        if (modal) {
            modal.classList.add('active');
            document.body.style.overflow = 'hidden';

            // 更新提供商可见性和 Gemini 状态
            this.updateProviderVisibility();
        }
    }

    // 关闭设置模态框
    closeSettingsModal() {
        const modal = document.getElementById('settingsModalOverlay');
        if (modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    }

    // 获取当前设置
    getSettings() {
        return { ...this.settings };
    }

    // 更新设置
    updateSetting(key, value) {
        if (this.settings.hasOwnProperty(key)) {
            this.settings[key] = value;
            this.saveSettings();
            this.applySettings();
            return true;
        }
        return false;
    }

    // 重置为默认设置
    resetToDefaults() {
        this.settings = {
            darkMode: true,
            queryMode: 'smart',
            models: {
                full: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                },
                smart: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                }
            }
        };
        this.saveSettings();
        this.applySettings();
        showToast('设置已重置为默认值', 'info');
    }

    // 获取当前查询模式的模型配置
    getCurrentModelConfig() {
        if (this.settings.modelProvider === 'gemini') {
            const config = {
                provider: 'gemini',
                ...this.settings.models.gemini
            };
            
            
            return config;
        } else {
            const mode = this.settings.queryMode;
            return {
                provider: 'local',
                apiUrl: this.settings.models.local.apiUrl,
                model: this.settings.models[mode].model
            };
        }
    }

    // 获取特定模式的模型配置
    getModelConfig(mode) {
        return this.settings.models[mode];
    }

    // 更新模型配置
    updateModelConfig(mode, config) {
        if (this.settings.models[mode]) {
            Object.assign(this.settings.models[mode], config);
            this.saveSettings();
            return true;
        }
        return false;
    }

    // 判断是否是智能查询模式
    isSmartQueryMode() {
        return this.settings.queryMode === 'smart';
    }
}

// 全局设置管理器实例
let settingsManager = null;

// 初始化设置管理器
document.addEventListener('DOMContentLoaded', () => {
    // 确保在所有DOM元素加载后初始化
    setTimeout(() => {
        settingsManager = new SettingsManager();
        window.settingsManager = settingsManager;
    }, 100);
});

// 导出给其他模块使用
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SettingsManager;
}