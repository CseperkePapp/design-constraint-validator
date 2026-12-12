#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { getVersionInfo } from '../cli/version-banner.js';
import { registerDcvMcpTools } from './tools.js';

export {
  graphInputSchema,
  graphInputShape,
  jsonObjectSchema,
  jsonValueSchema,
  validateInputSchema,
  validateInputShape,
  whyInputSchema,
  whyInputShape,
  listConstraintsInputSchema,
  listConstraintsInputShape,
  explainInputSchema,
  explainInputShape,
  suggestFixInputSchema,
  suggestFixInputShape,
  violationInputSchema,
} from './contracts.js';
export type {
  GraphToolInput,
  JsonObject,
  JsonPrimitive,
  JsonValue,
  ValidateToolInput,
  WhyToolInput,
  ListConstraintsToolInput,
  ExplainToolInput,
  SuggestFixToolInput,
  ViolationInput,
} from './contracts.js';
export {
  dcvMcpTools,
  graphTool,
  registerDcvMcpTools,
  ToolExecutionError,
  validateTool,
  whyTool,
  listConstraintsTool,
  explainTool,
  suggestFixTool,
} from './tools.js';
export type {
  DcvMcpToolName,
  GraphToolResult,
  ToolFailure,
  ToolResponse,
  WhyToolResult,
  ListConstraintsResult,
} from './tools.js';
export {
  describeConstraints,
  InsightError,
} from './insights.js';
export type {
  ConstraintDescriptor,
  ExplainResult,
  SuggestResult,
  Suggestion,
} from './insights.js';

export function createDcvMcpServer(): McpServer {
  const version = getVersionInfo().version;
  const server = new McpServer({
    name: 'dcv-mcp',
    version,
  });

  registerDcvMcpTools(server);
  return server;
}

export async function startStdioServer(): Promise<void> {
  const server = createDcvMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

function isEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;

  // npm/npx can leave a .bin symlink in argv[1] while Node resolves the module URL.
  try {
    return realpathSync.native(entry) === realpathSync.native(fileURLToPath(import.meta.url));
  } catch {
    // Importing the library must not depend on the host's argv pointing at a file.
    return false;
  }
}

if (isEntrypoint()) {
  startStdioServer().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown MCP server failure';
    console.error(`[dcv-mcp] ${message}`);
    process.exitCode = 1;
  });
}
