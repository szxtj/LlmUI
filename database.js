// 数据库连接管理
class DatabaseManager {
    constructor() {
        this.isConnected = false;
        this.connectionInfo = null;
        this.schemaInfo = null;
        this.init();
    }

    init() {
        this.bindEvents();
    }

    bindEvents() {
        const dbConnectBtn = document.getElementById('dbConnectBtn');
        const dbModalOverlay = document.getElementById('dbModalOverlay');
        const dbModalClose = document.getElementById('dbModalClose');
        const testConnectionBtn = document.getElementById('testConnection');
        const cancelBtn = document.getElementById('cancelConnection');
        const confirmBtn = document.getElementById('confirmConnection');
        const dbForm = document.getElementById('dbConnectionForm');

        // 打开数据库连接模态框
        dbConnectBtn.addEventListener('click', () => {
            this.openModal();
        });

        // 关闭模态框
        dbModalClose.addEventListener('click', () => {
            this.closeModal();
        });

        cancelBtn.addEventListener('click', () => {
            this.closeModal();
        });

        // 点击遮罩关闭
        dbModalOverlay.addEventListener('click', (e) => {
            if (e.target === dbModalOverlay) {
                this.closeModal();
            }
        });

        // 测试连接
        testConnectionBtn.addEventListener('click', () => {
            this.testConnection();
        });

        // 确认连接
        dbForm.addEventListener('submit', (e) => {
            e.preventDefault();
            this.confirmConnection();
        });

        // 输入框变化时重置状态
        const inputs = ['dbHost', 'dbPort', 'dbUser', 'dbPassword'];
        inputs.forEach(id => {
            document.getElementById(id).addEventListener('input', () => {
                this.resetConnectionState();
            });
        });
    }

    openModal() {
        const modal = document.getElementById('dbModalOverlay');
        modal.classList.add('active');
        document.body.style.overflow = 'hidden';
    }

    closeModal() {
        const modal = document.getElementById('dbModalOverlay');
        modal.classList.remove('active');
        document.body.style.overflow = '';
        this.resetForm();
    }

    resetForm() {
        const form = document.getElementById('dbConnectionForm');
        const dbNameSelect = document.getElementById('dbName');
        const testBtn = document.getElementById('testConnection');
        const confirmBtn = document.getElementById('confirmConnection');

        // 重置数据库选择
        dbNameSelect.innerHTML = '<option value="">请先连接服务器</option>';

        // 重置按钮状态
        testBtn.textContent = '测试连接';
        testBtn.className = 'test-btn';
        confirmBtn.disabled = true;
    }

    resetConnectionState() {
        const testBtn = document.getElementById('testConnection');
        const confirmBtn = document.getElementById('confirmConnection');
        const dbNameSelect = document.getElementById('dbName');

        testBtn.textContent = '测试连接';
        testBtn.className = 'test-btn';
        confirmBtn.disabled = true;
        dbNameSelect.innerHTML = '<option value="">请先连接服务器</option>';
    }

    async testConnection() {
        const testBtn = document.getElementById('testConnection');
        const dbNameSelect = document.getElementById('dbName');
        const confirmBtn = document.getElementById('confirmConnection');

        const connectionData = this.getFormData();

        // 验证必填字段
        if (!connectionData.host || !connectionData.user) {
            showToast('请填写主机地址和用户名', 'warning');
            return;
        }

        // 更新按钮状态
        testBtn.textContent = '连接中...';
        testBtn.className = 'test-btn testing';
        testBtn.disabled = true;

        try {
            // 模拟连接测试（实际应用中需要后端API）
            const databases = await this.simulateConnectionTest(connectionData);

            // 连接成功
            testBtn.textContent = '连接成功';
            testBtn.className = 'test-btn success';

            // 填充数据库列表
            dbNameSelect.innerHTML = '<option value="">请选择数据库</option>';
            databases.forEach(db => {
                const option = document.createElement('option');
                option.value = db;
                option.textContent = db;
                dbNameSelect.appendChild(option);
            });

            // 启用确认按钮
            dbNameSelect.addEventListener('change', () => {
                confirmBtn.disabled = !dbNameSelect.value;
            });

            showToast('数据库连接测试成功', 'info');

        } catch (error) {
            testBtn.textContent = '连接失败';
            testBtn.className = 'test-btn error';
            showToast(`连接失败: ${error.message}`, 'warning');
        } finally {
            testBtn.disabled = false;
        }
    }

    async simulateConnectionTest(connectionData) {
        // 模拟网络延迟
        await new Promise(resolve => setTimeout(resolve, 1500));

        // 模拟连接验证
        if (connectionData.host === 'localhost' && connectionData.user === 'root') {
            // 返回模拟的数据库列表
            return ['test_db', 'sample_db', 'ecommerce', 'blog_db'];
        } else {
            throw new Error('用户名或密码错误');
        }
    }

