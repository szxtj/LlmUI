# LLM Chat

基于 Electron 的本地 AI 聊天工具，支持连接 MySQL 数据库进行智能数据分析。采用 RAG（检索增强生成）模式，将数据库上下文加载到 AI 提示词中，实现数据查询和分析。

## 版本信息

- 当前版本：2.6.0
- 更新日期：2025-12-24

## 功能特点

### 核心功能

- 🤖 **多模型支持**：支持本地 LLM、Google Gemini
- 🗄️ **数据库智能分析**：连接 MySQL 数据库，自动加载数据结构和内容
- 💬 **多会话管理**：支持多个独立对话，自动保存聊天记录到本地文件
- 🎨 **丰富的渲染支持**：代码高亮、Markdown 渲染、表格显示
- 📦 **文件存储系统**：聊天记录持久化到文件系统，支持导入导出
- 🔁 **单轮独立模式**：模型请求默认不携带历史消息（对话记录仅用于展示与管理）
- 🧠 **Text2SQL + 自动修复**：SELECT 支持自动执行，失败可自动修复并重试（最多 3 次）
- ✅ **写入保护**：INSERT/UPDATE 必须用户点击“确认执行”后才会执行
- 📋 **消息级操作**：AI 回复支持 Copy/Retry；问题消息支持 Copy/Delete（带二次确认）
- 🧑‍💼 **Agent 中心化配置（按对话绑定）**：每个对话绑定一个 Agent；每个 Agent 内分 Chat/Text2SQL 两块，分别配置提示词与是否启用该 Agent 的知识库（KB RAG）
- 🛡️ **Gemini 限流友好处理**：遇到 429（限流/配额）会自动重试（指数退避，最多 3 次），并给出更明确的错误提示

### 界面特性

- 🌓 **深色/浅色模式**：支持主题切换，保护眼睛
- 🪟 **无边框设计**：现代化的自定义标题栏
- ✨ **玻璃拟态效果**：精美的半透明界面设计
- 🎯 **响应式布局**：适配不同屏幕尺寸

### 数据处理模式

- **智能查询模式**：通过 Text2SQL 生成查询语句，实现精准的数据查询和分析
   - RAG（BM25）检索数据库 Schema/样例数据片段，增强 SQL 生成
   - SQL 安全约束：仅允许 SELECT / INSERT / UPDATE（禁止 DELETE / DROP / ALTER / CREATE 等）
   - SELECT 自动添加 LIMIT（默认 200），避免返回过多数据
   - 查询结果支持生成 Chart.js 图表配置并自动渲染

> 说明：**Agent 私有知识库（KB RAG）** 与 **Text2SQL 的数据库检索（DB RAG/BM25）** 是两套独立机制：
> - KB RAG 由 Agent 控制（可分别对 Chat/Text2SQL 开关），用于注入该 Agent 的私有资料。
> - DB RAG 服务于 Text2SQL 的 schema/样例检索，用于增强 SQL 生成与修复。

## 快速开始

### 系统要求

- **操作系统**：Windows 10/11, macOS 10.15+, Linux
- **Node.js**：14.0 或更高版本
- **内存**：建议 4GB 以上（取决于数据库大小）
- **本地 LLM API**：需要在本地运行兼容 OpenAI API 的 LLM 服务

### 前置准备

