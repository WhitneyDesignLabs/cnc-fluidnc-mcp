import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import { parseSdFileList } from "../fluidnc/parser.js";

export function registerSdCardTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "list_sd_files",
    "List files and directories on the CNC controller's SD card.",
    {
      path: z.string().default("/").describe("Directory path on SD card (default: root)"),
    },
    async ({ path }) => {
      const raw = await client.listSdFiles(path);
      const { files, path: currentPath, total, used } = parseSdFileList(raw);

      if (files.length === 0) {
        return { content: [{ type: "text", text: `No files found in ${currentPath}` }] };
      }

      const lines = [`SD Card: ${currentPath}  (${used} / ${total} used)`, ""];
      for (const f of files) {
        if (f.isDirectory) {
          lines.push(`📁 ${f.name}/`);
        } else {
          const sizeStr = f.size > 1024 * 1024
            ? `${(f.size / 1024 / 1024).toFixed(1)} MB`
            : f.size > 1024
              ? `${(f.size / 1024).toFixed(1)} KB`
              : `${f.size} B`;
          lines.push(`📄 ${f.name}  (${sizeStr})`);
        }
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "upload_to_sd",
    "Upload a file to the CNC controller's SD card.",
    {
      filename: z.string().describe("Filename for the file on SD card"),
      content: z.string().describe("File content to upload"),
      path: z.string().default("/").describe("Destination directory on SD card (default: root)"),
    },
    async ({ filename, content, path }) => {
      await client.uploadToSd(filename, content, path);
      return { content: [{ type: "text", text: `Uploaded "${filename}" to SD card at ${path}` }] };
    }
  );

  server.tool(
    "delete_sd_file",
    "Delete a file from the CNC controller's SD card. Requires confirm=true.",
    {
      filepath: z.string().describe("Full path of the file to delete on SD card"),
      confirm: z.boolean().default(false).describe("Must be true to delete"),
    },
    async ({ filepath, confirm }) => {
      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 Will delete "${filepath}" from SD card. This cannot be undone.\n\nSet confirm=true to proceed.`,
          }],
        };
      }
      await client.deleteSdFile(filepath);
      return { content: [{ type: "text", text: `Deleted "${filepath}" from SD card.` }] };
    }
  );

  server.tool(
    "run_sd_file",
    "Run a G-code file from the CNC controller's SD card. Requires confirm=true.",
    {
      filepath: z.string().describe("Path to the G-code file on SD card"),
      confirm: z.boolean().default(false).describe("Must be true to run the file"),
    },
    async ({ filepath, confirm }) => {
      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 DANGEROUS: Will run G-code file "${filepath}" from SD card. The machine will move.\n\nSet confirm=true to execute.`,
          }],
        };
      }
      const result = await client.runSdFile(filepath);
      return {
        content: [{
          type: "text",
          text: result.success
            ? `Running "${filepath}" from SD card.`
            : `❌ Failed to run: ${result.error || result.response}`,
        }],
      };
    }
  );
}
