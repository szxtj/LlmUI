# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

LLM Chat is an Electron-based desktop application that provides a chat interface with **multiple AI model support** (Local LLM, Google Gemini, Zhipu GLM) and MySQL database integration. The app operates as a RAG (Retrieval-Augmented Generation) system, loading complete database data into the AI context for accurate analysis.

**Current Version**: 2.3.0 (October 2025)

## Key Commands

```bash
# Install dependencies
npm install

# Start the application
npm start

# Start in development mode (with DevTools)
npm run dev
```

Note: No testing or linting scripts are configured.

## Architecture

### Core Application Flow

1. **Electron Main Process** (`main.js`) creates frameless window and sets up IPC channels
2. **Renderer Process** (`renderer.js` - 2000+ lines) handles chat UI and multi-model LLM communication
3. **Model Handlers**:
   - `gemini-handler.js`: Google Gemini API integration via OpenAI SDK
   - GLM: Direct API integration in renderer.js with thinking mode support
   - Local LLM: OpenAI-compatible API calls
4. **Database Connection** (`database.js` + `database-handler.js`) manages MySQL connection and data loading
5. **Storage** (`storage-handler.js`) manages file-based persistence in `storage/` directory
6. **Data Flow**: Database → Full data dump → System prompt → LLM context → AI response

### IPC Communication Pattern

```
Renderer ←→ Preload (contextBridge) ←→ Main Process ←→ DatabaseHandler
```

- All database operations go through IPC for security
- Window controls (min/max/close) use IPC handlers
- Database connections maintained in main process only

### State Management

- **Chat State**: Managed in `renderer.js` with `currentChatId` and `currentMessages`
- **Database State**: Singleton `DatabaseManager` instance in `database.js`
- **Settings**: Persisted to `storage/settings.json` via `storage-handler.js`
  - Model provider selection: 'local', 'gemini', 'glm'
  - API keys and model configurations
  - Theme preferences
- **Chat Storage**: File-based persistence in `storage/chats.json`
  - Atomic writes with temp files
  - Auto-migration from localStorage if needed

### Streaming Architecture

- Uses Server-Sent Events (SSE) for LLM responses
- `AbortController` for cancellable requests (stored in `currentAbortController`)
- **Multi-model streaming support**:
  - **Local LLM**: Direct fetch with SSE
  - **Gemini**: Via OpenAI SDK, converted to SSE format in `gemini-handler.js`
  - **GLM**: Direct fetch to `open.bigmodel.cn` API with thinking mode enabled
- Stream parsing handles:
  - **Thinking blocks**: `<think>...</think>` tags from GLM
  - **Content blocks**: Regular response content
  - **Delta updates**: Real-time UI updates during streaming
- Smart thinking detection:
  - Timestamp tracking for thinking duration
  - Collapsible UI for thinking content
  - Separate display of thinking vs. final answer

### Model Integration Pattern

1. **Settings Configuration**:

   - User selects model provider in settings modal
   - API keys stored in `storage/settings.json`
   - Model config loaded via `SettingsManager.getCurrentModelConfig()`

2. **Request Routing** (`renderer.js`):

   ```javascript
   if (modelConfig.provider === "gemini") {
     // Use gemini-handler.js via IPC
     window.electronAPI.geminiChatStream(messages, options);
   } else if (modelConfig.provider === "glm") {
     // Direct API call with thinking mode
     fetch("https://open.bigmodel.cn/api/paas/v4/chat/completions", {
       body: { thinking: { type: "enabled" } },
     });
   } else {
     // Local LLM via OpenAI-compatible API
     fetch(modelConfig.apiUrl);
   }
   ```

3. **Thinking Mode Processing** (GLM only):
   - Detects `<think>` tags in stream
   - Creates collapsible thinking container
   - Tracks thinking duration
   - Displays separately from main content

### Database Integration Pattern

1. **Connection**: Modal UI → IPC → DatabaseHandler → MySQL
2. **Data Loading**:
   - `getSchemaInfo()` - Table structures and sample data
3. **System Prompt Generation**: Schema and sample data formatted as markdown tables
4. **Query Mode**:
   - **Smart Query Mode**: Uses Text2SQL for intelligent database queries (experimental)

### File Storage System

- **Storage Location**:
  - Development: `./storage/` in project directory
  - Production: `%APPDATA%/LLM Chat/storage/` (Windows)
- **Files**:
  - `chats.json`: All chat conversations
  - `settings.json`: User preferences and API keys
- **Write Strategy**:
  - Atomic writes using temp files (`.tmp`)
  - Auto-create directories if missing
