const mysql = require('mysql2/promise');

class DatabaseHandler {
    constructor() {
        this.connection = null;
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

    // 全量数据查询模式已弃用
    /*
    async getDataDump() {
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

            const dataDump = {
                database: this.connection.config.database,
                tables: []
            };

            for (const table of tables) {
                const tableName = table.TABLE_NAME;
                
                // 获取表结构
                const [columns] = await this.connection.execute(`
                    SELECT 
                        COLUMN_NAME,
                        COLUMN_TYPE,
                        COLUMN_KEY
                    FROM information_schema.COLUMNS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = ?
                    ORDER BY ORDINAL_POSITION
                `, [tableName]);

                // 获取表的所有数据（不限制行数）
                // 使用反引号转义表名以防止SQL注入
                const escapedTableName = tableName.replace(/`/g, '``');
                const [rows] = await this.connection.execute(
                    `SELECT * FROM \`${escapedTableName}\``
                );

                // 获取总行数
                const [countResult] = await this.connection.execute(
                    `SELECT COUNT(*) as total FROM \`${escapedTableName}\``
                );
                const totalRows = countResult[0].total;

                dataDump.tables.push({
                    name: tableName,
                    columns: columns.map(col => ({
                        name: col.COLUMN_NAME,
                        type: col.COLUMN_TYPE,
                        key: col.COLUMN_KEY
                    })),
                    data: rows,
                    totalRows: totalRows
                });
            }

            return { success: true, dataDump };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
    */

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
            return { success: true, rows, fields };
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
                
                // 获取样本数据
                const [rows] = await this.connection.execute(
                    `SELECT * FROM \`${escapedTableName}\` LIMIT ?`,
                    [limit]
                );

                // 获取总行数
                const [countResult] = await this.connection.execute(
                    `SELECT COUNT(*) as total FROM \`${escapedTableName}\``
                );
                const totalRows = countResult[0].total;

                sampleData.tables.push({
                    name: tableName,
                    sampleRows: rows,
                    totalRows: totalRows,
                    sampleSize: rows.length
                });
            }

            return { success: true, sampleData };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

module.exports = DatabaseHandler;