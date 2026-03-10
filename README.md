# SQLChat

SQLChat 是一个基于 Electron 的桌面应用，用于通过 **本地 LLM** 与 MySQL 数据库进行智能问答、Text2SQL 分析和结果解读。仓库名仍然保持为 `LlmUI`，但软件对外名称已经统一为 **SQLChat**。

## 版本信息

- 当前版本：1.0.0
- 更新日期：2026-03-10

## 功能特点

### 核心能力

- 🤖 **仅支持本地 LLM**：只允许接入本地部署、兼容 OpenAI API 的模型服务
- 🗄️ **数据库智能分析**：连接 MySQL 数据库后自动提取 Schema 和样例数据用于辅助理解
- 💬 **多会话管理**：支持多个独立会话，并自动保存聊天记录到本地
- 🧠 **Text2SQL + 自动修复**：生成 SQL、执行失败后自动修复并重试
- 📋 **消息级操作**：支持 Copy / Retry / Delete 等便捷操作
- 🧑‍💼 **Agent 中心化配置**：每个对话可绑定一个 Agent，并配置知识库与提示词
- 🎨 **富文本渲染**：支持 Markdown、代码高亮、表格展示和图表渲染

### 界面体验

- 🌓 深色 / 浅色模式切换
- 🪟 自定义无边框窗口
- ✨ 玻璃拟态风格界面
- 🎯 响应式布局

## 快速开始

### 环境要求

- 操作系统：Windows 10/11、macOS 10.15+、Linux
- Node.js：14.0 或更高版本
- MySQL：5.7 或更高版本（可选）
- 本地 LLM 服务：需提供兼容 OpenAI Chat Completions 的接口

### 本地模型准备

默认地址：`http://127.0.0.1:5000/v1/chat/completions`

可使用如下本地方案对接：

- Ollama
- LocalAI
- 其他兼容 OpenAI API 的本地推理服务

> 首次启动时，如果本地还没有 `storage/settings.json`，应用会使用项目根目录的 `default-settings.json` 生成默认设置。

### 安装运行

```bash
git clone https://github.com/szxtj/LlmUI.git
cd LlmUI
npm install
npm start
```

开发模式：

```bash
npm run dev
```

打包：

```bash
npm run dist
```

## 使用说明

### 基础设置

1. 点击右上角“设置”按钮
2. 配置本地 LLM API 地址
3. 根据需要切换深色 / 浅色模式
4. 设置会自动保存到本地文件

### 基础对话

1. 点击“新建对话”创建会话
2. 在底部输入框中输入问题
3. 按 Enter 或点击发送按钮发起请求
4. 生成过程中可点击停止按钮中断

### 数据库连接与分析

1. 点击输入框左侧数据库图标
2. 输入主机、端口、用户名、密码并连接 MySQL
3. 选择目标数据库后确认连接
4. 直接提出数据分析问题，或使用 Text2SQL 模式生成 SQL

## 项目结构

```text
LlmUI/
├── main.js               # Electron 主进程
├── preload.js            # 预加载脚本，提供安全 IPC
├── renderer.js           # 渲染进程主逻辑
├── agent-manager.js      # Agent 管理与知识库配置
├── default-settings.json # 默认设置（仅保留本地 LLM 配置）
├── database.js           # 数据库连接界面逻辑
├── database-handler.js   # MySQL 数据库操作
├── db-rag.js             # 数据库 RAG（BM25）
├── settings.js           # 设置管理
├── storage-handler.js    # 文件存储处理
├── storage.js            # 本地存储抽象
├── styles.css            # 样式文件
├── index.html            # 主界面
└── resource/             # 前端资源文件
```

## 技术栈

- Electron 28
- MySQL2 3.6
- Marked.js 11
- Highlight.js 11
- Chart.js
- 原生 HTML / CSS / JavaScript

## 数据与隐私说明

- 聊天记录保存在本地文件中
- 数据库连接信息仅存在于运行时内存中，不做持久化
- 模型请求默认不携带历史对话内容（单轮独立）
- 仅支持本地 LLM，可降低云端传输带来的数据泄露风险

聊天记录位置：

- 开发模式：`storage/chats.json`
- 打包后（Windows）：`%APPDATA%/SQLChat/storage/chats.json`

## 更新日志

### v1.0.0 (2026-03-10)

- 软件名称统一为 SQLChat
- 全局版本号统一为 1.0.0
- 完整移除 Gemini 相关配置，仅保留本地 LLM 接入
- 同步更新安装、使用和隐私说明

## 开发计划

- [ ] 支持更多数据库类型（PostgreSQL、SQLite）
- [ ] 完善数据可视化功能
- [ ] 添加插件系统
- [ ] 优化大数据集处理性能（分页、虚拟滚动）
- [ ] 对话记录全文搜索
- [x] Agent 中心化配置（Agent 内含 Chat/Text2SQL 提示词 + 私有知识库）

## 许可证

本项目采用 MIT 许可证，详见 [LICENSE](LICENSE)。
第三方依赖与捆绑资源清单详见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

## 反馈

如有问题或建议，欢迎提交 [Issue](https://github.com/szxtj/LlmUI/issues)。
