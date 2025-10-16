# LLM Chat

基于 Electron 的本地 AI 聊天工具，支持连接 MySQL 数据库进行智能数据分析。采用 RAG（检索增强生成）模式，将数据库完整数据加载到 AI 上下文中，实现精准的数据查询和分析。

## 版本信息

- 当前版本：2.3.0
- 更新日期：2025-10

## 功能特点

### 核心功能

- 🤖 **多模型支持**：支持本地 LLM、Google Gemini、智谱 GLM 多种 AI 模型
- 🗄️ **数据库智能分析**：连接 MySQL 数据库，自动加载数据结构和内容
- 💬 **多会话管理**：支持多个独立对话，自动保存聊天记录到本地文件
- 🎨 **丰富的渲染支持**：代码高亮、Markdown 渲染、表格显示
- 🧠 **思考过程可视化**：GLM 模型支持显示 AI 推理思考过程
- � **文件存储系统**：聊天记录持久化到文件系统，支持导入导出

### 界面特性

- 🌓 **深色/浅色模式**：支持主题切换，保护眼睛
- 🪟 **无边框设计**：现代化的自定义标题栏
- ✨ **玻璃拟态效果**：精美的半透明界面设计
- 🎯 **响应式布局**：适配不同屏幕尺寸

### 数据处理模式

- **智能查询模式**：通过 Text2SQL 生成查询语句，实现精准的数据查询和分析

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

   **选项 3：智谱 GLM**

   - 获取智谱 API Key（[获取地址](https://open.bigmodel.cn/)）
   - 默认使用 glm-4.5-flash 模型
   - 完整支持思考模式，可展示详细推理过程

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

## 详细使用指南

### 基础设置

1. **打开设置**：点击右上角齿轮图标进入设置页面
2. **选择模型**：在"模型提供商"中选择本地 LLM、Gemini 或 GLM
3. **配置 API**：
   - **本地 LLM**：设置 API 地址（默认：http://127.0.0.1:5000/v1/chat/completions）
   - **Gemini**：输入 API Key，选择模型版本
   - **GLM**：输入 API Key，选择模型版本
4. **保存设置**：设置会自动保存到本地文件

### 基础对话

1. **启动应用**：运行后会自动打开主界面
2. **新建对话**：点击左侧"新建对话"按钮开始
3. **发送消息**：在底部输入框输入内容，按 Enter 或点击发送按钮
4. **停止生成**：AI 回复时可点击停止按钮中断
5. **查看思考**：使用 GLM 模型时，可点击"思考"标签查看 AI 推理过程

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
- **查看思考过程**：点击 AI 回复中的"思考"标签查看推理过程
- **复制代码**：鼠标悬停在代码块上，点击复制按钮
- **导出对话**：右键点击对话列表项，选择导出
- **删除对话**：右键点击对话列表项，选择删除

## 项目结构

```
llm-chat/
├── main.js              # Electron 主进程
├── preload.js           # 预加载脚本，提供安全的 IPC 通信
├── renderer.js          # 渲染进程主逻辑（2000+ 行）
├── database.js          # 数据库连接界面逻辑
├── database-handler.js  # 数据库操作处理（MySQL）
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
    └── settings.json    # 用户设置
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
- API Key 加密存储在本地配置文件中
- 数据库连接信息仅保存在内存中，不持久化

### 性能优化

- **注意**：数据库数据会完整加载到内存，大型数据库需谨慎使用
- 流式响应：所有模型均支持流式输出，提升响应体验
- 聊天记录自动保存到文件系统，提高读写效率
- 避免在单个对话中加载过多消息

### 隐私保护

- **本地优先**：聊天记录完全保存在本地
- **可选云端**：使用 Gemini/GLM 时数据会发送到相应服务
- **本地 LLM**：完全离线运行，无数据外泄风险

## 常见问题

### Q: 无法连接到 LLM API？

A: 请检查：

- **本地 LLM**：确保服务运行在 `http://127.0.0.1:5000/v1/chat/completions`
- **Gemini**：检查 API Key 是否有效，网络是否可访问 Google 服务
- **GLM**：检查 API Key 是否有效，网络是否正常
- 防火墙是否阻止了连接

### Q: GLM 思考内容不显示？

A: 这是正常的：

- GLM API 使用特殊格式返回思考内容
- 确保在设置中选择了 GLM 模型
- 思考内容会折叠显示，点击"思考"标签展开查看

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

### v2.3.0 (2025-10)

- ✅ 新增智谱 GLM 模型支持
- ✅ 新增 Google Gemini 模型支持
- ✅ 实现思考过程可视化（GLM）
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