- **Migration**: Auto-migrates from old localStorage to file system

### UI Component Architecture

- **Custom Window Controls**: Frameless design with custom titlebar
- **Modal System**: Settings and database connection modals
- **Toast Notifications**: Non-blocking feedback system
- **Message Rendering**: Markdown + code highlighting with copy functionality
- **Thinking Display**: Collapsible thinking process visualization

### Performance Considerations

- **Memory Usage**: Entire database loaded into memory - **CRITICAL for large DBs**
- **Token Limits**: System prompts can be very large with full data dumps
- **Streaming**: Prevents UI blocking during long responses
- **Auto-scroll**: Smart scrolling that preserves user position
- **Model-specific**:
  - Gemini: 6000 max tokens, medium reasoning effort
  - GLM: 6000 max tokens, thinking mode enabled by default
  - Local: Configurable based on model capabilities

### Security Considerations

- Context isolation enabled
- No nodeIntegration in renderer
- Parameterized queries for SQL injection protection
- All file operations through IPC
- **API Keys**: Stored in local files (not encrypted yet - planned improvement)

## Important Implementation Details

### Model Selection Flow

1. User opens settings modal
2. Selects radio button: Local LLM / Gemini / GLM
3. Enters API key (for Gemini/GLM) or API URL (for Local)
4. Settings saved to `storage/settings.json`
5. `SettingsManager.getCurrentModelConfig()` returns active config
6. Renderer uses config to route requests to appropriate handler

### GLM Thinking Mode

1. Enable thinking in request: `thinking: { type: 'enabled' }`
2. API returns special format: `data: {"choices":[{"delta":{"content":"<think>...</think>actual content"}}]}`
3. Parser detects `<think>` tag → Creates thinking container
4. Thinking content extracted and displayed separately
5. Main content displayed in message body
6. User can click "思考" to expand/collapse

### Gemini Integration via OpenAI SDK

1. `gemini-handler.js` creates OpenAI client with Gemini base URL
2. Uses OpenAI SDK for consistent interface
3. Converts Gemini stream to standard SSE format
4. **Note**: Gemini uses `reasoning_effort: 'medium'` but doesn't return thinking process

### Database Connection Lifecycle

1. User clicks DB icon → Modal opens
2. Test connection → Fetch database list
3. Select database → Confirm connection
4. Load schema → Load all data → Generate system prompt
5. Append database info to all future messages

### Message Processing Pipeline (Updated for Multi-Model)

1. User input → Check if DB connected
2. Build messages array with system prompt
3. Get current model config from settings
4. Route to appropriate handler:
   - Gemini: IPC call to `gemini-handler.js`
   - GLM: Direct fetch with thinking enabled
   - Local: Direct fetch to configured URL
5. Parse SSE stream for thinking/content blocks
6. Update UI in real-time
7. Save to `storage/chats.json` on completion

### Theme System

- CSS custom properties define colors
- `body.light-mode` class toggles theme
- Smooth transitions via CSS
- Theme preference persisted to localStorage

### Chinese Localization

- All UI text hardcoded in Chinese
- No i18n framework - direct Chinese strings
- Comments and documentation in Chinese
- Error messages in Chinese

## Critical Notes for Development

- **Full Data Loading**: The app loads COMPLETE database data - ensure DBs aren't too large
- **No Pagination**: All data fetched at once - can cause memory issues with large tables
- **Model Provider State**: Stored in `settings.modelProvider` ('local'|'gemini'|'glm')
- **API Key Security**: Currently stored in plaintext in `storage/settings.json` - **needs encryption**
- **File Storage**: Production uses `app.getPath('userData')/storage/`
- **Thinking Mode**: Only GLM fully supports with `<think>` tags
- **Gemini Reasoning**: Uses `reasoning_effort` but no visible thinking output
- **Stream Formats**: Different models return slightly different SSE formats - parser handles all
- **Console Logs**: Most debug logs commented out for production
- **Error Handling**: Toast notifications for user-facing errors
- **Offline Capability**: Only Local LLM mode works offline; Gemini/GLM need internet

## Version History

### v2.3.0 (October 2025)

- Added Gemini model support via OpenAI SDK
- Added GLM model support with thinking mode
- Implemented file-based storage system (`storage-handler.js`)
- Enhanced settings management for multiple models
- Improved stream parsing for different model formats
- Added thinking process visualization for GLM

### v2.0.0 beta (January 2025)

- Initial release with Local LLM support
- MySQL database integration
- Basic chat functionality with streaming
- Dark/light theme support
