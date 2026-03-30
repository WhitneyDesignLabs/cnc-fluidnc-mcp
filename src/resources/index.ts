import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { FluidNCClient } from "../fluidnc/client.js";
import { parseStatusReport, parseFirmwareInfo } from "../fluidnc/parser.js";
import { Macro } from "../fluidnc/types.js";
import { readdir, readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const MACRO_DIR = join(import.meta.dirname, "../../data/macros");

export function registerResources(server: McpServer, client: FluidNCClient) {

  // Live machine status
  server.resource(
    "machine-status",
    "cnc://status",
    { description: "Current CNC machine status (position, state, speeds)" },
    async () => {
      try {
        const raw = await client.getRealtimeStatus();
        const status = parseStatusReport(raw);
        return {
          contents: [{
            uri: "cnc://status",
            mimeType: "application/json",
            text: JSON.stringify(status, null, 2),
          }],
        };
      } catch (err) {
        return {
          contents: [{
            uri: "cnc://status",
            mimeType: "text/plain",
            text: `Error: ${err instanceof Error ? err.message : String(err)}`,
          }],
        };
      }
    }
  );

  // Connection info
  server.resource(
    "connection-info",
    "cnc://connection",
    { description: "CNC controller connection and firmware information" },
    async () => {
      try {
        const raw = await client.getFirmwareInfo();
        const info = parseFirmwareInfo(raw);
        const reachable = await client.ping();
        return {
          contents: [{
            uri: "cnc://connection",
            mimeType: "application/json",
            text: JSON.stringify({ ...info, reachable, host: client.host }, null, 2),
          }],
        };
      } catch (err) {
        return {
          contents: [{
            uri: "cnc://connection",
            mimeType: "text/plain",
            text: `Error: ${err instanceof Error ? err.message : String(err)}`,
          }],
        };
      }
    }
  );

  // Macro list
  server.resource(
    "macros-list",
    "cnc://macros",
    { description: "List of all saved CNC macros" },
    async () => {
      try {
        await mkdir(MACRO_DIR, { recursive: true });
        const files = (await readdir(MACRO_DIR)).filter(f => f.endsWith(".json"));
        const macros: Array<{ name: string; description: string; lines: number }> = [];
        for (const f of files) {
          try {
            const macro: Macro = JSON.parse(await readFile(join(MACRO_DIR, f), "utf-8"));
            macros.push({ name: macro.name, description: macro.description, lines: macro.gcode.length });
          } catch { /* skip unreadable */ }
        }
        return {
          contents: [{
            uri: "cnc://macros",
            mimeType: "application/json",
            text: JSON.stringify(macros, null, 2),
          }],
        };
      } catch (err) {
        return {
          contents: [{
            uri: "cnc://macros",
            mimeType: "text/plain",
            text: `Error: ${err instanceof Error ? err.message : String(err)}`,
          }],
        };
      }
    }
  );
}
