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

    async getDataDump(limit = 50) {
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

                // 获取表数据（限制行数）
                // 使用反引号转义表名以防止SQL注入
                const escapedTableName = tableName.replace(/`/g, '``');
                const [rows] = await this.connection.execute(
                    `SELECT * FROM \`${escapedTableName}\` LIMIT ?`,
                    [limit]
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
                    totalRows: totalRows,
                    sampleSize: rows.length
                });
            }

            return { success: true, dataDump };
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
            return { success: true, rows, fields };
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
}

module.exports = DatabaseHandler;