    async confirmConnection() {
        const connectionData = this.getFormData();
        const dbName = document.getElementById('dbName').value;

        if (!dbName) {
            showToast('请选择数据库', 'warning');
            return;
        }

        try {
            // 获取数据库结构
            const schemaInfo = await this.getSchemaInfo(connectionData, dbName);

            // 保存连接信息
            this.connectionInfo = { ...connectionData, database: dbName };
            this.schemaInfo = schemaInfo;
            this.isConnected = true;

            // 更新UI状态
            this.updateConnectionStatus();

            // 关闭模态框
            this.closeModal();

            showToast(`已连接到数据库: ${dbName}`, 'info');

        } catch (error) {
            showToast(`连接失败: ${error.message}`, 'warning');
        }
    }

    async getSchemaInfo(connectionData, dbName) {
        // 模拟获取数据库结构
        await new Promise(resolve => setTimeout(resolve, 1000));

        // 返回模拟的数据库结构信息
        return {
            database: dbName,
            tables: [
                {
                    name: 'users',
                    columns: [
                        { name: 'id', type: 'INT', key: 'PRI', extra: 'auto_increment' },
                        { name: 'username', type: 'VARCHAR(50)', key: '', extra: '' },
                        { name: 'email', type: 'VARCHAR(100)', key: 'UNI', extra: '' },
                        { name: 'created_at', type: 'TIMESTAMP', key: '', extra: 'DEFAULT CURRENT_TIMESTAMP' }
                    ]
                },
                {
                    name: 'orders',
                    columns: [
                        { name: 'id', type: 'INT', key: 'PRI', extra: 'auto_increment' },
                        { name: 'user_id', type: 'INT', key: 'MUL', extra: '' },
                        { name: 'total_amount', type: 'DECIMAL(10,2)', key: '', extra: '' },
                        { name: 'status', type: 'ENUM("pending","completed","cancelled")', key: '', extra: '' },
                        { name: 'created_at', type: 'TIMESTAMP', key: '', extra: 'DEFAULT CURRENT_TIMESTAMP' }
                    ]
                },
                {
                    name: 'products',
                    columns: [
                        { name: 'id', type: 'INT', key: 'PRI', extra: 'auto_increment' },
                        { name: 'name', type: 'VARCHAR(100)', key: '', extra: '' },
                        { name: 'price', type: 'DECIMAL(8,2)', key: '', extra: '' },
                        { name: 'category_id', type: 'INT', key: 'MUL', extra: '' },
                        { name: 'stock_quantity', type: 'INT', key: '', extra: 'DEFAULT 0' }
                    ]
                }
            ]
        };
    }

    updateConnectionStatus() {
        const dbConnectBtn = document.getElementById('dbConnectBtn');

        if (this.isConnected) {
            dbConnectBtn.classList.add('connected');
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                    <polyline points="9 12 12 15 22 5"></polyline>
                </svg>
                已连接: ${this.connectionInfo.database}
            `;
        } else {
            dbConnectBtn.classList.remove('connected');
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                </svg>
                连接数据库
            `;
        }
    }

    getFormData() {
        return {
            host: document.getElementById('dbHost').value.trim(),
            port: parseInt(document.getElementById('dbPort').value) || 3306,
            user: document.getElementById('dbUser').value.trim(),
            password: document.getElementById('dbPassword').value
        };
    }

    // 获取数据库结构的SQL提示词
    getSchemaPrompt() {
        if (!this.isConnected || !this.schemaInfo) {
            return '';
        }

        let prompt = `\n\n=== 数据库结构信息 ===\n`;
        prompt += `数据库名: ${this.schemaInfo.database}\n\n`;

        this.schemaInfo.tables.forEach(table => {
            prompt += `表名: ${table.name}\n`;
            prompt += `字段:\n`;
            table.columns.forEach(column => {
                prompt += `  - ${column.name}: ${column.type}`;
                if (column.key === 'PRI') prompt += ' (主键)';
                if (column.key === 'UNI') prompt += ' (唯一)';
                if (column.key === 'MUL') prompt += ' (索引)';
                if (column.extra) prompt += ` ${column.extra}`;
                prompt += `\n`;
            });
            prompt += `\n`;
        });

        prompt += `请基于以上数据库结构生成SQL查询语句。\n\n`;
        return prompt;
    }

    // 断开连接
    disconnect() {
        this.isConnected = false;
        this.connectionInfo = null;
        this.schemaInfo = null;
        this.updateConnectionStatus();
        showToast('已断开数据库连接', 'info');
    }
}

// 全局数据库管理器实例
let dbManager = null;

// 初始化数据库管理器
document.addEventListener('DOMContentLoaded', () => {
    window.dbManager = new DatabaseManager();
});