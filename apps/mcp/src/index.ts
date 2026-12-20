#!/usr/bin/env bun
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createMcpServer } from './server.ts';

const server = createMcpServer();
const transport = new StdioServerTransport();
await server.connect(transport);
// Logs go to stderr so stdout stays clean for the MCP stdio protocol.
console.error('[stitchgrid-mcp] ready (stdio) — API:', process.env.STITCHGRID_API_URL ?? 'http://localhost:3001');
