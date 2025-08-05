// 数据库连接管理
class DatabaseManager {
    constructor() {
        this.isConnected = false;
        this.connectionInfo = null;
        this.schemaInfo = null;
        this.dataDump = null;
        this.sampleData = null;
        this.isSmartMode = false;
        this.isConfirmingDisconnect = false;
        this.disconnectTimeout = null;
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
        
        // 自定义下拉框相关元素
        const customSelect = document.getElementById('customDbSelect');
        const customSelectTrigger = customSelect.querySelector('.custom-select-trigger');
        const customOptions = document.getElementById('dbOptions');
        const dbSelectText = document.getElementById('dbSelectText');
        const dbNameSelect = document.getElementById('dbName');

        // 打开数据库连接模态框或断开连接
        dbConnectBtn.addEventListener('click', () => {
            if (this.isConnected) {
                if (this.isConfirmingDisconnect) {
                    // 第二次点击，执行断开
                    this.disconnectFromCurrentChat();
                } else {
                    // 第一次点击，显示确认状态
                    this.showDisconnectConfirmation();
                }
            } else {
                // 如果未连接，打开连接模态框
                this.openModal();
            }
        });

        // Hover时显示断开连接图标
        dbConnectBtn.addEventListener('mouseenter', () => {
            if (this.isConnected && !this.isConfirmingDisconnect) {
                dbConnectBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <line x1="18" y1="6" x2="6" y2="18"></line>
                        <line x1="6" y1="6" x2="18" y2="18"></line>
                    </svg>
                `;
                dbConnectBtn.title = '点击断开连接';
            }
        });

        // 鼠标离开时恢复原图标
        dbConnectBtn.addEventListener('mouseleave', () => {
            if (this.isConnected && !this.isConfirmingDisconnect) {
                dbConnectBtn.innerHTML = `
                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                        stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                        <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                        <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                    </svg>
                `;
                dbConnectBtn.title = `已连接: ${this.connectionInfo.database}（点击断开）`;
            }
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
            const input = document.getElementById(id);
            
            // 处理默认值的focus和blur事件
            if (id === 'dbUser' || id === 'dbPassword') {
                const defaultValue = 'root';
                
                // 聚焦时，如果是默认值就清空
                input.addEventListener('focus', () => {
                    if (input.value === defaultValue && input.classList.contains('default-value')) {
                        input.value = '';
                        input.classList.remove('default-value');
                    }
                });
                
                // 失焦时，如果为空就恢复默认值
                input.addEventListener('blur', () => {
                    if (input.value.trim() === '') {
                        input.value = defaultValue;
                        input.classList.add('default-value');
                    } else {
                        input.classList.remove('default-value');
                    }
                });
            }
            
            input.addEventListener('input', () => {
                // 清除错误状态
                input.classList.remove('error');
                input.classList.remove('default-value');
                this.resetConnectionState();
            });
        });
        
        // 自定义下拉框事件
        customSelectTrigger.addEventListener('click', (e) => {
            e.stopPropagation();
            
            // 检查是否已测试连接
            const testBtn = document.getElementById('testConnection');
            if (!testBtn.classList.contains('success')) {
                // 未测试连接，显示震动效果
                customSelect.classList.add('error-shake');
                
                // 移除震动类以便下次可以再次触发
                setTimeout(() => {
                    customSelect.classList.remove('error-shake');
                }, 300);
                
                return;
            }
            
            customSelect.classList.toggle('open');
        });
        
        // 点击外部关闭下拉框
        document.addEventListener('click', (e) => {
            if (!customSelect.contains(e.target)) {
                customSelect.classList.remove('open');
            }
        });
        
        // 选项点击事件（通过事件委托）
        customOptions.addEventListener('click', (e) => {
            const option = e.target.closest('.custom-option');
            if (option) {
                const value = option.dataset.value;
                const text = option.textContent;
                
                // 更新显示文本
                dbSelectText.textContent = text;
                
                // 更新隐藏的select值
                dbNameSelect.value = value;
                
                // 更新选中状态
                customOptions.querySelectorAll('.custom-option').forEach(opt => {
                    opt.classList.remove('selected');
                });
                option.classList.add('selected');
                
                // 关闭下拉框
                customSelect.classList.remove('open');
                
                // 触发change事件
                dbNameSelect.dispatchEvent(new Event('change'));
                
                // 启用/禁用确认按钮
                confirmBtn.disabled = !value;
            }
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
        const dbSelectText = document.getElementById('dbSelectText');
        const customOptions = document.getElementById('dbOptions');

        // 重置数据库选择
        dbNameSelect.innerHTML = '<option value="">请先连接服务器</option>';
        dbSelectText.textContent = '请先连接服务器';
        customOptions.innerHTML = '';
        
        // 禁用自定义下拉框
        const customSelect = document.getElementById('customDbSelect');
        if (customSelect) customSelect.classList.add('disabled');

        // 重置按钮状态
        testBtn.textContent = '连接服务器';
        testBtn.className = 'test-btn';
        confirmBtn.disabled = true;
    }

    resetConnectionState() {
        const testBtn = document.getElementById('testConnection');
        const confirmBtn = document.getElementById('confirmConnection');
        const dbNameSelect = document.getElementById('dbName');

        testBtn.textContent = '连接服务器';
        testBtn.className = 'test-btn';
        testBtn.disabled = false;  // 确保按钮可用
        confirmBtn.disabled = true;
        dbNameSelect.innerHTML = '<option value="">请先连接服务器</option>';
        
        // 重置自定义下拉框
        const dbSelectText = document.getElementById('dbSelectText');
        const customOptions = document.getElementById('dbOptions');
        const customSelect = document.getElementById('customDbSelect');
        if (dbSelectText) dbSelectText.textContent = '请先连接服务器';
        if (customOptions) customOptions.innerHTML = '';
        if (customSelect) customSelect.classList.add('disabled');
    }

    async testConnection() {
        const testBtn = document.getElementById('testConnection');
        const dbNameSelect = document.getElementById('dbName');
        const confirmBtn = document.getElementById('confirmConnection');

        const connectionData = this.getFormData();

        // 验证必填字段
        const requiredFields = [
            { id: 'dbHost', value: connectionData.host, message: '主机地址' },
            { id: 'dbUser', value: connectionData.user, message: '用户名' }
        ];
        
        let hasError = false;
        requiredFields.forEach(field => {
            const input = document.getElementById(field.id);
            if (!field.value) {
                input.classList.add('error', 'error-shake');
                hasError = true;
                
                // 移除错误类以便下次可以再次触发
                setTimeout(() => {
                    input.classList.remove('error-shake');
                }, 300);
            } else {
                input.classList.remove('error');
            }
        });
        
        if (hasError) {
            showToast('请填写必要的连接信息', 'warning');
            return;
        }

        // 更新按钮状态
        testBtn.textContent = '连接中...';
        testBtn.className = 'test-btn testing';
        testBtn.disabled = true;

        try {
            // 使用真实的数据库连接测试
            const result = await window.electronAPI.testDBConnection(connectionData);

            if (result.success) {
                // 连接成功
                testBtn.textContent = '连接成功';
                testBtn.className = 'test-btn success';

                // 填充数据库列表
                dbNameSelect.innerHTML = '<option value="">请选择数据库</option>';
                
                // 清空自定义选项
                const customOptions = document.getElementById('dbOptions');
                const dbSelectText = document.getElementById('dbSelectText');
                const customSelect = document.getElementById('customDbSelect');
                customOptions.innerHTML = '';
                dbSelectText.textContent = '请选择数据库';
                
                // 启用自定义下拉框
                customSelect.classList.remove('disabled');
                
                result.databases.forEach(db => {
                    // 原生select选项
                    const option = document.createElement('option');
                    option.value = db;
                    option.textContent = db;
                    dbNameSelect.appendChild(option);
                    
                    // 自定义选项
                    const customOption = document.createElement('div');
                    customOption.className = 'custom-option';
                    customOption.dataset.value = db;
                    customOption.textContent = db;
                    customOptions.appendChild(customOption);
                });

                // 启用确认按钮
                dbNameSelect.addEventListener('change', () => {
                    confirmBtn.disabled = !dbNameSelect.value;
                });

                showToast('数据库连接测试成功', 'info');
            } else {
                throw new Error(result.error);
            }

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
            // 连接到数据库
            const connectResult = await window.electronAPI.connectDB({
                ...connectionData,
                database: dbName
            });

            if (!connectResult.success) {
                throw new Error(connectResult.error);
            }

            // 检查当前查询模式
            const isSmartMode = window.settingsManager && window.settingsManager.isSmartQueryMode();

            if (isSmartMode) {
                // 智能查询模式：只获取schema和样本数据
                const schemaResult = await window.electronAPI.getDBSchemaOnly();
                if (!schemaResult.success) {
                    throw new Error(schemaResult.error);
                }

                const sampleResult = await window.electronAPI.getDBSampleData(5);
                if (!sampleResult.success) {
                    throw new Error(sampleResult.error);
                }

                // 保存连接信息（保持连接，用于后续执行SQL）
                this.connectionInfo = { ...connectionData, database: dbName };
                this.schemaInfo = schemaResult.schemaInfo;
                this.sampleData = sampleResult.sampleData;
                this.dataDump = null; // 智能模式不需要完整数据
                this.isConnected = true;
                this.isSmartMode = true;

                showToast(`已连接到数据库: ${dbName}（智能查询模式）`, 'info');
            } else {
                // 全量数据模式：获取所有数据
                const schemaResult = await window.electronAPI.getDBSchema();
                if (!schemaResult.success) {
                    throw new Error(schemaResult.error);
                }

                const dataDumpResult = await window.electronAPI.getDBDataDump();
                if (!dataDumpResult.success) {
                    throw new Error(dataDumpResult.error);
                }

                // 立即断开数据库连接（已经获取了数据）
                await window.electronAPI.disconnectDB();

                // 保存连接信息
                this.connectionInfo = { ...connectionData, database: dbName };
                this.schemaInfo = schemaResult.schemaInfo;
                this.dataDump = dataDumpResult.dataDump;
                this.sampleData = null;
                this.isConnected = true;
                this.isSmartMode = false;

                showToast(`已获取数据库数据: ${dbName}（全量数据模式）`, 'info');
            }

            // 保存数据库信息到当前对话
            this.saveDatabaseInfoToCurrentChat();

            // 更新UI状态
            this.updateConnectionStatus();

            // 关闭模态框
            this.closeModal();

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
        const inputWrapper = document.querySelector('.input-wrapper');

        // 如果没有选中对话，禁用按钮
        if (!window.currentChatId) {
            dbConnectBtn.disabled = true;
            dbConnectBtn.classList.remove('connected');
            dbConnectBtn.classList.remove('confirming');
            dbConnectBtn.title = '请先选择或新建对话';
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                </svg>
            `;
            if (inputWrapper) {
                inputWrapper.classList.remove('confirming-disconnect');
            }
            return;
        }

        // 有选中对话时，启用按钮
        dbConnectBtn.disabled = false;

        if (this.isConfirmingDisconnect) {
            // 确认断开状态 - 红色背景，勾号图标
            dbConnectBtn.classList.remove('connected');
            dbConnectBtn.classList.add('confirming');
            dbConnectBtn.title = '确认断开连接';
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                </svg>
            `;
            if (inputWrapper) {
                inputWrapper.classList.add('confirming-disconnect');
            }
        } else if (this.isConnected) {
            // 已连接状态 - 绿色背景，数据库图标
            dbConnectBtn.classList.add('connected');
            dbConnectBtn.classList.remove('confirming');
            dbConnectBtn.title = `已连接: ${this.connectionInfo.database}（点击断开）`;
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                </svg>
            `;
        } else {
            // 未连接状态 - 默认样式，数据库图标
            dbConnectBtn.classList.remove('connected');
            dbConnectBtn.classList.remove('confirming');
            dbConnectBtn.title = '连接数据库';
            dbConnectBtn.innerHTML = `
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
                    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
                    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
                </svg>
            `;
        }
        
        // 清除输入框的确认状态（除非正在确认中）
        if (inputWrapper && !this.isConfirmingDisconnect) {
            inputWrapper.classList.remove('confirming-disconnect');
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
        if (!this.isConnected) {
            return '';
        }

        // 根据模式返回不同的提示词
        if (this.isSmartMode) {
            return this.getSmartQueryPrompt();
        } else {
            return this.getFullDataPrompt();
        }
    }

    // 全量数据模式的提示词
    getFullDataPrompt() {
        if (!this.dataDump) {
            return '';
        }

        let prompt = `\n\n【数据库: ${this.dataDump.database}】\n`;
        prompt += `以下是数据库的完整数据，请基于这些数据准确回答用户问题。\n\n`;

        this.dataDump.tables.forEach(table => {
            prompt += `■ 表 ${table.name} (${table.totalRows}条记录)\n`;
            
            // 表结构
            prompt += `字段: `;
            prompt += table.columns.map(col => {
                let field = col.name + ':' + col.type;
                if (col.key === 'PRI') field += '[主键]';
                return field;
            }).join(', ');
            prompt += '\n';
            
            // 表数据
            if (table.data && table.data.length > 0) {
                prompt += `\n数据:\n`;
                const columnNames = Object.keys(table.data[0]);
                prompt += columnNames.join(' | ') + '\n';
                prompt += columnNames.map(() => '---').join(' | ') + '\n';
                
                table.data.forEach(row => {
                    const values = columnNames.map(col => {
                        const value = row[col];
                        if (value === null) return 'NULL';
                        if (typeof value === 'string' && value.length > 50) {
                            return value.substring(0, 47) + '...';
                        }
                        return String(value);
                    });
                    prompt += values.join(' | ') + '\n';
                });
            } else {
                prompt += `(空表)\n`;
            }
            prompt += `\n`;
        });

        prompt += `请直接分析以上数据回答问题，无需编写SQL。\n`;
        prompt += `如果数据适合以图表形式展示（如统计、分布、趋势等），请生成相应的图表代码。\n`;
        prompt += `支持的图表类型：柱状图(bar)、折线图(line)、饼图(pie)、散点图(scatter)、雷达图(radar)、热力图(heatmap)\n`;
        prompt += `生成图表时使用以下格式：\n`;
        prompt += `\`\`\`chart\n`;
        prompt += `{\n`;
        prompt += `  "type": "图表类型",\n`;
        prompt += `  "title": "图表标题",\n`;
        prompt += `  "data": { ... },  // Chart.js 格式的数据\n`;
        prompt += `  "options": { ... }  // Chart.js 的配置选项(可选)\n`;
        prompt += `}\n`;
        prompt += `\`\`\`\n\n`;
        
        return prompt;
    }

    // 智能查询模式的提示词
    getSmartQueryPrompt() {
        if (!this.schemaInfo || !this.sampleData) {
            return '';
        }

        let prompt = `\n\n【MySQL数据库】${this.schemaInfo.database}\n\n`;
        prompt += `你是SQL专家，根据以下结构生成MySQL查询。\n\n`;
        
        // 表结构（精简版）
        prompt += `## 表结构\n`;
        this.schemaInfo.tables.forEach(table => {
            prompt += `\n**${table.name}**`;
            if (table.comment) prompt += ` - ${table.comment}`;
            prompt += '\n';
            
            // 只显示重要字段信息
            table.columns.forEach(col => {
                prompt += `- ${col.name}: ${col.type}`;
                if (col.key === 'PRI') prompt += ' [PK]';
                else if (col.key === 'UNI') prompt += ' [唯一]';
                else if (col.key === 'MUL') prompt += ' [索引]';
                if (col.comment) prompt += ` (${col.comment})`;
                prompt += '\n';
            });
            
            // 外键（简化）
            if (table.foreignKeys && table.foreignKeys.length > 0) {
                prompt += '外键: ';
                prompt += table.foreignKeys.map(fk => 
                    `${fk.column}→${fk.referencedTable}.${fk.referencedColumn}`
                ).join(', ');
                prompt += '\n';
            }
        });

        // 样本数据（只显示前2行）
        prompt += `\n## 数据样例\n`;
        this.sampleData.tables.forEach(table => {
            if (table.sampleRows && table.sampleRows.length > 0) {
                prompt += `\n${table.name}: `;
                const firstRow = table.sampleRows[0];
                const sample = Object.entries(firstRow)
                    .slice(0, 4) // 只显示前4个字段
                    .map(([k, v]) => `${k}=${v === null ? 'NULL' : v}`)
                    .join(', ');
                prompt += sample;
                if (Object.keys(firstRow).length > 4) prompt += '...';
                prompt += ` (共${table.totalRows}行)\n`;
            }
        });

        prompt += `\n## SQL要求\n`;
        prompt += `- 使用反引号\`包围表名和字段名\n`;
        prompt += `- 字符串用单引号，注意NULL处理\n`;
        prompt += `- 大数据查询需加LIMIT\n`;
        prompt += `- 优先用JOIN而非子查询\n\n`;
        
        return prompt;
    }

    // 断开连接
    async disconnect() {
        try {
            // 在智能查询模式下，需要真正断开数据库连接
            if (this.isSmartMode) {
                await window.electronAPI.disconnectDB();
            }
            
            this.isConnected = false;
            this.connectionInfo = null;
            this.schemaInfo = null;
            this.dataDump = null;
            this.sampleData = null;
            this.isSmartMode = false;
            this.updateConnectionStatus();
            showToast('已断开数据库连接', 'info');
        } catch (error) {
            showToast(`断开连接失败: ${error.message}`, 'warning');
        }
    }
    
    // 执行SQL查询
    async executeQuery(query) {
        if (!this.isConnected) {
            showToast('请先连接数据库', 'warning');
            return null;
        }
        
        try {
            const result = await window.electronAPI.executeQuery(query);
            if (result.success) {
                return result;
            } else {
                throw new Error(result.error);
            }
        } catch (error) {
            showToast(`查询执行失败: ${error.message}`, 'warning');
            return null;
        }
    }

    // 保存数据库信息到当前对话
    saveDatabaseInfoToCurrentChat() {
        if (!window.currentChatId) return;

        const chat = ChatStorage.getChat(window.currentChatId);
        if (!chat) return;

        ChatStorage.saveChat({
            ...chat,
            databaseInfo: {
                connectionInfo: this.connectionInfo,
                schemaInfo: this.schemaInfo,
                dataDump: this.dataDump,
                sampleData: this.sampleData,
                isSmartMode: this.isSmartMode
            }
        });
    }

    // 从当前对话加载数据库信息
    loadDatabaseInfoFromCurrentChat() {
        // 重置确认状态
        this.isConfirmingDisconnect = false;
        if (this.disconnectTimeout) {
            clearTimeout(this.disconnectTimeout);
            this.disconnectTimeout = null;
        }

        if (!window.currentChatId) {
            this.clearDatabaseInfo();
            return;
        }

        const chat = ChatStorage.getChat(window.currentChatId);
        if (!chat || !chat.databaseInfo) {
            this.clearDatabaseInfo();
            return;
        }

        this.connectionInfo = chat.databaseInfo.connectionInfo;
        this.schemaInfo = chat.databaseInfo.schemaInfo;
        this.dataDump = chat.databaseInfo.dataDump;
        this.sampleData = chat.databaseInfo.sampleData || null;
        this.isSmartMode = chat.databaseInfo.isSmartMode || false;
        this.isConnected = true;
        this.updateConnectionStatus();
    }

    // 清除数据库信息
    clearDatabaseInfo() {
        this.isConnected = false;
        this.connectionInfo = null;
        this.schemaInfo = null;
        this.dataDump = null;
        this.sampleData = null;
        this.isSmartMode = false;
        this.isConfirmingDisconnect = false;
        if (this.disconnectTimeout) {
            clearTimeout(this.disconnectTimeout);
            this.disconnectTimeout = null;
        }
        this.updateConnectionStatus();
    }

    // 显示断开确认状态
    showDisconnectConfirmation() {
        this.isConfirmingDisconnect = true;
        this.updateConnectionStatus();

        // 清除之前的超时
        if (this.disconnectTimeout) {
            clearTimeout(this.disconnectTimeout);
        }

        // 3秒后自动恢复
        this.disconnectTimeout = setTimeout(() => {
            if (this.isConfirmingDisconnect) {
                this.isConfirmingDisconnect = false;
                this.updateConnectionStatus();
            }
        }, 3000);
    }

    // 手动断开当前对话的数据库连接
    async disconnectFromCurrentChat() {
        if (!window.currentChatId) return;

        const chat = ChatStorage.getChat(window.currentChatId);
        if (!chat) return;

        // 在智能查询模式下，需要真正断开数据库连接
        if (this.isSmartMode) {
            try {
                await window.electronAPI.disconnectDB();
            } catch (error) {
                // console.error('断开数据库连接失败:', error);
            }
        }

        // 清除对话中的数据库信息
        ChatStorage.saveChat({
            ...chat,
            databaseInfo: null
        });

        // 清除本地状态
        this.clearDatabaseInfo();
        
        // 重置确认状态
        this.isConfirmingDisconnect = false;
        if (this.disconnectTimeout) {
            clearTimeout(this.disconnectTimeout);
            this.disconnectTimeout = null;
        }
        
        showToast('已断开数据库连接', 'info');
    }
}

// 全局数据库管理器实例
let dbManager = null;

// 初始化数据库管理器
document.addEventListener('DOMContentLoaded', () => {
    window.dbManager = new DatabaseManager();
});