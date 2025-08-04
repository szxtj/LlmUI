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

### Main Process (`main.js`)
- Creates frameless Electron window with custom titlebar
- Manages IPC handlers for window controls and database operations
- Initializes DatabaseHandler for MySQL operations

### Database Layer (`database-handler.js`)
- MySQL connection management using mysql2/promise
- Key methods:
  - `testConnection()`: Tests connection and retrieves database list
  - `connect()`: Establishes database connection
  - `getSchemaInfo()`: Retrieves complete table structures
  - `getDataDump()`: Fetches ALL data from all tables (no limits)
  - `executeQuery()`: Executes raw SQL queries
- Uses parameterized queries for SQL injection protection

### Renderer Process
- **`renderer.js`**: Core chat functionality
  - Manages chat sessions and message streaming
  - Integrates with local LLM API (SSE-based streaming)
  - Handles markdown rendering (marked.js) and code highlighting (highlight.js)
  
- **`database.js`**: Database UI and prompt generation
  - Manages database connection modal
  - Generates system prompts with complete database data
  - Formats data as markdown tables for AI context
  
- **`storage.js`**: Chat persistence (localStorage)
  - Manages chat session CRUD operations
  
- **`file-storage.js`**: File-based chat persistence
  - Exports chats to `./record/` directory as JSON
  - Supports Markdown export format
  
- **`settings.js`**: Settings management
  - Dark mode toggle (persisted to localStorage)
  - Query mode selection (full data vs smart query - note: smart query not implemented)
  
- **`preload.js`**: Secure IPC bridge
  - Exposes limited API to renderer via contextBridge

### UI Features

1. **Theme System**:
   - Dark mode (default) and light mode support
   - CSS custom properties for theming
   - Smooth 0.5s transitions between themes
   - Glass morphism effects with backdrop blur

2. **Chinese Localization**:
   - Interface entirely in Chinese (zh-CN)
   - All UI text, messages, and comments in Chinese
   - No i18n framework - hardcoded Chinese text

3. **Custom Components**:
   - Toast notification system
   - Modal dialogs (settings, database connection)
   - Custom styled select dropdowns
   - Frameless window with custom controls

### Key Implementation Details

1. **Database Integration Pattern**:
   - On connection, fetches ALL data from database (not samples)
   - Includes complete data in system prompt as markdown tables
   - AI analyzes data directly without SQL generation

2. **Security Model**:
   - Context isolation enabled
   - No nodeIntegration in renderer
   - All system operations go through IPC

3. **Resource Management**:
   - All assets (CSS, JS) are local - no external dependencies
   - Custom SVG icons embedded inline
   - Supports fully offline operation (except LLM API)

4. **LLM Integration**:
   - Expects local API at `http://127.0.0.1:5000/v1/chat/completions`
   - Uses Server-Sent Events for streaming responses
   - AbortController for canceling ongoing requests

## Important Notes

- The app loads COMPLETE database data, not samples - ensure databases aren't too large
- System prompts include full data dumps formatted as markdown tables
- No SQL query generation - AI works directly with provided data
- All resources are local except the LLM API endpoint
- Interface is Chinese-only with no internationalization support
- Chat files stored in `./record/` directory (gitignored)