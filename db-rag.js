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
            this._docs = [];
            this._docFreq = new Map(); // term -> df
            this._avgDocLen = 0;
            this._builtFor = null; // { host, database } 仅用于调试/缓存判断
            this._schemaInfo = null;

            // BM25 参数
            this._k1 = 1.5;
            this._b = 0.75;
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

            const docs = [];

            // 每张表一个 doc：表名 + 备注 + 重要字段 + 外键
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

                docs.push({
                    id: `table:${table.name}`,
                    type: 'table',
                    table: table.name,
                    text: parts.join('\n')
                });
            }

            // 样例数据 doc：每表一个 doc，拼接少量 key=value
            if (sampleData && Array.isArray(sampleData.tables)) {
                for (const table of sampleData.tables) {
                    const rows = Array.isArray(table.sampleRows) ? table.sampleRows : [];
                    if (rows.length === 0) continue;

                    const rowSnippets = rows.slice(0, 3).map((row) => {
                        const entries = Object.entries(row)
                            .slice(0, 8)
                            .map(([k, v]) => `${k}=${v === null ? 'NULL' : String(v)}`);
                        return entries.join(', ');
                    });

                    docs.push({
                        id: `sample:${table.name}`,
                        type: 'sample',
                        table: table.name,
                        text: `table:${table.name}\n` + rowSnippets.join('\n')
                    });
                }
            }

            // 建 doc 统计信息
            let totalLen = 0;
            for (const doc of docs) {
                const tokens = this.tokenize(doc.text);
                const tf = new Map();
                for (const t of tokens) tf.set(t, (tf.get(t) || 0) + 1);

                doc._tokens = tokens;
                doc._tf = tf;
                doc._len = tokens.length;

                totalLen += doc._len;

                // df
                for (const term of tf.keys()) {
                    this._docFreq.set(term, (this._docFreq.get(term) || 0) + 1);
                }
            }

            this._docs = docs;
            this._avgDocLen = docs.length ? totalLen / docs.length : 0;

            return { success: true, docCount: docs.length };
        }

        _buildSchemaOverview({ maxTables = 30, maxColsPerTable = 20, maxChars = 6000 } = {}) {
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

        _idf(term) {
            const N = this._docs.length || 1;
            const df = this._docFreq.get(term) || 0;
            // BM25 idf（加 0.5 平滑）
            return Math.log(1 + (N - df + 0.5) / (df + 0.5));
        }

        /**
         * @param {string} query
         * @param {{topK?: number}} options
         */
        search(query, options = {}) {
            const topK = options.topK ?? 6;
            if (!this._docs.length) return [];

            const qTokens = this.tokenize(query);
            if (!qTokens.length) return [];

            // query term 去重，避免重复加权
            const qTerms = Array.from(new Set(qTokens));

            const scored = [];
            for (const doc of this._docs) {
                let score = 0;
                const dl = doc._len || 0;
                const denomNorm = this._avgDocLen ? (1 - this._b + this._b * (dl / this._avgDocLen)) : 1;

                for (const term of qTerms) {
                    const f = doc._tf.get(term) || 0;
                    if (!f) continue;

                    const idf = this._idf(term);
                    const num = f * (this._k1 + 1);
                    const den = f + this._k1 * denomNorm;
                    score += idf * (num / den);
                }

                if (score > 0) {
                    scored.push({ doc, score });
                }
            }

            scored.sort((a, b) => b.score - a.score);
            return scored.slice(0, topK);
        }

        /**
         * 构造给 LLM 的“检索上下文”
         * @param {string} query
         * @param {{database?: string, topK?: number}} options
         */
        buildContext(query, options = {}) {
            const topK = options.topK ?? 6;
            const results = this.search(query, { topK });

            // 兜底：若检索为空，或相关性很弱，则返回 schema 概览，避免“完全没信息”
            if (!results.length) {
                return this._buildSchemaOverview();
            }

            const bestScore = results[0]?.score ?? 0;
            if (bestScore < 0.6) {
                // 仍返回检索片段，但附带 schema 概览作为补充
                const fallback = this._buildSchemaOverview();
                if (fallback) {
                    // 先给检索片段，后补全局概览
                    // 注意：后面会继续构造 md；这里先留着最后拼接
                    options._schemaFallback = fallback;
                }
            }

            // 按表聚合，优先把 table doc 放在前面
            const byTable = new Map();
            for (const { doc, score } of results) {
                const tableName = doc.table || 'unknown';
                if (!byTable.has(tableName)) byTable.set(tableName, []);
                byTable.get(tableName).push({ doc, score });
            }

            const dbName = options.database || this._builtFor?.database || '';
            let md = `\n\n【MySQL数据库（RAG检索上下文）】${dbName}\n`;
            md += `检索说明：以下内容为根据用户问题从数据库结构/样例数据中检索到的相关片段（Top ${topK}）。\n`;
            md += `请仅基于这些片段生成SQL或分析，若信息不足请向用户追问。\n\n`;

            for (const [tableName, items] of byTable.entries()) {
                md += `### 表：${tableName}\n`;

                // 先输出 table doc（若有）
                const tableDoc = items.find(i => i.doc.type === 'table');
                if (tableDoc) {
                    md += `结构要点：\n\n`;
                    md += '```\n' + tableDoc.doc.text.trim() + '\n```\n\n';
                }

                // 再输出 sample doc（若有）
                const sampleDoc = items.find(i => i.doc.type === 'sample');
                if (sampleDoc) {
                    md += `样例数据：\n\n`;
                    md += '```\n' + sampleDoc.doc.text.trim() + '\n```\n\n';
                }
            }

            if (options._schemaFallback) {
                md += options._schemaFallback;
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
