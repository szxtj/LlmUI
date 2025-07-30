# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

LLM Chat is an Electron-based desktop application that provides a chat interface with database integration capabilities. It allows users to:
- Chat with a local LLM API (default: http://127.0.0.1:5000/v1/chat/completions)
- Connect to MySQL databases and query data
- Manage multiple chat sessions with persistent storage

## Key Commands

### Development
```bash
# Install dependencies
npm install

# Start the application in development mode (with DevTools)
npm run dev

# Start the application
npm start
```

## Architecture

### Main Process (main.js)
- Creates frameless Electron window with custom titlebar
- Handles window controls (minimize, maximize, close)
- Manages IPC communication for database operations via DatabaseHandler

### Database Layer (database-handler.js)
- MySQL connection management using mysql2/promise
- Methods for:
  - Testing connections and fetching database lists
  - Executing queries with proper connection lifecycle
  - Retrieving schema information and data samples
  - SQL injection protection through parameterized queries

### Renderer Process
- **renderer.js**: Main chat UI logic, message handling, and LLM API integration
- **database.js**: Frontend database connection UI and state management
- **storage.js**: Local storage management for chat persistence
- **file-storage.js**: File system operations for chat exports

### UI Components
- Custom titlebar with window controls
- Sidebar for chat session management
- Main chat area with markdown rendering (marked.js) and syntax highlighting (highlight.js)
- Modal for database connections with custom dropdown implementation

## Important Patterns

1. **IPC Communication**: All database operations go through IPC handlers in main.js
2. **Stream Handling**: LLM responses use Server-Sent Events (SSE) with AbortController for cancellation
3. **State Management**: Chat sessions stored in browser localStorage with unique IDs
4. **Security**: Context isolation enabled, no nodeIntegration in renderer

## Database Integration

When connected to a MySQL database:
- Schema information is automatically fetched and included in system prompts
- Users can execute queries through the chat interface
- Results are formatted as tables in the chat UI