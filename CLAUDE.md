# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

LLM Chat is an Electron-based desktop application that provides a chat interface with MySQL database integration. The app operates as a RAG (Retrieval-Augmented Generation) system, loading complete database data into the AI context for accurate analysis. Version 2.0.0 beta.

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
2. **Renderer Process** (`renderer.js`) handles chat UI and LLM communication
3. **Database Connection** (`database.js`) manages MySQL connection UI and data loading
4. **Data Flow**: Database → Full data dump → System prompt → LLM context → AI response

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
- **Settings**: Persisted to localStorage via `settings.js`
- **Chat Storage**: Dual persistence - localStorage (primary) and file system (backup)

### Streaming Architecture
- Uses Server-Sent Events (SSE) for LLM responses
- `AbortController` for cancellable requests (stored in `currentAbortController`)
- Stream parsing handles both thinking blocks and content
- Real-time UI updates during streaming

### Database Integration Pattern
1. **Connection**: Modal UI → IPC → DatabaseHandler → MySQL
2. **Data Loading**: 
   - `getSchemaInfo()` - Table structures
   - `getDataDump()` - ALL rows from ALL tables (no pagination)
3. **System Prompt Generation**: Complete data formatted as markdown tables
4. **Query Modes**:
   - **Full Data Mode**: Loads everything into context (default)
   - **Smart Query Mode**: Uses Text2SQL (experimental, see `handleSmartQueryMode`)

### UI Component Architecture
- **Custom Window Controls**: Frameless design with custom titlebar
- **Modal System**: Settings and database connection modals
- **Toast Notifications**: Non-blocking feedback system
- **Message Rendering**: Markdown + code highlighting with copy functionality
- **Thinking Display**: Collapsible thinking process visualization

### Security Considerations
- Context isolation enabled
- No nodeIntegration in renderer
- Parameterized queries for SQL injection protection
- All file operations through IPC

### Performance Considerations
- **Memory Usage**: Entire database loaded into memory - monitor with large DBs
- **Token Limits**: System prompts can be very large with full data dumps
- **Streaming**: Prevents UI blocking during long responses
- **Auto-scroll**: Smart scrolling that preserves user position

## Important Implementation Details

### Database Connection Lifecycle
1. User clicks DB icon → Modal opens
2. Test connection → Fetch database list
3. Select database → Confirm connection
4. Load schema → Load all data → Generate system prompt
5. Append database info to all future messages

### Message Processing Pipeline
1. User input → Check if DB connected
2. Build messages array with system prompt
3. Send to LLM API with streaming enabled
4. Parse SSE stream for thinking/content blocks
5. Update UI in real-time
6. Save to storage on completion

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

## Critical Notes

- **Full Data Loading**: The app loads COMPLETE database data - ensure DBs aren't too large
- **No Pagination**: All data fetched at once - can cause memory issues
- **Offline Operation**: Everything local except LLM API endpoint
- **File Storage**: Chat exports go to `./record/` directory (gitignored)
- **Smart Query Mode**: Incomplete implementation - Text2SQL is experimental
- **Console Logs**: Most debug logs commented out for production