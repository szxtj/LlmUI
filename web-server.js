const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const DatabaseHandler = require('./database-handler');
const geminiHandler = require('./gemini-handler');
const zhipuHandler = require('./zhipu-handler');

function loadEnvFile(filePath) {
    if (!fs.existsSync(filePath)) return;

    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split(/\r?\n/);

    lines.forEach((rawLine) => {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) return;

        const sepIndex = line.indexOf('=');
        if (sepIndex <= 0) return;

        const key = line.slice(0, sepIndex).trim();
        if (!key || process.env[key] !== undefined) return;

        let value = line.slice(sepIndex + 1).trim();

        if (
            (value.startsWith('"') && value.endsWith('"')) ||
            (value.startsWith("'") && value.endsWith("'"))
        ) {
            value = value.slice(1, -1);
        }

        process.env[key] = value;
    });
}

loadEnvFile(path.join(__dirname, '.env'));

const HOST = process.env.WEB_HOST || '0.0.0.0';
const PORT = Number(process.env.WEB_PORT || 3000);
const ROOT_DIR = __dirname;
const USER_STORAGE_ROOT = path.join(ROOT_DIR, 'storage', 'web-users');
const DEFAULT_SETTINGS_PATH = path.join(ROOT_DIR, 'default-settings.json');

const SESSION_COOKIE = 'llmui_sid';
const sessions = new Map();
const dbHandlers = new Map();

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
if (GEMINI_API_KEY) {
    geminiHandler.updateApiKey(GEMINI_API_KEY);
}

const ZHIPU_API_KEY = process.env.ZHIPU_API_KEY || process.env.ZAI_API_KEY || '';
if (ZHIPU_API_KEY) {
    zhipuHandler.updateApiKey(ZHIPU_API_KEY);
}

const DB_LOCKED = String(process.env.WEB_DB_LOCKED || 'true') !== 'false';
const DB_BASE_CONFIG = {
    host: process.env.WEB_DB_HOST || process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.WEB_DB_PORT || process.env.DB_PORT || 3306),
    user: process.env.WEB_DB_USER || process.env.DB_USER || '',
    password: process.env.WEB_DB_PASSWORD || process.env.DB_PASSWORD || '',
    database: process.env.WEB_DB_NAME || process.env.DB_NAME || ''
};

function ensureDir(dirPath) {
    if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
    }
}

ensureDir(USER_STORAGE_ROOT);

function parseUsers() {
    const raw = process.env.WEB_USERS;
    if (!raw) {
        return [{ username: 'admin', password: 'admin123' }];
    }

    return raw
        .split(',')
        .map(pair => pair.trim())
        .filter(Boolean)
        .map(pair => {
            const [username, ...passwordParts] = pair.split(':');
            return {
                username: (username || '').trim(),
                password: passwordParts.join(':').trim()
            };
        })
        .filter(item => item.username && item.password);
}

const USERS = parseUsers();

function readJsonFile(filePath, defaultValue = null) {
    try {
        if (!fs.existsSync(filePath)) return defaultValue;
        const content = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(content);
    } catch {
        return defaultValue;
    }
}

