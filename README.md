# LLM Chat

基于 Electron 的本地 AI 聊天工具，支持连接 MySQL 数据库进行数据分析。

## 功能特点

- 🤖 与本地 LLM API 对话
- 🗄️ 连接 MySQL 数据库，自动加载完整数据
- 💬 多会话管理，自动保存聊天记录
- 🎨 代码高亮和 Markdown 渲染
- 🖥️ 完全本地化，支持离线使用

## 快速开始

### 前置要求

- Node.js 14+
- 本地 LLM API 服务（默认端口 5000）
- MySQL 数据库（可选）

### 安装运行

```bash
# 安装依赖
npm install

# 启动应用
npm start

# 开发模式（带 DevTools）
npm run dev
```

### 配置 LLM API

确保本地 LLM 服务运行在 `http://127.0.0.1:5000/v1/chat/completions`

## 使用说明

1. **新建对话**：点击左侧"新建对话"按钮
2. **连接数据库**：
   - 点击输入框旁的数据库图标
   - 输入 MySQL 连接信息
   - 选择数据库后确认连接
3. **数据分析**：连接后可直接询问数据相关问题，AI 会基于完整数据回答

## 技术栈

- Electron 28
- MySQL2
- Marked.js（Markdown 渲染）
- Highlight.js（代码高亮）

## 许可证

MIT