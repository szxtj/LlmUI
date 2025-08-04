// 设置管理器
class SettingsManager {
    constructor() {
        this.settings = {
            darkMode: false,  // 默认浅色模式
            queryMode: 'smart',  // 默认智能查询模式
            // 模型配置
            models: {
                // 全量数据模式使用的模型
                full: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                },
                // 智能查询模式使用的模型（目前与全量模式相同）
                smart: {
                    apiUrl: 'http://127.0.0.1:5000/v1/chat/completions',
                    model: 'local-model'
                }
            }
        };
        this.init();
    }

    init() {
        // 加载保存的设置
        this.loadSettings();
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

    // 应用设置
    applySettings() {
        // 应用深色模式
        this.applyDarkMode(this.settings.darkMode);
        
        // 应用查询模式
        const queryModeInputs = document.querySelectorAll('input[name="queryMode"]');
        queryModeInputs.forEach(input => {
            input.checked = input.value === this.settings.queryMode;
        });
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
        const mode = this.settings.queryMode;
        return this.settings.models[mode];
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