function writeJsonFile(filePath, data) {
    try {
        const tmpPath = `${filePath}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tmpPath, filePath);
        return true;
    } catch {
        return false;
    }
}

function parseCookies(req) {
    const cookieHeader = req.headers.cookie || '';
    const cookies = {};
    cookieHeader.split(';').forEach(pair => {
        const [name, ...rest] = pair.split('=');
        if (!name) return;
        cookies[name.trim()] = decodeURIComponent(rest.join('=').trim() || '');
    });
    return cookies;
}

function json(res, statusCode, payload, headers = {}) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        ...headers
    });
    res.end(JSON.stringify(payload));
}

function redirect(res, location) {
    res.writeHead(302, { Location: location });
    res.end();
}

function parseBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', chunk => chunks.push(chunk));
        req.on('end', () => {
            if (chunks.length === 0) {
                resolve({});
                return;
            }
            const raw = Buffer.concat(chunks).toString('utf8');
            try {
                resolve(raw ? JSON.parse(raw) : {});
            } catch (error) {
                reject(error);
            }
        });
        req.on('error', reject);
    });
}

function contentTypeByExt(ext) {
    switch (ext) {
        case '.html': return 'text/html; charset=utf-8';
        case '.js': return 'application/javascript; charset=utf-8';
        case '.css': return 'text/css; charset=utf-8';
        case '.json': return 'application/json; charset=utf-8';
        case '.svg': return 'image/svg+xml';
        case '.png': return 'image/png';
        case '.jpg':
        case '.jpeg': return 'image/jpeg';
        case '.ico': return 'image/x-icon';
        default: return 'application/octet-stream';
    }
}

function sanitizeUsername(username) {
    return String(username || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

class UserStorage {
    constructor(username) {
        const safeName = sanitizeUsername(username);
        this.userPath = path.join(USER_STORAGE_ROOT, safeName);
        ensureDir(this.userPath);
    }

    getChatFilePath() {
        return path.join(this.userPath, 'chats.json');
    }

    getSettingsFilePath() {
        return path.join(this.userPath, 'settings.json');
    }

    getAgentsFilePath() {
        return path.join(this.userPath, 'agents.json');
    }

    getAllChats() {
        return readJsonFile(this.getChatFilePath(), []);
    }

    getChat(chatId) {
        return this.getAllChats().find(chat => chat.id === chatId) || null;
    }

    saveChat(chatData) {
        const chats = this.getAllChats();
        const index = chats.findIndex(chat => chat.id === chatData.id);

        if (index >= 0) {
            chats[index] = {
                ...chats[index],
                ...chatData,
                updatedAt: new Date().toISOString()
            };
        } else {
            chats.unshift({
                ...chatData,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
            });
        }

        chats.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
        return writeJsonFile(this.getChatFilePath(), chats);
    }

    deleteChat(chatId) {
        const chats = this.getAllChats().filter(chat => chat.id !== chatId);
        return writeJsonFile(this.getChatFilePath(), chats);
    }

    clearAllChats() {
        return writeJsonFile(this.getChatFilePath(), []);
    }

    loadSettings() {
        const existing = readJsonFile(this.getSettingsFilePath(), null);
        if (existing) return existing;
        const defaults = readJsonFile(DEFAULT_SETTINGS_PATH, null);
        if (defaults) {
            writeJsonFile(this.getSettingsFilePath(), defaults);
            return defaults;
        }
        return null;
    }

    saveSettings(settings) {
        return writeJsonFile(this.getSettingsFilePath(), settings);
    }

    loadAgents() {
        return readJsonFile(this.getAgentsFilePath(), null);
    }

    saveAgents(agents) {
        return writeJsonFile(this.getAgentsFilePath(), agents);
    }

    migrateFromLocalStorage(type, data) {
        if (type === 'chats' && !fs.existsSync(this.getChatFilePath())) {
            return writeJsonFile(this.getChatFilePath(), data);
        }
        if (type === 'settings' && !fs.existsSync(this.getSettingsFilePath())) {
            return writeJsonFile(this.getSettingsFilePath(), data);
        }
        return false;
    }
}

function resolveDbConfig(connectionData = {}) {
    if (DB_LOCKED) {
        return {
            host: DB_BASE_CONFIG.host,
            port: DB_BASE_CONFIG.port,
            user: DB_BASE_CONFIG.user,
            password: DB_BASE_CONFIG.password,
            database: DB_BASE_CONFIG.database || connectionData.database || ''
        };
    }
    return {
        host: connectionData.host,
        port: connectionData.port || 3306,
        user: connectionData.user,
        password: connectionData.password,
        database: connectionData.database || ''
    };
}

function requireAuth(req, res) {
    const cookies = parseCookies(req);
    const sessionId = cookies[SESSION_COOKIE];
    const session = sessionId ? sessions.get(sessionId) : null;
    if (!session) {
        json(res, 401, { success: false, error: 'Unauthorized' });
        return null;
    }
    return session;
}

function getDbHandlerForUser(username) {
    if (!dbHandlers.has(username)) {
        dbHandlers.set(username, new DatabaseHandler());
    }
    return dbHandlers.get(username);
}

async function handleAuthRoutes(req, res, urlObj) {
    if (req.method === 'POST' && urlObj.pathname === '/api/auth/login') {
        try {
            const body = await parseBody(req);
            const username = String(body.username || '').trim();
            const password = String(body.password || '').trim();

            const matched = USERS.find(user => user.username === username && user.password === password);
            if (!matched) {
                json(res, 401, { success: false, error: '用户名或密码错误' });
                return true;
            }

            const sessionId = crypto.randomBytes(24).toString('hex');
            sessions.set(sessionId, { username, createdAt: Date.now() });

            json(
                res,
                200,
                { success: true, user: { username } },
                {
                    'Set-Cookie': `${SESSION_COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 12}`
                }
            );
            return true;
        } catch {
            json(res, 400, { success: false, error: '无效请求' });
            return true;
        }
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/auth/logout') {
        const cookies = parseCookies(req);
        const sessionId = cookies[SESSION_COOKIE];
        if (sessionId) {
            const session = sessions.get(sessionId);
            if (session) {
                const dbHandler = dbHandlers.get(session.username);
                if (dbHandler) {
                    await dbHandler.disconnect().catch(() => {});
                }
            }
            sessions.delete(sessionId);
        }

        json(
            res,
            200,
            { success: true },
            { 'Set-Cookie': `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0` }
        );
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/auth/me') {
        const session = requireAuth(req, res);
        if (!session) return true;
        json(res, 200, { success: true, user: { username: session.username } });
        return true;
    }

    return false;
}

async function handleStorageRoutes(req, res, urlObj) {
    if (!urlObj.pathname.startsWith('/api/storage/')) return false;
    const session = requireAuth(req, res);
    if (!session) return true;

    const storage = new UserStorage(session.username);
    const chatMatch = urlObj.pathname.match(/^\/api\/storage\/chats\/([^/]+)$/);

    if (req.method === 'GET' && urlObj.pathname === '/api/storage/chats') {
        json(res, 200, storage.getAllChats());
        return true;
    }

    if (req.method === 'GET' && chatMatch) {
        const chatId = decodeURIComponent(chatMatch[1]);
        json(res, 200, storage.getChat(chatId));
        return true;
    }

    if (req.method === 'PUT' && urlObj.pathname === '/api/storage/chats') {
        const body = await parseBody(req);
        json(res, 200, storage.saveChat(body));
        return true;
    }

    if (req.method === 'DELETE' && chatMatch) {
        const chatId = decodeURIComponent(chatMatch[1]);
        json(res, 200, storage.deleteChat(chatId));
        return true;
    }

    if (req.method === 'DELETE' && urlObj.pathname === '/api/storage/chats') {
        json(res, 200, storage.clearAllChats());
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/storage/settings') {
        json(res, 200, storage.loadSettings());
        return true;
    }

    if (req.method === 'PUT' && urlObj.pathname === '/api/storage/settings') {
        const body = await parseBody(req);
        json(res, 200, storage.saveSettings(body));
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/storage/agents') {
        json(res, 200, storage.loadAgents());
        return true;
    }

    if (req.method === 'PUT' && urlObj.pathname === '/api/storage/agents') {
        const body = await parseBody(req);
        json(res, 200, storage.saveAgents(body));
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/storage/migrate') {
        const body = await parseBody(req);
        json(res, 200, storage.migrateFromLocalStorage(body.type, body.data));
        return true;
    }

    json(res, 404, { success: false, error: 'Not Found' });
    return true;
}

async function handleDbRoutes(req, res, urlObj) {
    if (!urlObj.pathname.startsWith('/api/db/')) return false;
    const session = requireAuth(req, res);
    if (!session) return true;

    const dbHandler = getDbHandlerForUser(session.username);

    if (req.method === 'POST' && urlObj.pathname === '/api/db/test-connection') {
        const body = await parseBody(req);
        const config = resolveDbConfig(body || {});
        const result = await dbHandler.testConnection(config);
        if (result.success && DB_LOCKED && DB_BASE_CONFIG.database) {
            result.databases = [DB_BASE_CONFIG.database];
        }
        json(res, 200, result);
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/db/connect') {
        const body = await parseBody(req);
        const config = resolveDbConfig(body || {});
        const result = await dbHandler.connect(config);
        json(res, 200, result);
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/db/disconnect') {
        json(res, 200, await dbHandler.disconnect());
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/db/execute-query') {
        const body = await parseBody(req);
        json(res, 200, await dbHandler.executeQuery(body.query || ''));
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/db/schema') {
        json(res, 200, await dbHandler.getSchemaInfo());
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/db/schema-only') {
        json(res, 200, await dbHandler.getSchemaOnly());
        return true;
    }

    if (req.method === 'GET' && urlObj.pathname === '/api/db/sample-data') {
        const limit = Number(urlObj.searchParams.get('limit') || 5);
        json(res, 200, await dbHandler.getSampleData(limit));
        return true;
    }

    json(res, 404, { success: false, error: 'Not Found' });
    return true;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function isRateLimit429(err) {
    if (!err) return false;
    if (err.status === 429) return true;
    if (err.code === 429) return true;
    return /\b429\b/.test(String(err.message || ''));
}

async function withRateLimitRetry(fn, { maxAttempts = 3, baseDelayMs = 800 } = {}) {
    let lastError;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;
            if (!isRateLimit429(error) || attempt === maxAttempts) {
                throw error;
            }
            const backoff = baseDelayMs * Math.pow(2, attempt - 1);
            const jitter = Math.floor(Math.random() * 200);
            await sleep(backoff + jitter);
        }
    }
    throw lastError;
}

async function handleGeminiRoutes(req, res, urlObj) {
    if (!urlObj.pathname.startsWith('/api/gemini/')) return false;
    const session = requireAuth(req, res);
    if (!session) return true;

    if (req.method === 'GET' && urlObj.pathname === '/api/gemini/check') {
        json(res, 200, { initialized: geminiHandler.isInitialized() });
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/gemini/update-key') {
        json(res, 200, { initialized: geminiHandler.isInitialized(), managedByServer: true });
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/gemini/chat') {
        try {
            if (!geminiHandler.isInitialized()) {
                throw new Error('Gemini API not initialized. Please set GEMINI_API_KEY on server.');
            }
            const body = await parseBody(req);
            const result = await withRateLimitRetry(() => geminiHandler.chat(body.messages || [], body.options || {}));
            json(res, 200, { success: true, content: result });
        } catch (error) {
            json(res, 500, { success: false, error: error.message });
        }
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/gemini/chat-stream') {
        try {
            if (!geminiHandler.isInitialized()) {
                throw new Error('Gemini API not initialized. Please set GEMINI_API_KEY on server.');
            }
            const body = await parseBody(req);
            const chunks = await withRateLimitRetry(async () => {
                const stream = await geminiHandler.chatStream(body.messages || [], body.options || {});
                const all = [];
                for await (const chunk of stream) all.push(chunk);
                return all;
            });
            json(res, 200, { success: true, chunks });
        } catch (error) {
            json(res, 500, { success: false, error: error.message });
        }
        return true;
    }

    json(res, 404, { success: false, error: 'Not Found' });
    return true;
}

async function handleZhipuRoutes(req, res, urlObj) {
    if (!urlObj.pathname.startsWith('/api/zhipu/')) return false;
    const session = requireAuth(req, res);
    if (!session) return true;

    if (req.method === 'GET' && urlObj.pathname === '/api/zhipu/check') {
        json(res, 200, { initialized: zhipuHandler.isInitialized() });
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/zhipu/update-key') {
        json(res, 200, { initialized: zhipuHandler.isInitialized(), managedByServer: true });
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/zhipu/chat') {
        try {
            if (!zhipuHandler.isInitialized()) {
                throw new Error('Zhipu API not initialized. Please set ZHIPU_API_KEY on server.');
            }
            const body = await parseBody(req);
            const result = await withRateLimitRetry(() => zhipuHandler.chat(body.messages || [], body.options || {}));
            json(res, 200, { success: true, content: result });
        } catch (error) {
            json(res, 500, { success: false, error: error.message });
        }
        return true;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/zhipu/chat-stream') {
        try {
            if (!zhipuHandler.isInitialized()) {
                throw new Error('Zhipu API not initialized. Please set ZHIPU_API_KEY on server.');
            }
            const body = await parseBody(req);
            const chunks = await withRateLimitRetry(async () => {
                const stream = await zhipuHandler.chatStream(body.messages || [], body.options || {});
                const all = [];
                for await (const chunk of stream) all.push(chunk);
                return all;
            });
            json(res, 200, { success: true, chunks });
        } catch (error) {
            json(res, 500, { success: false, error: error.message });
        }
        return true;
    }

    json(res, 404, { success: false, error: 'Not Found' });
    return true;
}

async function handleConfigRoutes(req, res, urlObj) {
    if (!urlObj.pathname.startsWith('/api/config/')) return false;
    const session = requireAuth(req, res);
    if (!session) return true;

    if (req.method === 'GET' && urlObj.pathname === '/api/config/db-defaults') {
        json(res, 200, {
            host: DB_BASE_CONFIG.host || 'localhost',
            port: Number(DB_BASE_CONFIG.port || 3306),
            user: DB_BASE_CONFIG.user || 'root',
            password: DB_BASE_CONFIG.password || 'root'
        });
        return true;
    }

    json(res, 404, { success: false, error: 'Not Found' });
    return true;
}

function serveFile(res, absolutePath) {
    if (!absolutePath.startsWith(ROOT_DIR)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
    }

    if (!fs.existsSync(absolutePath) || fs.statSync(absolutePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
    }

    const ext = path.extname(absolutePath).toLowerCase();
    res.writeHead(200, {
        'Content-Type': contentTypeByExt(ext),
        'Cache-Control': 'no-cache'
    });
    fs.createReadStream(absolutePath).pipe(res);
}

async function requestHandler(req, res) {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS') {
        res.writeHead(204, {
            'Access-Control-Allow-Origin': req.headers.origin || '*',
            'Access-Control-Allow-Credentials': 'true',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS'
        });
        res.end();
        return;
    }

    if (await handleAuthRoutes(req, res, urlObj)) return;
    if (await handleStorageRoutes(req, res, urlObj)) return;
    if (await handleDbRoutes(req, res, urlObj)) return;
    if (await handleGeminiRoutes(req, res, urlObj)) return;
    if (await handleZhipuRoutes(req, res, urlObj)) return;
    if (await handleConfigRoutes(req, res, urlObj)) return;

    if (req.method === 'GET' && (urlObj.pathname === '/' || urlObj.pathname === '/index.html')) {
        const cookies = parseCookies(req);
        const session = cookies[SESSION_COOKIE] ? sessions.get(cookies[SESSION_COOKIE]) : null;
        if (!session) {
            redirect(res, '/login');
            return;
        }
        serveFile(res, path.join(ROOT_DIR, 'index.html'));
        return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/login') {
        serveFile(res, path.join(ROOT_DIR, 'login.html'));
        return;
    }

    if (req.method === 'GET') {
        const relativePath = decodeURIComponent(urlObj.pathname).replace(/^\/+/, '');
        const absolutePath = path.join(ROOT_DIR, relativePath);
        serveFile(res, absolutePath);
        return;
    }

    res.writeHead(404);
    res.end('Not Found');
}

const server = http.createServer((req, res) => {
    requestHandler(req, res).catch(error => {
        console.error('[web-server] request failed:', error);
        json(res, 500, { success: false, error: 'Internal server error' });
    });
});

server.listen(PORT, HOST, () => {
    console.log(`[web-server] listening on http://${HOST}:${PORT}`);
    console.log(`[web-server] users: ${USERS.map(u => u.username).join(', ')}`);
    if (!process.env.WEB_USERS) {
        console.log('[web-server] default credentials: admin / admin123 (please override WEB_USERS)');
    }
    if (DB_LOCKED) {
        console.log('[web-server] DB config locked by server env');
    }
});
