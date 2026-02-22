const mysql = require('mysql2/promise');

class DatabaseHandler {
    constructor() {
        this.connection = null;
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

    sanitizeSampleValue(value, { maxLen = 180 } = {}) {
        if (value === null || value === undefined) return value;

        if (Buffer.isBuffer(value)) {
            return `[BINARY:${value.length} bytes]`;
        }

        if (value instanceof Date) {
            return value.toISOString();
        }

        if (typeof value === 'number' || typeof value === 'boolean') {
            return value;
        }

        if (typeof value === 'object') {
            let serialized = '';
            try {
                serialized = JSON.stringify(value);
            } catch {
                serialized = String(value);
            }

            if (serialized.length > maxLen) {
                return `${serialized.slice(0, maxLen)}…[TRUNCATED:${serialized.length}]`;
            }
            return serialized;
        }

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

    sanitizeSampleRow(row, columnTypeMap) {
        const out = {};
        const binaryTypes = new Set(['blob', 'tinyblob', 'mediumblob', 'longblob', 'binary', 'varbinary']);

        for (const [key, value] of Object.entries(row || {})) {
            const dataType = (columnTypeMap.get(key) || '').toLowerCase();
            if (binaryTypes.has(dataType)) {
                out[key] = '[BINARY COLUMN OMITTED]';
                continue;
            }

            out[key] = this.sanitizeSampleValue(value);
        }

        return out;
    }

    async testConnection(connectionData) {
        try {
            // 创建临时连接来获取数据库列表
            const tempConnection = await mysql.createConnection({
                host: connectionData.host,
                port: connectionData.port || 3306,
                user: connectionData.user,
                password: connectionData.password
            });

            // 获取数据库列表
            const [rows] = await tempConnection.execute('SHOW DATABASES');
            const databases = rows.map(row => Object.values(row)[0])
                .filter(db => !['information_schema', 'mysql', 'performance_schema', 'sys'].includes(db));

            await tempConnection.end();
            return { success: true, databases };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async connect(connectionData) {
        try {
            if (this.connection) {
                await this.connection.end();
            }

            this.connection = await mysql.createConnection({
                host: connectionData.host,
                port: connectionData.port || 3306,
                user: connectionData.user,
                password: connectionData.password,
                database: connectionData.database
            });

            return { success: true };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    async getSchemaInfo() {
        if (!this.connection) {
            return { success: false, error: '未连接到数据库' };
        }

        try {
            const [tables] = await this.connection.execute(`
                SELECT TABLE_NAME 
                FROM information_schema.TABLES 
                WHERE TABLE_SCHEMA = DATABASE()
                ORDER BY TABLE_NAME
            `);

            const schemaInfo = {
                database: this.connection.config.database,
                tables: []
            };

            for (const table of tables) {
                const tableName = table.TABLE_NAME;
                
                // 获取列信息
                const [columns] = await this.connection.execute(`
                    SELECT 
                        COLUMN_NAME,
                        COLUMN_TYPE,
                        COLUMN_KEY,
                        IS_NULLABLE,
                        COLUMN_DEFAULT,
                        EXTRA
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    ORDER BY ORDINAL_POSITION
                `, [tableName]);

                schemaInfo.tables.push({
                    name: tableName,
                    columns: columns.map(col => ({
                        name: col.COLUMN_NAME,
                        type: col.COLUMN_TYPE,
                        key: col.COLUMN_KEY,
                        nullable: col.IS_NULLABLE === 'YES',
                        default: col.COLUMN_DEFAULT,
                        extra: col.EXTRA
                    }))
                });
            }

            return { success: true, schemaInfo };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }



    async disconnect() {
        if (this.connection) {
            await this.connection.end();
            this.connection = null;
        }
        return { success: true };
    }

    async executeQuery(query) {
        if (!this.connection) {
            return { success: false, error: '未连接到数据库' };
        }

        try {
            const [rows, fields] = await this.connection.execute(query);

            // SELECT: rows 为数组；INSERT/UPDATE: rows 为 OkPacket
            if (Array.isArray(rows)) {
                return { success: true, rows, fields };
            }

            const ok = rows || {};
            return {
                success: true,
                rows: [],
                fields: [],
                ok: {
                    affectedRows: ok.affectedRows ?? 0,
                    insertId: ok.insertId ?? 0,
                    changedRows: ok.changedRows ?? 0,
                    warningStatus: ok.warningStatus ?? 0,
                    message: ok.message ?? ''
                }
            };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    // 获取表结构信息
    async getSchemaOnly() {
        if (!this.connection) {
            return { success: false, error: '未连接到数据库' };
        }

        try {
            const [tables] = await this.connection.execute(`
                SELECT 
                    TABLE_NAME,
                    TABLE_COMMENT,
                    ENGINE,
                    TABLE_ROWS
                FROM information_schema.TABLES 
                WHERE TABLE_SCHEMA = DATABASE()
                ORDER BY TABLE_NAME
            `);

            const schemaInfo = {
                database: this.connection.config.database,
                tables: []
            };

            for (const table of tables) {
                const tableName = table.TABLE_NAME;
                
                // 获取详细的列信息
                const [columns] = await this.connection.execute(`
                    SELECT 
                        COLUMN_NAME,
                        COLUMN_TYPE,
                        DATA_TYPE,
                        CHARACTER_MAXIMUM_LENGTH,
                        NUMERIC_PRECISION,
                        NUMERIC_SCALE,
                        COLUMN_KEY,
                        IS_NULLABLE,
                        COLUMN_DEFAULT,
                        EXTRA,
                        COLUMN_COMMENT
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    ORDER BY ORDINAL_POSITION
                `, [tableName]);

                // 获取索引信息
                const [indexes] = await this.connection.execute(`
                    SELECT 
                        INDEX_NAME,
                        NON_UNIQUE,
                        GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) as COLUMNS
                    FROM information_schema.STATISTICS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    GROUP BY INDEX_NAME, NON_UNIQUE
                `, [tableName]);

                // 获取外键信息
                const [foreignKeys] = await this.connection.execute(`
                    SELECT 
                        CONSTRAINT_NAME,
                        COLUMN_NAME,
                        REFERENCED_TABLE_NAME,
                        REFERENCED_COLUMN_NAME
                    FROM information_schema.KEY_COLUMN_USAGE
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    AND REFERENCED_TABLE_NAME IS NOT NULL
                `, [tableName]);

                schemaInfo.tables.push({
                    name: tableName,
                    comment: table.TABLE_COMMENT,
                    engine: table.ENGINE,
                    estimatedRows: table.TABLE_ROWS,
                    columns: columns.map(col => ({
                        name: col.COLUMN_NAME,
                        type: col.COLUMN_TYPE,
                        dataType: col.DATA_TYPE,
                        maxLength: col.CHARACTER_MAXIMUM_LENGTH,
                        numericPrecision: col.NUMERIC_PRECISION,
                        numericScale: col.NUMERIC_SCALE,
                        key: col.COLUMN_KEY,
                        nullable: col.IS_NULLABLE === 'YES',
                        default: col.COLUMN_DEFAULT,
                        extra: col.EXTRA,
                        comment: col.COLUMN_COMMENT
                    })),
                    indexes: indexes.map(idx => ({
                        name: idx.INDEX_NAME,
                        unique: idx.NON_UNIQUE === 0,
                        columns: idx.COLUMNS
                    })),
                    foreignKeys: foreignKeys.map(fk => ({
                        name: fk.CONSTRAINT_NAME,
                        column: fk.COLUMN_NAME,
                        referencedTable: fk.REFERENCED_TABLE_NAME,
                        referencedColumn: fk.REFERENCED_COLUMN_NAME
                    }))
                });
            }

            return { success: true, schemaInfo };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }

    // 获取样本数据（每个表前5行）
    async getSampleData(limit = 5) {
        if (!this.connection) {
            return { success: false, error: '未连接到数据库' };
        }

        try {
            const safeLimit = (() => {
                const n = Number(limit);
                if (!Number.isFinite(n)) return 1;
                const i = Math.floor(n);
                // 夹取范围，避免过大读取
                if (i < 1) return 1;
                if (i > 5) return 5;
                return i;
            })();

            const [tables] = await this.connection.execute(`
                SELECT TABLE_NAME 
                FROM information_schema.TABLES 
                WHERE TABLE_SCHEMA = DATABASE()
                ORDER BY TABLE_NAME
            `);

            const sampleData = {
                database: this.connection.config.database,
                tables: []
            };

            for (const table of tables) {
                const tableName = table.TABLE_NAME;
                
                // 使用反引号转义表名以防止SQL注入
                const escapedTableName = tableName.replace(/`/g, '``');
                
                const [columnMeta] = await this.connection.execute(
                    `
                    SELECT COLUMN_NAME, DATA_TYPE
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    ORDER BY ORDINAL_POSITION
                `,
                    [tableName]
                );

                const columnTypeMap = new Map((columnMeta || []).map(col => [col.COLUMN_NAME, col.DATA_TYPE]));

                // 获取样本数据
                // 注意：部分 MySQL 版本/驱动组合对 LIMIT ? 预处理参数支持不佳，会报
                // "Incorrect arguments to mysqld_stmt_execute"，因此这里使用安全整数内联。
                const [rows] = await this.connection.execute(
                    `SELECT * FROM \`${escapedTableName}\` LIMIT ${safeLimit}`
                );
                const sanitizedRows = (rows || []).map(row => this.sanitizeSampleRow(row, columnTypeMap));

                // 获取总行数
                const [countResult] = await this.connection.execute(
                    `SELECT COUNT(*) as total FROM \`${escapedTableName}\``
                );
                const totalRows = countResult[0].total;

                sampleData.tables.push({
                    name: tableName,
                    sampleRows: sanitizedRows,
                    totalRows: totalRows,
                    sampleSize: sanitizedRows.length
                });
            }

            return { success: true, sampleData };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

module.exports = DatabaseHandler;