1. **AI 模型配置**（三选一或组合使用）

   **选项 1：本地 LLM**

   - 确保 LLM API 运行在 `http://127.0.0.1:5000/v1/chat/completions`
   - 支持 OpenAI 兼容的 API 格式
   - 推荐使用 Ollama、LocalAI 等本地 LLM 方案

   **选项 2：Google Gemini**

   - 获取 Gemini API Key（[获取地址](https://aistudio.google.com/app/apikey)）
   - 默认使用 gemini-2.5-flash 模型
   - 支持思考模式（推理强度：medium）

> 默认设置说明：首次启动时如果本地还没有 `storage/settings.json`，应用会用项目根目录的 `default-settings.json` 生成一份写入本地存储目录；开发模式与打包版保持一致。

2. **MySQL 数据库**（可选）
   - MySQL 5.7 或更高版本
   - 确保数据库用户有读取权限

### 安装运行

```bash
# 克隆项目
git clone https://github.com/yourusername/llm-chat.git
cd llm-chat

# 安装依赖
npm install

# 启动应用
npm start

# 开发模式（带 DevTools）
npm run dev
```

### Web 内网部署（初始实现）

已提供第一版纯 Web 运行模式（登录 + 会话 + 后端 API + 前端桥接）：

```bash
# 启动 Web 服务
npm run web:start

# 浏览器访问
http://127.0.0.1:3000
```

默认会自动读取项目根目录 `.env`（不存在时回退到内置默认值）。

默认登录账号（仅开发演示）：`admin / admin123`。

建议在服务器通过环境变量覆盖：

```bash
# 必填：内部账号（逗号分隔）
WEB_USERS="alice:pass1,bob:pass2"

# 可选：服务地址
WEB_HOST=0.0.0.0
WEB_PORT=3000

# 可选：后端统一数据库配置（默认锁定）
WEB_DB_LOCKED=true
WEB_DB_HOST=127.0.0.1
WEB_DB_PORT=3306
WEB_DB_USER=readonly
WEB_DB_PASSWORD=your_password
WEB_DB_NAME=your_database

# 可选：服务器统一托管智谱 GLM Key
ZHIPU_API_KEY=your_zhipu_key
```

也可以直接编辑根目录 `.env`（推荐）：

```bash
WEB_HOST=0.0.0.0
WEB_PORT=3000
WEB_USERS=admin:admin123
ZHIPU_API_KEY=
WEB_DB_LOCKED=true
WEB_DB_HOST=127.0.0.1
WEB_DB_PORT=3306
WEB_DB_USER=root
WEB_DB_PASSWORD=root
WEB_DB_NAME=
```

当前 Web 版本已收敛为单模型模式：仅保留智谱 GLM（`glm-4.7-flash`）。

数据库 RAG 已增强：
- 每表样本行提升到 20 条（用于更稳健的上下文构建）
- 额外抽取列画像（高频值、非空计数、数值/时间范围）以减少“关键信息漏检”

> 说明：当前 Web 版本会将每个用户的数据写入 `storage/web-users/<username>/`，用于实现按用户隔离。
>
> 数据库连接弹窗中的默认 `host/port/user/password` 也会读取 `.env` 的 `WEB_DB_HOST/WEB_DB_PORT/WEB_DB_USER/WEB_DB_PASSWORD`。

## 详细使用指南

### 基础设置

1. **打开设置**：点击右上角齿轮图标进入设置页面
2. **选择模型**：在"模型提供商"中选择本地 LLM 或 Gemini
3. **配置 API**：
   - **本地 LLM**：设置 API 地址（默认：http://127.0.0.1:5000/v1/chat/completions）
   - **Gemini**：输入 API Key，选择模型版本
4. **保存设置**：设置会自动保存到本地文件

> 提示：`default-settings.json` 是“发版默认值”的单一来源；本地首次运行会写入 `storage/settings.json`，之后修改以 `storage/settings.json` 为准。

### Agent 管理（按对话绑定，Agent 内配置提示词 + 知识库）

用途：把“角色设定（提示词）+ 私有资料（知识库）”都收敛到 Agent 里，并且 **每个对话单独绑定一个 Agent**。

1. 选中左侧某个对话（先进入该对话）
2. 打开设置 → **Agent 管理**
3. 在“当前对话 Agent”下拉框选择要绑定的 Agent
4. 编辑该 Agent：
   - Agent 名称
   - **普通对话模式（Chat）**：system prompt + 是否启用该 Agent 的知识库
   - **Text2SQL 模式**：分别配置“生成 SQL / 修复 SQL / 结果分析”三个 system prompt + 是否启用该 Agent 的知识库
   - **该 Agent 的知识库**：支持粘贴导入 / 文件导入（.txt/.md），条目可启用/禁用/删除，支持重建索引
5. 点击“保存”

补充行为说明：

- 未选中任何对话时，“当前对话 Agent”会禁用，并提示先选择对话
- 删除 Agent 需要二次确认（3 秒内再次点击“确认删除”）
- 默认 Agent 不可删除（点击会提示）

> 说明：Agent 绑定会写入该对话的聊天记录中（`chat.agentId`），所以不同对话可以使用不同 Agent。



### 基础对话

1. **启动应用**：运行后会自动打开主界面
2. **新建对话**：点击左侧"新建对话"按钮开始
3. **发送消息**：在底部输入框输入内容，按 Enter 或点击发送按钮
4. **停止生成**：AI 回复时可点击停止按钮中断

> 提示：默认采用“单轮独立模式”，模型请求不会携带历史对话（聊天记录仍会保存到本地文件，便于回看/导出）。

### 数据库连接与分析

1. **连接数据库**

   - 点击输入框左侧的数据库图标
   - 填写连接信息：
     - 主机：默认 localhost
     - 端口：默认 3306
     - 用户名/密码：数据库凭证
   - 点击"连接服务器"获取数据库列表
   - 选择目标数据库
   - 点击"确认连接"

2. **数据分析示例**

   - "帮我分析一下用户表的数据分布"
   - "订单表中最近一个月的销售额是多少"
   - "找出库存不足的商品"
   - "生成用户活跃度报告"

3. **断开连接**
   - 点击已连接的数据库图标（绿色）
   - 在弹出的确认框中再次点击即可断开

### 界面操作

- **主题切换**：点击设置图标，使用深色/浅色模式开关
- **复制代码**：鼠标悬停在代码块上，点击复制按钮
- **复制/重试 AI 回复**：每条 AI 回复下方提供 Copy/Retry 图标按钮
- **复制/删除问题**：每条问题下方提供 Copy/Delete 图标按钮；删除需二次确认（对勾）
- **导出对话**：右键点击对话列表项，选择导出
- **删除对话**：右键点击对话列表项，选择删除

## 项目结构

```
llm-chat/
├── main.js              # Electron 主进程
├── preload.js           # 预加载脚本，提供安全的 IPC 通信
├── web-server.js        # Web 后端入口（登录/会话/API/静态资源）
├── web-bridge.js        # 浏览器端 electronAPI 兼容层
├── login.html           # Web 登录页
├── renderer.js          # 渲染进程主逻辑（2000+ 行）
├── agent-manager.js     # Agent 管理（渲染进程：列表/编辑/按对话绑定 + 按模式提示词 + Agent 私有知识库）
├── default-settings.json # 默认设置（发版默认值单一来源；首次启动写入 storage/settings.json）
├── database.js          # 数据库连接界面逻辑
├── database-handler.js  # 数据库操作处理（MySQL）
├── db-rag.js            # 数据库 RAG（BM25：schema/样例数据检索）
├── gemini-handler.js    # Gemini API 处理器
├── storage-handler.js   # 文件存储处理器
├── settings.js          # 设置管理（支持多模型配置）
├── styles.css           # 样式文件
├── index.html           # 主界面
├── resource/            # 资源文件夹
│   ├── marked.min.js    # Markdown 渲染库
│   ├── highlight.min.js # 代码高亮库
│   ├── github-dark.min.css # 代码高亮主题
│   └── chart.min.js     # 图表库
└── storage/             # 本地存储目录
   ├── chats.json       # 聊天记录
   ├── settings.json    # 用户设置（首次启动由 default-settings.json 生成）
   └── agents.json      # Agent 配置
```

## 技术栈

- **Electron 28**：跨平台桌面应用框架
- **OpenAI SDK 5.11**：统一的 AI 模型接口（支持 Gemini）
- **MySQL2 3.6**：MySQL 数据库连接库
- **Marked.js 11**：Markdown 渲染引擎
- **Highlight.js 11**：代码语法高亮
- **Chart.js**：数据可视化图表
- **原生 CSS3**：现代化界面设计（玻璃拟态效果）

## 注意事项

### 数据安全

- 数据库连接采用安全的参数化查询，防止 SQL 注入
- API Key 保存在本地配置文件中（`storage/settings.json` 或打包后的用户数据目录），请妥善保管
- 数据库连接信息仅保存在内存中，不持久化
- 模型请求默认不携带历史对话内容（单轮独立），降低上下文泄露风险

### 性能优化

- **注意**：数据库数据会完整加载到内存，大型数据库需谨慎使用
- 流式响应：所有模型均支持流式输出，提升响应体验
- 聊天记录自动保存到文件系统，提高读写效率
- 避免在单个对话中加载过多消息

### 隐私保护

- **本地优先**：聊天记录完全保存在本地
- **可选云端**：使用 Gemini 时数据会发送到相应服务
- **本地 LLM**：完全离线运行，无数据外泄风险

## 常见问题

### Q: 无法连接到 LLM API？

A: 请检查：

- **本地 LLM**：确保服务运行在 `http://127.0.0.1:5000/v1/chat/completions`
- **Gemini**：检查 API Key 是否有效，网络是否可访问 Google 服务
- 防火墙是否阻止了连接

### Q: 数据库连接失败？

A: 可能的原因：

- MySQL 服务未启动
- 用户名/密码错误
- 数据库权限不足
- 防火墙阻止了 3306 端口

### Q: 应用无法启动？

A: 尝试：

- 删除 `node_modules` 文件夹后重新运行 `npm install`
- 确保 Node.js 版本 >= 14
- 检查是否有端口冲突

### Q: 如何备份聊天记录？

A: 聊天记录保存在以下位置：

- **开发模式**：项目目录下的 `storage/chats.json`
- **打包后**：用户数据目录（Windows: `%APPDATA%/LLM Chat/storage/chats.json`）
- 可通过右键菜单导出单个对话为 JSON 文件

## 更新日志

### v2.6.0 (2025-12-24)

- ✅ 架构收敛：以 Agent 为中心承载配置
   - 每个 Agent 分 Chat/Text2SQL 两块，分别配置提示词
   - 知识库下沉到每个 Agent（Agent 私有 KB），并可分别控制 Chat/Text2SQL 是否启用
- ✅ 运行时注入统一：普通对话与 Text2SQL 全链路只读取 Agent 配置
- ✅ 清理历史冗余：移除旧版“全局 Prompt/KB 管理”相关代码、IPC 入口与存储读写路径
- ✅ 默认设置统一：引入 `default-settings.json` 作为发版默认值来源，首次启动自动写入 `storage/settings.json`
- ✅ 默认 Agent（Chat）默认提示词更新：未连接数据库时提示用户点击输入框上的按钮进行连接
- ✅ 体验增强：Agent 删除二次确认、默认 Agent 不可删除提示、未选中对话时禁用 Agent 绑定
- ✅ 稳定性：Gemini 429（限流/配额）指数退避重试（最多 3 次）与更友好提示

### v2.5.0 (2025-12-24)

- ✅ 新增提示词管理（旧架构：全局）
- ✅ 新增知识库管理（旧架构：全局）
- ✅ 新增 Agent 管理（按对话绑定）

### v2.4.0 (2025-12)

- ✅ 单轮独立模式：模型请求不携带历史消息
- ✅ AI 回复 Copy/Retry（每条都可重试）
- ✅ 问题 Copy/Delete（带二次确认，删除问答成对内容）
- ✅ smart 模式增强：SELECT 自动执行 + 自动修复重试；INSERT/UPDATE 需确认执行
- ✅ 修复与增强：smart 重试会刷新问题下方的 RAG/schemaPrompt 展示

### v2.3.0 (2025-10)

- ✅ 新增 Google Gemini 模型支持
- ✅ 文件系统存储替代 localStorage
- ✅ 优化流式响应处理

### v2.0.0 beta (2025-01)

- ✅ 基础聊天功能
- ✅ MySQL 数据库集成
- ✅ 本地 LLM 支持

## 开发计划

- [ ] 支持更多数据库类型（PostgreSQL、SQLite）
- [ ] 完善数据可视化功能
- [ ] 支持更多 AI 模型（Claude、文心一言等）
- [ ] 添加插件系统
- [ ] 优化大数据集处理性能（分页、虚拟滚动）
- [ ] 对话记录全文搜索
- [x] Agent 中心化配置（Agent 内含：Chat/Text2SQL 提示词 + 私有知识库）

## 贡献指南

欢迎提交 Issue 和 Pull Request！

1. Fork 本仓库
2. 创建功能分支 (`git checkout -b feature/AmazingFeature`)
3. 提交更改 (`git commit -m 'Add some AmazingFeature'`)
4. 推送到分支 (`git push origin feature/AmazingFeature`)
5. 提交 Pull Request

## 许可证

本项目基于 MIT 许可证开源，详见 [LICENSE](LICENSE) 文件。

## 致谢

- 感谢所有开源项目贡献者
- 特别感谢 Electron、MySQL2、Marked.js 和 Highlight.js 团队

---

如有问题或建议，欢迎提交 [Issue](https://github.com/yourusername/llm-chat/issues) 或联系作者。
