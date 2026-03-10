// 设置管理器
class SettingsManager {
    constructor() {
        this.settings = {
            darkMode: true,
            models: {
                local: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions'
                }
            }
        };
        this.init();
    }

    async init() {
        await this.loadSettings();
        await this.migrateSettings();
        this.applySettings();
        this.bindEvents();
    }

    // 从文件加载设置
    async loadSettings() {
        try {
            const savedSettings = await window.electronAPI.loadSettings();
            if (savedSettings) {
                this.settings = {
                    ...this.settings,
                    ...savedSettings,
                    models: {
                        ...this.settings.models,
                        ...(savedSettings.models || {}),
                        local: {
                            ...this.settings.models.local,
                            ...((savedSettings.models && savedSettings.models.local) || {})
                        }
                    }
                };
            }
        } catch (e) {
            console.error('Failed to load settings:', e);
        }
    }

    // 保存设置到文件
    async saveSettings() {
        try {
            await window.electronAPI.saveSettings(this.settings);
        } catch (e) {
            console.error('Failed to save settings:', e);
        }
    }

    // 迁移旧设置，只保留本地 LLM 配置
    async migrateSettings() {
        const savedLocalApiUrl = this.settings?.models?.local?.apiUrl;
        this.settings = {
            darkMode: !!this.settings.darkMode,
            models: {
                local: {
                    apiUrl: typeof savedLocalApiUrl === 'string' && savedLocalApiUrl.trim()
                        ? savedLocalApiUrl.trim()
                        : 'http://127.0.0.1:5000/v1/chat/completions'
                }
            }
        };

        await this.saveSettings();
    }

    // 应用设置
    applySettings() {
        this.applyDarkMode(this.settings.darkMode);

        const localApiUrl = document.getElementById('localApiUrl');
        if (localApiUrl) {
            localApiUrl.value = this.settings.models.local.apiUrl;
        }

        this.updateProviderVisibility();
    }

    // 应用深色模式
    applyDarkMode(isDark) {
        if (isDark) {
            document.body.classList.remove('light-mode');
        } else {
            document.body.classList.add('light-mode');
        }

        const darkModeToggle = document.getElementById('darkModeToggle');
        if (darkModeToggle) {
            darkModeToggle.checked = isDark;
        }
    }

    // 更新模型配置区域可见性
    updateProviderVisibility() {
        const localSettings = document.querySelector('.local-settings');
        if (localSettings) {
            localSettings.style.display = 'block';
        }
        this.checkLocalStatus();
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

        if (settingsModal) {
            settingsModal.addEventListener('click', (e) => {
                if (e.target === settingsModal) {
                    this.closeSettingsModal();
                }
            });
        }

        const darkModeToggle = document.getElementById('darkModeToggle');
        if (darkModeToggle) {
            darkModeToggle.addEventListener('change', (e) => {
                this.settings.darkMode = e.target.checked;
                this.applyDarkMode(this.settings.darkMode);
                this.saveSettings();

                const mode = this.settings.darkMode ? '深色' : '浅色';
                showToast(`已切换到${mode}模式`, 'info');
            });
        }

        const localApiUrl = document.getElementById('localApiUrl');
        if (localApiUrl) {
            localApiUrl.addEventListener('input', (e) => {
                this.settings.models.local.apiUrl = e.target.value;
                this.saveSettings();
                this.checkLocalStatus();
            });
        }

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                const modal = document.getElementById('settingsModalOverlay');
                if (modal && modal.classList.contains('active')) {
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
            this.updateProviderVisibility();

            try {
                document.dispatchEvent(new CustomEvent('settings-modal-opened'));
            } catch (e) {
                // ignore
            }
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
        return {
            ...this.settings,
            models: {
                ...this.settings.models,
                local: { ...this.settings.models.local }
            }
        };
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
            models: {
                local: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions'
                }
            }
        };
        this.saveSettings();
        this.applySettings();
        showToast('设置已重置为默认值', 'info');
    }

    // 获取当前模型配置
    getCurrentModelConfig() {
        return {
            provider: 'local',
            apiUrl: this.settings.models.local.apiUrl,
            model: 'local-model'
        };
    }

    // 获取特定模式的模型配置
    getModelConfig(mode) {
        return this.settings.models[mode];
    }

    // 更新模型配置
    updateModelConfig(mode, config) {
        if (mode === 'local' && this.settings.models.local) {
            Object.assign(this.settings.models.local, config);
            this.saveSettings();
            return true;
        }
        return false;
    }

    // 判断是否使用Text2SQL模式
    isSmartQueryMode() {
        return true;
    }
}

// 全局设置管理器实例
let settingsManager = null;

// 初始化设置管理器
document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
        settingsManager = new SettingsManager();
        window.settingsManager = settingsManager;
    }, 100);
});

// 导出给其他模块使用
if (typeof module !== 'undefined' && module.exports) {
    module.exports = SettingsManager;
}
