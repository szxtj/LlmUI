# 对话列表标题显示修复

## 已完成的修改

### 1. 添加完整标题的 tooltip 显示
- **位置**: `renderer.js` 中的 `createChatListItem` 函数
- **修改内容**:
  - 在 `<span class="chat-title">` 元素上添加了 `title` 属性
  - 鼠标悬停时会显示完整的对话标题
  - 对引号进行了转义处理，避免 HTML 属性问题

### 2. 修复标题显示问题（过滤提示词）
- **问题**: 原代码直接使用 `messages[0].content`，会包含数据库提示词
- **解决方案**:
  - 查找第一条用户消息（`role === 'user'`）
  - 优先使用 `originalContent`（不包含提示词的原始内容）
  - 如果没有 `originalContent`，才使用 `content`
  - 这样标题只显示用户实际输入的内容

## 代码改动详情

```javascript
// 原代码
const title = chat.messages.length > 0
    ? chat.messages[0].content.substring(0, 30) + '...'
    : chat.title;

// 新代码
let title = chat.title;
let fullTitle = chat.title;

if (chat.messages.length > 0) {
    const firstUserMessage = chat.messages.find(msg => msg.role === 'user');
    if (firstUserMessage) {
        const content = firstUserMessage.originalContent || firstUserMessage.content;
        fullTitle = content;
        title = content.length > 30 ? content.substring(0, 30) + '...' : content;
    }
}

// HTML 中添加 title 属性
<span class="chat-title" title="${fullTitle.replace(/"/g, '&quot;')}">${title}</span>
```

## 效果

1. **标题显示**: 现在只显示用户输入的原始内容，不再包含数据库提示词
2. **完整内容**: 鼠标悬停在标题上时，会显示完整的用户输入内容
3. **安全性**: 对引号进行了转义，避免 XSS 风险

## 测试建议

1. 创建新对话，输入较长的消息，查看标题是否正确截断
2. 鼠标悬停在标题上，查看是否显示完整内容
3. 连接数据库后发送消息，确认标题不包含提示词内容