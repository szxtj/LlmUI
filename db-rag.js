// 轻量 RAG 检索引擎（渲染进程）
// - 不依赖额外服务/向量库
// - 使用 BM25 做文本检索
// - 面向“数据库结构 + 样例数据”的检索式上下文构建

(function () {
    class DbRagEngine {
        constructor() {
            this.reset();
        }

        reset() {
            this._tableDocs = [];
            this._sampleMap = new Map();
            this._builtFor = null; // { host, database } 仅用于调试/缓存判断
            this._schemaInfo = null;
        }

        /**
         * @param {string} text
         * @returns {string[]}
         */
        tokenize(text) {
            if (!text) return [];

            const raw = String(text);
            const normalized = raw.toLowerCase();

            // 英文/数字/下划线：按词
            const wordTokens = normalized
                .split(/[^a-z0-9_]+/g)
                .filter(Boolean);

            // 额外：识别符拆分（snake_case + camelCase），提升字段/表名匹配
            const idTokens = [];
            const identifiers = raw.match(/[A-Za-z][A-Za-z0-9_]*/g) || [];
            for (const id of identifiers) {
                const full = id.toLowerCase();
                idTokens.push(full);

                // snake_case
                for (const part of full.split('_')) {
                    if (part) idTokens.push(part);
                }

                // camelCase / PascalCase（保留原始大小写进行分割）
                const camelParts = id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/\s+/g);
                for (const p of camelParts) {
                    const t = p.toLowerCase();
                    if (t) idTokens.push(t);
                }
            }

            // 中文：按单字（简单但有效，避免引入分词库）
            const cjkTokens = [];
            for (const ch of normalized) {
                if (/\p{Script=Han}/u.test(ch)) {
                    cjkTokens.push(ch);
                }
            }

            return [...wordTokens, ...idTokens, ...cjkTokens];
        }

        isLikelyBase64(value) {
            if (typeof value !== 'string') return false;
            const text = value.trim();
            if (text.length < 256) return false;
            if (/^data:[^;]+;base64,/i.test(text)) return true;
            if (/\s/.test(text)) return false;
            if (!/^[A-Za-z0-9+/=]+$/.test(text)) return false;
            const body = text.replace(/=+$/, '');
            return body.length > 0 && body.length % 4 !== 1;
        }

        sanitizeRagValue(value, { maxLen = 120 } = {}) {
            if (value === null || value === undefined) return value;

            if (typeof value === 'number' || typeof value === 'boolean') return value;

            const text = String(value);

            const dataUriMatch = text.match(/^data:([^;]+);base64,/i);
            if (dataUriMatch) {
                return `[DATA-URI:${dataUriMatch[1]} omitted len=${text.length}]`;
            }

            if (this.isLikelyBase64(text)) {
                return `[BASE64 omitted len=${text.length}]`;
            }

            if (text.length > maxLen) {
                return `${text.slice(0, maxLen)}…[TRUNCATED:${text.length}]`;
            }

            return text;
        }

        /**
         * 构建索引
         * @param {{connectionInfo?: any, schemaInfo?: any, sampleData?: any}} databaseInfo
         */
        buildIndex(databaseInfo) {
            this.reset();

            if (!databaseInfo || !databaseInfo.schemaInfo) {
                return { success: false, error: 'missing schemaInfo' };
            }

            const schemaInfo = databaseInfo.schemaInfo;
            const sampleData = databaseInfo.sampleData || null;

            this._schemaInfo = schemaInfo;

            this._builtFor = databaseInfo.connectionInfo
                ? { host: databaseInfo.connectionInfo.host, database: databaseInfo.connectionInfo.database }
                : { host: null, database: schemaInfo.database };

            const tableDocs = [];
            const sampleMap = new Map();

            // 每张表一个 metadata 文档（用于按问题匹配相关表）
            for (const table of (schemaInfo.tables || [])) {
                const parts = [];
                parts.push(`table:${table.name}`);
                if (table.comment) parts.push(`comment:${table.comment}`);

                if (Array.isArray(table.columns)) {
                    for (const col of table.columns) {
                        const colParts = [
                            `column:${col.name}`,
                            col.type ? `type:${col.type}` : '',
                            col.key ? `key:${col.key}` : '',
                            col.comment ? `comment:${col.comment}` : ''
                        ].filter(Boolean);
                        parts.push(colParts.join(' '));
                    }
                }

                if (Array.isArray(table.foreignKeys) && table.foreignKeys.length > 0) {
                    for (const fk of table.foreignKeys) {
                        parts.push(`fk:${fk.column}->${fk.referencedTable}.${fk.referencedColumn}`);
                    }
                }

                tableDocs.push({
                    table: table.name,
                    columns: Array.isArray(table.columns) ? table.columns.map(c => c.name).filter(Boolean) : [],
                    text: parts.join('\n')
                });
            }

            // 每表仅保存第一条样例数据
            if (sampleData && Array.isArray(sampleData.tables)) {
                for (const table of sampleData.tables) {
                    const rows = Array.isArray(table.sampleRows) ? table.sampleRows : [];
                    const first = rows[0] || null;
                    sampleMap.set(table.name, first);
                }
            }

            this._tableDocs = tableDocs;
            this._sampleMap = sampleMap;

            return { success: true, docCount: tableDocs.length };
        }

        _buildSchemaOverview({ maxTables = 80, maxColsPerTable = 50, maxChars = 14000 } = {}) {
            const schema = this._schemaInfo;
            if (!schema || !Array.isArray(schema.tables)) return '';

            const tables = schema.tables.slice(0, maxTables);
            let md = `\n\n【MySQL数据库（Schema概览）】${schema.database || ''}\n`;
            md += '说明：RAG 未检索到足够相关片段时，提供精简的全库结构概览，便于模型生成正确 SQL。\n\n';

            for (const table of tables) {
                const cols = Array.isArray(table.columns) ? table.columns.slice(0, maxColsPerTable) : [];
                const colText = cols.map(c => c.name).filter(Boolean).join(', ');
                md += `- ${table.name}: ${colText}${(Array.isArray(table.columns) && table.columns.length > maxColsPerTable) ? ' ...' : ''}\n`;

                if (md.length > maxChars) {
                    md += '\n（已截断：schema 过长）\n';
                    break;
                }
            }

            return md;
        }

        pickRelevantTables(query, maxTables = 6) {
            const text = String(query || '');
            const qTokens = new Set(this.tokenize(text));
            const qLower = text.toLowerCase();

            const scored = this._tableDocs.map(doc => {
                let score = 0;
                const tableLower = String(doc.table || '').toLowerCase();

                if (tableLower && qLower.includes(tableLower)) {
                    score += 20;
                }

                for (const col of doc.columns || []) {
                    const c = String(col || '').toLowerCase();
                    if (!c) continue;
                    if (qLower.includes(c)) score += 6;
                }

                const docTokens = new Set(this.tokenize(doc.text));
                for (const token of qTokens) {
                    if (docTokens.has(token)) score += 1;
                }

                return { table: doc.table, score };
            });

            scored.sort((a, b) => b.score - a.score);
            const positive = scored.filter(item => item.score > 0).slice(0, maxTables);
            if (positive.length > 0) return positive.map(item => item.table);

            // 无明显命中时给少量兜底表
            return scored.slice(0, Math.min(2, scored.length)).map(item => item.table);
        }

        formatFirstRow(tableName) {
            const row = this._sampleMap.get(tableName);
            if (!row || typeof row !== 'object') return '无样例数据';

            const entries = Object.entries(row)
                .slice(0, 30)
                .map(([k, v]) => `${k}=${v === null ? 'NULL' : String(this.sanitizeRagValue(v))}`);

            if (!entries.length) return '无样例数据';
            return entries.join(', ');
        }

        /**
         * 构造给 LLM 的“检索上下文”
         * @param {string} query
         * @param {{database?: string, topK?: number}} options
         */
        buildContext(query, options = {}) {
            const dbName = options.database || this._builtFor?.database || '';
            const schemaOverview = this._buildSchemaOverview();
            const relevantTables = this.pickRelevantTables(query, options.topK ?? 6);

            let md = `\n\n【MySQL数据库（RAG上下文）】${dbName}\n`;
            md += '策略：始终提供全库元数据；并提供与问题可能相关表的“第一条样例数据”。\n';
            md += '请优先基于元数据生成 SQL，如信息不足请明确说明。\n\n';
            md += schemaOverview;

            if (relevantTables.length) {
                md += '\n\n【相关表第一条样例数据】\n';
                for (const tableName of relevantTables) {
                    md += `- ${tableName}: ${this.formatFirstRow(tableName)}\n`;
                }
            }

            return md;
        }

        getBuiltFor() {
            return this._builtFor;
        }
    }

    window.DbRagEngine = DbRagEngine;
    window.dbRagEngine = window.dbRagEngine || new DbRagEngine();
})();
