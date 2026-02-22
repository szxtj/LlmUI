// 设置管理器
class SettingsManager {
    constructor() {
        this.settings = {
            darkMode: true,  // 默认深色模式
            modelProvider: 'zhipu',  // 默认使用智谱 GLM
            // 模型配置
            models: {
                // 智谱 GLM 配置
                zhipu: {
                    model: 'glm-4.7-flash',
                    apiKey: ''
                }
            }
        };
        this.init();
    }

    async init() {
        // 加载保存的设置
        await this.loadSettings();
        // 迁移旧设置
        await this.migrateSettings();
        // 应用设置
        this.applySettings();
        // 绑定事件
        this.bindEvents();
    }

    // 从文件加载设置
    async loadSettings() {
        try {
            const savedSettings = await window.electronAPI.loadSettings();
            if (savedSettings) {
                // 合并加载的设置，确保新增的字段有默认值
                this.settings = {
                    ...this.settings,
                    ...savedSettings,
                    // 确保models字段存在
                    models: {
                        ...this.settings.models,
                        ...(savedSettings.models || {})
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
    
    // 迁移旧设置
    async migrateSettings() {
        // 确保 Zhipu 节点存在
        if (!this.settings.models.zhipu) {
            this.settings.models.zhipu = {
                model: 'glm-4.7-flash',
                apiKey: ''
            };
        }

        // 固定为智谱
        this.settings.modelProvider = 'zhipu';

        // 仅保留智谱配置
        this.settings.models = { zhipu: this.settings.models.zhipu };
        // 规范化设置结构：仅保留当前支持的顶层字段
        this.settings = {
            darkMode: !!this.settings.darkMode,
            modelProvider: this.settings.modelProvider,
            models: this.settings.models
        };

        await this.saveSettings();
    }

    // 应用设置
    applySettings() {
        // 应用深色模式
        this.applyDarkMode(this.settings.darkMode);


        // 固定模型提供商为 zhipu
        const modelProviderInputs = document.querySelectorAll('input[name="modelProvider"]');
        modelProviderInputs.forEach(input => {
            input.checked = input.value === 'zhipu';
            input.disabled = input.value !== 'zhipu';
        });

        const zhipuModel = document.getElementById('zhipuModel');
        if (zhipuModel) {
            zhipuModel.value = this.settings.models.zhipu.model || 'glm-4.7-flash';
        }

        const zhipuApiKey = document.getElementById('zhipuApiKey');
        if (zhipuApiKey) {
            zhipuApiKey.value = this.settings.models.zhipu.apiKey || '';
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
        const zhipuSettings = document.querySelector('.zhipu-settings');

        if (zhipuSettings) zhipuSettings.style.display = 'block';
        this.updateZhipuApiKey();
    }

    async checkZhipuStatus() {
        const statusElement = document.getElementById('zhipuStatus');
        if (!statusElement) return;

        try {
            const isInitialized = await window.electronAPI.checkZhipu();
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

    async updateZhipuApiKey() {
        const apiKey = this.settings.models.zhipu.apiKey;
        if (!apiKey) {
            await this.checkZhipuStatus();
            return;
        }

        const statusElement = document.getElementById('zhipuStatus');
        if (statusElement) {
            statusElement.textContent = '正在验证 API Key...';
            statusElement.classList.remove('success', 'error');
        }

        try {
            const isInitialized = await window.electronAPI.updateZhipuKey(apiKey);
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


        this.settings.modelProvider = 'zhipu';

        const zhipuApiKey = document.getElementById('zhipuApiKey');
        if (zhipuApiKey) {
            zhipuApiKey.addEventListener('input', (e) => {
                this.settings.models.zhipu.apiKey = e.target.value;
                this.saveSettings();
                this.updateZhipuApiKey();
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

            // 通知其他模块（Agent/KB/Prompt）同步当前对话绑定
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
            modelProvider: 'zhipu',
            models: {
                zhipu: {
                    model: 'glm-4.7-flash',
                    apiKey: ''
                }
            }
        };
        this.saveSettings();
        this.applySettings();
        showToast('设置已重置为默认值', 'info');
    }

    // 获取当前查询模式的模型配置
    getCurrentModelConfig() {
        return {
            provider: 'zhipu',
            ...this.settings.models.zhipu
        };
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

    // 判断是否使用Text2SQL模式
    isSmartQueryMode() {
        return true;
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