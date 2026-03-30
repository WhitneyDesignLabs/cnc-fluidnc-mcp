#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { FluidNCClient } from "./fluidnc/client.js";
import { registerStatusTools } from "./tools/status.js";
import { registerMotionTools } from "./tools/motion.js";
import { registerGcodeTools } from "./tools/gcode.js";
import { registerSdCardTools } from "./tools/sd-card.js";
import { registerConfigTools } from "./tools/config.js";
import { registerMacroTools } from "./tools/macros.js";
import { registerResources } from "./resources/index.js";

const server = new McpServer({
  name: "cnc-fluidnc",
  version: "1.0.0",
}, {
  capabilities: {
    tools: {},
    resources: {},
    logging: {},
  },
});

const client = new FluidNCClient(process.env.FLUIDNC_HOST);

// Register all tool groups
registerStatusTools(server, client);
registerMotionTools(server, client);
registerGcodeTools(server, client);
registerSdCardTools(server, client);
registerConfigTools(server, client);
registerMacroTools(server, client);

// Register resources
registerResources(server, client);

// Log startup info
const host = process.env.FLUIDNC_HOST || "http://bigorange.local";
process.stderr.write(`cnc-fluidnc MCP server starting, controller: ${host}\n`);

// Start stdio transport
const transport = new StdioServerTransport();
await server.connect(transport);

process.stderr.write("cnc-fluidnc MCP server connected\n");
