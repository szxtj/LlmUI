// agent-manager.js
// Agent 作为单一配置来源：
// - 每个对话(chat) 绑定一个 agentId
// - 每个 Agent 下分 Chat/Text2SQL 两块，分别配置 system prompt 与是否启用该 Agent 的知识库

(function () {
        // 旧版（未引入管理模块前）的“整套默认配置”兜底：
        // - 普通对话：不注入 system prompt
        // - Text2SQL：三段 prompt 使用原先写死/全局默认的文案
        const DEFAULTS = {
            chatSystemPrompt: '你是一个专业的数据库查询助手，精通MySQL语法。当前没有连接数据库，请提醒用户点击对话输入框上的按钮进行连接。',
            text2sqlSqlSystemPrompt: '你是一个专业的数据库查询助手，精通MySQL语法。',
            text2sqlFixSystemPrompt: '你是一个专业的 MySQL SQL 修复助手。',
            text2sqlAnalysisSystemPrompt: '你是一个数据分析助手。',
        };

        const state = {
            agents: [],
            selectedAgentId: 'default',
            currentChatId: null,
            isInitialized: false,
            kbEnginesByAgentId: new Map(),
            shouldPersistAfterInit: false,
        };

        const ui = {
            chatAgentSelect: null,
            customChatAgentSelect: null,
            chatAgentSelectText: null,
            chatAgentOptions: null,

            agentNameInput: null,

            agentChatSystemPrompt: null,
            agentChatUseKbToggle: null,

            agentT2sSqlSystemPrompt: null,
            agentT2sFixSystemPrompt: null,
            agentT2sAnalysisSystemPrompt: null,
            agentT2sUseKbToggle: null,

            agentKbPasteInput: null,
            agentKbImportPasteBtn: null,
            agentKbFileInput: null,
            agentKbRebuildIndexBtn: null,
            agentKbList: null,

            agentNewBtn: null,
            agentDeleteBtn: null,
            agentConfirmDeleteBtn: null,
            agentSaveBtn: null,
            agentStatus: null,
        };

        let agentDeleteConfirmTimer = null;

        function el(id) {
            return document.getElementById(id);
        }

        function nowIso() {
            return new Date().toISOString();
        }

        function uuid(prefix = 'a') {
            return `${prefix}_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
        }

        function normalizeText(text) {
            return (text || '').toString().replace(/\r\n/g, '\n').trim();
        }

        function splitToChunks(text) {
            const t = normalizeText(text);
            if (!t) return [];
            return t
                .split(/\n{2,}/g)
                .map(s => s.trim())
                .filter(Boolean);
        }

        function ensureAgentShape(agent) {
            if (!agent || typeof agent !== 'object') return null;

            const migrated = { ...agent };

            if (!migrated.id) migrated.id = uuid('a');
            if (!migrated.name) migrated.name = '未命名 Agent';
            if (!migrated.createdAt) migrated.createdAt = nowIso();
            if (!migrated.updatedAt) migrated.updatedAt = nowIso();

            // 旧字段兼容：systemPrompt/useKb
            const legacySystemPrompt = typeof migrated.systemPrompt === 'string' ? migrated.systemPrompt : '';
            const legacyUseKb = migrated.useKb !== false;

            if (!migrated.modes || typeof migrated.modes !== 'object') migrated.modes = {};
            if (!migrated.modes.chat || typeof migrated.modes.chat !== 'object') migrated.modes.chat = {};
            if (!migrated.modes.text2sql || typeof migrated.modes.text2sql !== 'object') migrated.modes.text2sql = {};

            // Chat
            if (typeof migrated.modes.chat.systemPrompt !== 'string') {
                migrated.modes.chat.systemPrompt = legacySystemPrompt;
            }
            if (typeof migrated.modes.chat.useKb !== 'boolean') migrated.modes.chat.useKb = legacyUseKb;

            // Text2SQL
            if (typeof migrated.modes.text2sql.sqlSystemPrompt !== 'string') {
                migrated.modes.text2sql.sqlSystemPrompt = '';
            }
            if (typeof migrated.modes.text2sql.fixSystemPrompt !== 'string') {
                migrated.modes.text2sql.fixSystemPrompt = '';
            }
            if (typeof migrated.modes.text2sql.analysisSystemPrompt !== 'string') {
                migrated.modes.text2sql.analysisSystemPrompt = '';
            }
            if (typeof migrated.modes.text2sql.useKb !== 'boolean') migrated.modes.text2sql.useKb = legacyUseKb;

            // KB
            if (!migrated.kb || typeof migrated.kb !== 'object') migrated.kb = {};
            if (!Array.isArray(migrated.kb.items)) migrated.kb.items = [];
            migrated.kb.items = migrated.kb.items
                .filter(it => it && typeof it === 'object')
                .map(it => ({
                    id: it.id || uuid('kb'),
                    text: normalizeText(it.text || ''),
                    enabled: it.enabled !== false,
                    createdAt: it.createdAt || nowIso(),
                }))
                .filter(it => it.text);

            delete migrated.systemPrompt;
            delete migrated.useKb;

            return migrated;
        }

        function defaultAgent() {
            return ensureAgentShape({
                id: 'default',
                name: '默认 Agent',
                modes: {
                    chat: {
                        systemPrompt: DEFAULTS.chatSystemPrompt,
                        useKb: true,
                    },
                    text2sql: {
                        sqlSystemPrompt: DEFAULTS.text2sqlSqlSystemPrompt,
                        fixSystemPrompt: DEFAULTS.text2sqlFixSystemPrompt,
                        analysisSystemPrompt: DEFAULTS.text2sqlAnalysisSystemPrompt,
                        useKb: true,
                    },
                },
                kb: { items: [] },
                meta: { migratedFromLegacy: false },
                createdAt: nowIso(),
                updatedAt: nowIso(),
            });
        }

        function ensureDefaultAgent(agents) {
            const normalized = (Array.isArray(agents) ? agents : [])
                .map(ensureAgentShape)
                .filter(Boolean);

            const hasDefault = normalized.some(a => a.id === 'default');
            if (!hasDefault) normalized.unshift(defaultAgent());

            // 把 default 放在最前面
            normalized.sort((a, b) => (a.id === 'default' ? -1 : b.id === 'default' ? 1 : 0));
            return normalized;
        }

        function setStatus(text) {
            if (ui.agentStatus) ui.agentStatus.textContent = text;
        }

        function toast(message, type = 'info', duration = 2500) {
            if (typeof window.showToast === 'function') {
                window.showToast(message, type, duration);
            } else {
                // 早期加载阶段 renderer.js 可能还没挂载 showToast
                setStatus(message);
            }
        }

        function resetAgentDeleteConfirmation() {
            if (agentDeleteConfirmTimer) {
                clearTimeout(agentDeleteConfirmTimer);
                agentDeleteConfirmTimer = null;
            }
            if (ui.agentDeleteBtn) ui.agentDeleteBtn.style.display = 'inline-flex';
            if (ui.agentConfirmDeleteBtn) ui.agentConfirmDeleteBtn.style.display = 'none';
        }

        function showAgentDeleteConfirmation() {
            resetAgentDeleteConfirmation();
            if (!ui.agentDeleteBtn || !ui.agentConfirmDeleteBtn) return;

            ui.agentDeleteBtn.style.display = 'none';
            ui.agentConfirmDeleteBtn.style.display = 'inline-flex';

            toast('再次点击“确认删除”以删除该 Agent', 'warning', 2500);

            agentDeleteConfirmTimer = setTimeout(() => {
                resetAgentDeleteConfirmation();
            }, 3000);
        }

        async function loadAgentsFile() {
            try {
                if (!window.electronAPI || typeof window.electronAPI.loadAgents !== 'function') {
                    state.agents = [defaultAgent()];
                    state.shouldPersistAfterInit = false;
                    return;
                }

                const stored = await window.electronAPI.loadAgents();
                if (stored == null) state.shouldPersistAfterInit = true;
                const agents = Array.isArray(stored)
                    ? stored
                    : (Array.isArray(stored?.agents) ? stored.agents : []);

                const beforeHasDefault = (Array.isArray(agents) ? agents : []).some(a => a && a.id === 'default');
                state.agents = ensureDefaultAgent(agents);
                if (!beforeHasDefault) state.shouldPersistAfterInit = true;
            } catch {
                state.agents = [defaultAgent()];
                state.shouldPersistAfterInit = false;
            }
        }

        async function ensureDefaultChatPromptPersisted() {
            const def = findAgent('default');
            if (!def) return false;

            const current = normalizeText(def.modes?.chat?.systemPrompt);
            if (current) return false;

            def.modes.chat.systemPrompt = DEFAULTS.chatSystemPrompt;
            if (!def.meta || typeof def.meta !== 'object') def.meta = {};
            def.meta.defaultChatPromptAppliedAt = nowIso();
            def.updatedAt = nowIso();
            return await saveAgentsFile();
        }

        async function saveAgentsFile() {
            if (!window.electronAPI || typeof window.electronAPI.saveAgents !== 'function') return false;

            const payload = {
                version: 1,
                agents: state.agents,
                updatedAt: nowIso()
            };
            return await window.electronAPI.saveAgents(payload);
        }

        function findAgent(agentId) {
            return state.agents.find(a => a.id === agentId) || state.agents.find(a => a.id === 'default');
        }

        function setSelectedAgent(agentId) {
            state.selectedAgentId = agentId || 'default';
            const agent = findAgent(state.selectedAgentId);
            if (ui.chatAgentSelectText) ui.chatAgentSelectText.textContent = agent?.name || '默认 Agent';
            if (ui.chatAgentSelect) ui.chatAgentSelect.value = agent?.id || 'default';

            // 同步 custom-select 的选中态
            if (ui.chatAgentOptions) {
                const options = Array.from(ui.chatAgentOptions.querySelectorAll('.custom-option'));
                options.forEach(el => {
                    const v = el.dataset.value;
                    el.classList.toggle('selected', v === (agent?.id || 'default'));
                });
            }
        }

        function populateAgentOptions() {
            if (!ui.chatAgentOptions || !ui.chatAgentSelect) return;
            ui.chatAgentOptions.innerHTML = '';
            ui.chatAgentSelect.innerHTML = '';

            state.agents.forEach(agent => {
                const optDiv = document.createElement('div');
                optDiv.className = 'custom-option';
                optDiv.dataset.value = agent.id;
                optDiv.textContent = agent.name;
                ui.chatAgentOptions.appendChild(optDiv);

                const opt = document.createElement('option');
                opt.value = agent.id;
                opt.textContent = agent.name;
                ui.chatAgentSelect.appendChild(opt);
            });

            // 重新渲染后需要恢复选中态
            setSelectedAgent(state.selectedAgentId);
        }

        function chatAgentHintText() {
            return '请先选择一个对话，才能设置当前对话 Agent';
        }

        function setChatAgentBindingDisabled(disabled) {
            if (!ui.customChatAgentSelect) return;
            ui.customChatAgentSelect.classList.toggle('disabled', !!disabled);
            if (disabled) ui.customChatAgentSelect.classList.remove('open');

            // 仅在需要提示时占用 status，避免覆盖用户刚刚保存/导入等信息
            const current = (ui.agentStatus?.textContent || '').trim();
            const hint = chatAgentHintText();
            if (disabled) {
                if (current !== hint) setStatus(hint);
            } else {
                if (current === hint) setStatus('已加载');
            }
        }

        function ensureKbEngine(agentId) {
            if (state.kbEnginesByAgentId.has(agentId)) return state.kbEnginesByAgentId.get(agentId);
            // 这里做一个极简 BM25 替代：
            // - 词项按空白/标点切分
            // - 采用简化 TF-IDF 打分
            const engine = {
                docs: [],
                df: new Map(),
                docTokens: [],
                add(text) {
                    const tokens = tokenize(text);
                    const idx = this.docs.length;
                    this.docs.push(text);
                    this.docTokens.push(tokens);
                    const seen = new Set(tokens);
                    for (const t of seen) this.df.set(t, (this.df.get(t) || 0) + 1);
                    return idx;
                },
                rebuild(texts) {
                    this.docs = [];
                    this.df = new Map();
                    this.docTokens = [];
                    texts.forEach(t => this.add(t));
                },
                search(query, topK = 6) {
                    const q = tokenize(query);
                    if (!q.length || !this.docs.length) return [];
                    const N = this.docs.length;
                    const scores = this.docTokens.map((tokens, i) => {
                        const tf = new Map();
                        for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);
                        let score = 0;
                        for (const term of q) {
                            const df = this.df.get(term) || 0;
                            const idf = Math.log((N + 1) / (df + 1)) + 1;
                            score += (tf.get(term) || 0) * idf;
                        }
                        return { i, score };
                    });
                    return scores
                        .filter(s => s.score > 0)
                        .sort((a, b) => b.score - a.score)
                        .slice(0, topK)
                        .map(s => ({ text: this.docs[s.i], score: s.score }));
                },
            };

            function tokenize(text) {
                const t = normalizeText(text).toLowerCase();
                const tokens = [];

                // 1) 拉丁/数字词：用于英文、型号、代码等（例如 E-99）
                const latin = t.match(/[a-z0-9]+/g);
                if (latin) tokens.push(...latin);

                // 2) CJK：用 2-gram（双字）提升中文/日文/韩文的可检索性
                const cjkSeqs = t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu);
                if (cjkSeqs) {
                    for (const seq of cjkSeqs) {
                        if (!seq) continue;
                        if (seq.length === 1) {
                            tokens.push(seq);
                            continue;
                        }
                        for (let i = 0; i < seq.length - 1; i++) {
                            tokens.push(seq.slice(i, i + 2));
                        }
                    }
                }

                // 3) 通用兜底：按空白/标点切分
                tokens.push(
                    ...t
                        .split(/[\s\p{P}\p{S}]+/u)
                        .map(s => s.trim())
                        .filter(Boolean)
                );

                return tokens.slice(0, 2048);
            }

            state.kbEnginesByAgentId.set(agentId, engine);
            return engine;
        }

        function rebuildAgentKbIndex(agentId) {
            const agent = findAgent(agentId);
            if (!agent) return;
            const texts = (agent.kb?.items || []).filter(it => it.enabled !== false).map(it => it.text).filter(Boolean);
            const engine = ensureKbEngine(agent.id);
            engine.rebuild(texts);
        }

        function renderKbList(agentId) {
            if (!ui.agentKbList) return;
            const agent = findAgent(agentId);
            if (!agent) return;

            ui.agentKbList.innerHTML = '';
            const items = agent.kb?.items || [];
            if (!items.length) {
                const emptyRow = document.createElement('div');
                emptyRow.className = 'kb-item';
                emptyRow.textContent = '暂无条目';
                ui.agentKbList.appendChild(emptyRow);
                return;
            }

            items.forEach(item => {
                const row = document.createElement('div');
                row.className = 'kb-item';
                row.dataset.id = item.id;

                const title = document.createElement('div');
                title.className = 'kb-item-title';

                const strong = document.createElement('strong');
                strong.textContent = item.text.length > 60 ? item.text.slice(0, 60) + '…' : item.text;
                strong.title = item.text;

                const meta = document.createElement('span');
                meta.textContent = `状态：${item.enabled !== false ? '启用' : '禁用'}`;

                title.appendChild(strong);
                title.appendChild(meta);

                const actions = document.createElement('div');
                actions.className = 'kb-item-actions';

                const toggle = document.createElement('input');
                toggle.type = 'checkbox';
                toggle.checked = item.enabled !== false;
                toggle.title = '启用/禁用';
                toggle.addEventListener('change', async () => {
                    item.enabled = !!toggle.checked;
                    agent.updatedAt = nowIso();
                    rebuildAgentKbIndex(agent.id);
                    await saveAgentsFile();
                    renderKbList(agent.id);
                    setStatus('KB 已更新');
                });

                const del = document.createElement('button');
                del.type = 'button';
                del.className = 'cancel-btn';
                del.textContent = '删除';
                del.addEventListener('click', async () => {
                    const idx = agent.kb.items.findIndex(x => x.id === item.id);
                    if (idx >= 0) agent.kb.items.splice(idx, 1);
                    agent.updatedAt = nowIso();
                    rebuildAgentKbIndex(agent.id);
                    await saveAgentsFile();
                    renderKbList(agent.id);
                    setStatus('KB 条目已删除');
                });

                actions.appendChild(toggle);
                actions.appendChild(del);

                row.appendChild(title);
                row.appendChild(actions);
                ui.agentKbList.appendChild(row);
            });
        }

        function renderAgentForm(agentId) {
            const agent = findAgent(agentId);
            if (!agent) return;

            // 默认 Agent 强制不可删除：UI 层禁用删除入口，并清除确认态
            if (agent.id === 'default') {
                resetAgentDeleteConfirmation();
                if (ui.agentDeleteBtn) {
                    // 不用原生 disabled：否则无法点击触发提示 toast
                    ui.agentDeleteBtn.disabled = false;
                    ui.agentDeleteBtn.setAttribute('aria-disabled', 'true');
                    ui.agentDeleteBtn.classList.add('disabled');
                    ui.agentDeleteBtn.title = '默认 Agent 不可删除';
                }
                if (ui.agentConfirmDeleteBtn) ui.agentConfirmDeleteBtn.style.display = 'none';
            } else {
                if (ui.agentDeleteBtn) {
                    ui.agentDeleteBtn.disabled = false;
                    ui.agentDeleteBtn.removeAttribute('aria-disabled');
                    ui.agentDeleteBtn.classList.remove('disabled');
                    ui.agentDeleteBtn.title = '';
                }
            }

            if (ui.agentNameInput) ui.agentNameInput.value = agent.name || '';

            if (ui.agentChatSystemPrompt) ui.agentChatSystemPrompt.value = agent.modes.chat.systemPrompt || '';
            if (ui.agentChatUseKbToggle) ui.agentChatUseKbToggle.checked = agent.modes.chat.useKb !== false;

            if (ui.agentT2sSqlSystemPrompt) ui.agentT2sSqlSystemPrompt.value = agent.modes.text2sql.sqlSystemPrompt || '';
            if (ui.agentT2sFixSystemPrompt) ui.agentT2sFixSystemPrompt.value = agent.modes.text2sql.fixSystemPrompt || '';
            if (ui.agentT2sAnalysisSystemPrompt) ui.agentT2sAnalysisSystemPrompt.value = agent.modes.text2sql.analysisSystemPrompt || '';
            if (ui.agentT2sUseKbToggle) ui.agentT2sUseKbToggle.checked = agent.modes.text2sql.useKb !== false;

            setSelectedAgent(agent.id);

            rebuildAgentKbIndex(agent.id);
            renderKbList(agent.id);
        }

        function readFormIntoAgent(agent) {
            agent.name = (ui.agentNameInput?.value || '').trim() || agent.name;

            agent.modes.chat.systemPrompt = ui.agentChatSystemPrompt?.value || '';
            agent.modes.chat.useKb = !!ui.agentChatUseKbToggle?.checked;

            agent.modes.text2sql.sqlSystemPrompt = ui.agentT2sSqlSystemPrompt?.value || '';
            agent.modes.text2sql.fixSystemPrompt = ui.agentT2sFixSystemPrompt?.value || '';
            agent.modes.text2sql.analysisSystemPrompt = ui.agentT2sAnalysisSystemPrompt?.value || '';
            agent.modes.text2sql.useKb = !!ui.agentT2sUseKbToggle?.checked;

            agent.updatedAt = nowIso();
        }

        async function onSave() {
            const agent = findAgent(state.selectedAgentId);
            if (!agent) return;
            resetAgentDeleteConfirmation();
            readFormIntoAgent(agent);
            try {
                await saveAgentsFile();
                populateAgentOptions();
                renderAgentForm(agent.id);
                setStatus('已保存');
                toast('Agent 已保存', 'info', 2000);
            } catch (e) {
                toast('保存失败，请稍后重试', 'warning', 3000);
            }
        }

        async function onNew() {
            resetAgentDeleteConfirmation();
            const newAgent = ensureAgentShape({
                id: uuid('a'),
                name: '新 Agent',
                modes: {
                    chat: { systemPrompt: DEFAULTS.chatSystemPrompt, useKb: true },
                    text2sql: {
                        sqlSystemPrompt: DEFAULTS.text2sqlSqlSystemPrompt,
                        fixSystemPrompt: DEFAULTS.text2sqlFixSystemPrompt,
                        analysisSystemPrompt: DEFAULTS.text2sqlAnalysisSystemPrompt,
                        useKb: true,
                    },
                },
                kb: { items: [] },
                createdAt: nowIso(),
                updatedAt: nowIso(),
            });

            state.agents.push(newAgent);
            try {
                await saveAgentsFile();
                populateAgentOptions();
                renderAgentForm(newAgent.id);
                setStatus('已创建');
                toast('已创建新 Agent', 'info', 2000);
            } catch (e) {
                toast('创建失败，请稍后重试', 'warning', 3000);
            }
        }

        async function onDelete() {
            resetAgentDeleteConfirmation();
            if (state.selectedAgentId === 'default') {
                setStatus('默认 Agent 不可删除');
                toast('默认 Agent 不可删除', 'warning', 2500);
                return;
            }
            const idx = state.agents.findIndex(a => a.id === state.selectedAgentId);
            if (idx < 0) return;
            state.agents.splice(idx, 1);
            state.kbEnginesByAgentId.delete(state.selectedAgentId);
            try {
                await saveAgentsFile();
                populateAgentOptions();
                renderAgentForm('default');
                setStatus('已删除');
                toast('Agent 已删除', 'info', 2000);
                document.dispatchEvent(new CustomEvent('agents-updated'));
            } catch (e) {
                toast('删除失败，请稍后重试', 'warning', 3000);
            }
        }

        function wireCustomSelect() {
            if (!ui.customChatAgentSelect || !ui.chatAgentOptions || !ui.chatAgentSelectText) return;

            const selectRoot = ui.customChatAgentSelect;
            const trigger = selectRoot.querySelector('.custom-select-trigger');
            const close = () => selectRoot.classList.remove('open');
            const toggle = () => {
                if (selectRoot.classList.contains('disabled') || !state.currentChatId) {
                    setStatus(chatAgentHintText());
                    toast(chatAgentHintText(), 'info', 2500);
                    close();
                    return;
                }
                selectRoot.classList.toggle('open');
            };

            trigger?.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                toggle();
            });

            document.addEventListener('click', (e) => {
                if (!selectRoot.contains(e.target)) close();
            });

            ui.chatAgentOptions.addEventListener('click', (e) => {
                const option = e.target.closest('.custom-option');
                if (!option) return;

                if (selectRoot.classList.contains('disabled') || !state.currentChatId) {
                    setStatus(chatAgentHintText());
                    toast(chatAgentHintText(), 'info', 2500);
                    close();
                    return;
                }

                const value = option.dataset.value;
                setSelectedAgent(value);
                renderAgentForm(value);
                close();

                if (state.currentChatId) {
                    document.dispatchEvent(new CustomEvent('chat-agent-changed', {
                        detail: { chatId: state.currentChatId, agentId: value }
                    }));

                    const agent = findAgent(value);
                    toast(`已绑定当前对话 Agent：${agent?.name || '默认 Agent'}`, 'info', 2500);
                }
            });
        }

        async function importKbTextsToAgent(agentId, texts) {
            const agent = findAgent(agentId);
            if (!agent) return;

            const chunks = [];
            (texts || []).forEach(t => chunks.push(...splitToChunks(t)));
            const unique = chunks.filter(Boolean);
            if (!unique.length) return;

            unique.forEach(text => {
                agent.kb.items.push({
                    id: uuid('kb'),
                    text,
                    enabled: true,
                    createdAt: nowIso(),
                });
            });

            agent.updatedAt = nowIso();
            rebuildAgentKbIndex(agent.id);
            await saveAgentsFile();
            renderKbList(agent.id);
        }

        function bindKbUiEvents() {
            ui.agentKbImportPasteBtn?.addEventListener('click', async () => {
                const agent = findAgent(state.selectedAgentId);
                if (!agent) return;
                const text = ui.agentKbPasteInput?.value || '';
                try {
                    await importKbTextsToAgent(agent.id, [text]);
                    if (ui.agentKbPasteInput) ui.agentKbPasteInput.value = '';
                    setStatus('KB 已导入');
                    toast('KB 已导入', 'info', 2000);
                } catch {
                    toast('KB 导入失败，请稍后重试', 'warning', 3000);
                }
            });

            ui.agentKbFileInput?.addEventListener('change', async () => {
                const agent = findAgent(state.selectedAgentId);
                if (!agent) return;
                const files = Array.from(ui.agentKbFileInput.files || []);
                if (!files.length) return;
                try {
                    const texts = [];
                    for (const f of files) {
                        texts.push(await f.text());
                    }
                    await importKbTextsToAgent(agent.id, texts);
                    ui.agentKbFileInput.value = '';
                    setStatus('KB 文件已导入');
                    toast('KB 文件已导入', 'info', 2000);
                } catch {
                    toast('KB 文件导入失败，请稍后重试', 'warning', 3000);
                }
            });

            ui.agentKbRebuildIndexBtn?.addEventListener('click', () => {
                const agent = findAgent(state.selectedAgentId);
                if (!agent) return;
                rebuildAgentKbIndex(agent.id);
                setStatus('KB 索引已重建');
                toast('KB 索引已重建', 'info', 2000);
            });
        }

        function bindEvents() {
            ui.agentSaveBtn?.addEventListener('click', onSave);
            ui.agentNewBtn?.addEventListener('click', onNew);
            ui.agentDeleteBtn?.addEventListener('click', () => {
                if (state.selectedAgentId === 'default') {
                    setStatus('默认 Agent 不可删除');
                    toast('默认 Agent 不可删除', 'warning', 2500);
                    return;
                }
                showAgentDeleteConfirmation();
            });
            ui.agentConfirmDeleteBtn?.addEventListener('click', onDelete);

            document.addEventListener('chat-changed', (e) => {
                const { chatId, chat } = e.detail || {};
                state.currentChatId = chatId || null;
                const agentId = chat?.agentId || 'default';
                resetAgentDeleteConfirmation();
                setSelectedAgent(agentId);
                renderAgentForm(agentId);

                setChatAgentBindingDisabled(!state.currentChatId);
            });

            document.addEventListener('settings-modal-opened', () => {
                resetAgentDeleteConfirmation();
                populateAgentOptions();
                renderAgentForm(state.selectedAgentId);

                setChatAgentBindingDisabled(!state.currentChatId);
            });
        }

        function getEffectiveAgentConfig(agentId) {
            const agent = findAgent(agentId);
            if (!agent) return null;

            // 空值兜底到 DEFAULTS，保证运行时总能拿到合理 prompt
            const chatSystemPromptRaw = normalizeText(agent.modes.chat.systemPrompt);
            const chatSystemPrompt = chatSystemPromptRaw || (agent.id === 'default' ? DEFAULTS.chatSystemPrompt : '');
            const sqlSystemPrompt = normalizeText(agent.modes.text2sql.sqlSystemPrompt) || DEFAULTS.text2sqlSqlSystemPrompt;
            const fixSystemPrompt = normalizeText(agent.modes.text2sql.fixSystemPrompt) || DEFAULTS.text2sqlFixSystemPrompt;
            const analysisSystemPrompt = normalizeText(agent.modes.text2sql.analysisSystemPrompt) || DEFAULTS.text2sqlAnalysisSystemPrompt;

            return {
                id: agent.id,
                name: agent.name,
                chat: {
                    systemPrompt: chatSystemPrompt,
                    useKb: agent.modes.chat.useKb !== false,
                },
                text2sql: {
                    sqlSystemPrompt,
                    fixSystemPrompt,
                    analysisSystemPrompt,
                    useKb: agent.modes.text2sql.useKb !== false,
                },
            };
        }

        function buildKbContext(agentId, query, topK = 6) {
            const agent = findAgent(agentId);
            if (!agent) return '';
            const engine = ensureKbEngine(agent.id);
            if (!engine.docs.length) {
                const texts = (agent.kb?.items || []).filter(it => it.enabled !== false).map(it => it.text).filter(Boolean);
                if (texts.length) engine.rebuild(texts);
            }
            const hits = engine.search(query, topK);
            if (!hits.length) return '';
            const blocks = hits.map((h, idx) => `【KB#${idx + 1}】\n${h.text}`).join('\n\n');
            return `\n\n以下是该 Agent 的知识库检索结果（可能相关）：\n${blocks}\n`;
        }

        async function init() {
            if (state.isInitialized) return;
            state.isInitialized = true;

            ui.chatAgentSelect = el('chatAgentSelect');
            ui.customChatAgentSelect = el('customChatAgentSelect');
            ui.chatAgentSelectText = el('chatAgentSelectText');
            ui.chatAgentOptions = el('chatAgentOptions');

            ui.agentNameInput = el('agentNameInput');
            ui.agentChatSystemPrompt = el('agentChatSystemPrompt');
            ui.agentChatUseKbToggle = el('agentChatUseKbToggle');

            ui.agentT2sSqlSystemPrompt = el('agentT2sSqlSystemPrompt');
            ui.agentT2sFixSystemPrompt = el('agentT2sFixSystemPrompt');
            ui.agentT2sAnalysisSystemPrompt = el('agentT2sAnalysisSystemPrompt');
            ui.agentT2sUseKbToggle = el('agentT2sUseKbToggle');

            ui.agentKbPasteInput = el('agentKbPasteInput');
            ui.agentKbImportPasteBtn = el('agentKbImportPasteBtn');
            ui.agentKbFileInput = el('agentKbFileInput');
            ui.agentKbRebuildIndexBtn = el('agentKbRebuildIndexBtn');
            ui.agentKbList = el('agentKbList');

            ui.agentNewBtn = el('agentNewBtn');
            ui.agentDeleteBtn = el('agentDeleteBtn');
            ui.agentConfirmDeleteBtn = el('agentConfirmDeleteBtn');
            ui.agentSaveBtn = el('agentSaveBtn');
            ui.agentStatus = el('agentStatus');

            await loadAgentsFile();

            // 首次使用：确保会落盘 agents.json（以及补齐默认 Agent 的 Chat 默认提示词）
            if (state.shouldPersistAfterInit) {
                try { await saveAgentsFile(); } catch { /* ignore */ }
            }
            try { await ensureDefaultChatPromptPersisted(); } catch { /* ignore */ }

            populateAgentOptions();
            renderAgentForm(state.selectedAgentId);

            setChatAgentBindingDisabled(!state.currentChatId);

            wireCustomSelect();
            bindKbUiEvents();
            bindEvents();

            setStatus('已加载');
        }

        // 对外 API（renderer.js 使用）
        window.AgentManager = {
            init,
            getAgentById(agentId) {
                return findAgent(agentId);
            },
            getSelectedAgentId() {
                return state.selectedAgentId;
            },
            getEffectiveConfig(agentId) {
                return getEffectiveAgentConfig(agentId || state.selectedAgentId);
            },
            buildKbContext(agentId, query, topK) {
                return buildKbContext(agentId || state.selectedAgentId, query, topK);
            },
        };

        document.addEventListener('DOMContentLoaded', init);
    })();
