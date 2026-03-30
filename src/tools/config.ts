import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import { parseSettings } from "../fluidnc/parser.js";
import { ConfigBackup, MachineSetting } from "../fluidnc/types.js";
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const BACKUP_DIR = join(import.meta.dirname, "../../data/backups");

async function ensureDir(dir: string) {
  await mkdir(dir, { recursive: true });
}

export function registerConfigTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "backup_config",
    "Save the current FluidNC settings and work offsets to a timestamped backup file.",
    {
      description: z.string().default("").describe("Optional description for this backup"),
    },
    async ({ description }) => {
      await ensureDir(BACKUP_DIR);

      // Fetch settings
      const raw = await client.getSettings();
      const settings = parseSettings(raw);

      // Fetch firmware version
      let fwVersion = "unknown";
      try {
        const fwRaw = await client.getFirmwareInfo();
        const match = fwRaw.match(/FW version:(\S+)/i);
        if (match) fwVersion = match[1];
      } catch { /* ok */ }

      // Fetch work coordinate offsets
      const offsetResult = await client.sendGcode("$#");
      const offsetSettings: MachineSetting[] = [];
      if (offsetResult.success && offsetResult.response) {
        for (const line of offsetResult.response.split("\n")) {
          const m = line.match(/^\[(.+):(.+)\]$/);
          if (m) {
            offsetSettings.push({ id: m[1], value: m[2].trim() });
          }
        }
      }

      const backup: ConfigBackup = {
        timestamp: new Date().toISOString(),
        description: description || `Backup at ${new Date().toLocaleString()}`,
        firmwareVersion: fwVersion,
        settings: [...settings, ...offsetSettings],
      };

      const filename = `backup-${backup.timestamp.replace(/[:.]/g, "-")}.json`;
      await writeFile(join(BACKUP_DIR, filename), JSON.stringify(backup, null, 2));

      return {
        content: [{
          type: "text",
          text: `Backup saved: ${filename}\n${backup.settings.length} settings captured (firmware ${fwVersion})`,
        }],
      };
    }
  );

  server.tool(
    "list_backups",
    "List all saved configuration backups.",
    {},
    async () => {
      await ensureDir(BACKUP_DIR);
      const files = (await readdir(BACKUP_DIR)).filter(f => f.endsWith(".json")).sort().reverse();

      if (files.length === 0) {
        return { content: [{ type: "text", text: "No backups found." }] };
      }

      const lines: string[] = [];
      for (const f of files) {
        try {
          const data: ConfigBackup = JSON.parse(await readFile(join(BACKUP_DIR, f), "utf-8"));
          lines.push(`${f}\n  ${data.description} (${data.settings.length} settings, FW ${data.firmwareVersion})`);
        } catch {
          lines.push(`${f}  (unreadable)`);
        }
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "restore_config",
    "Restore machine settings from a backup. Defaults to dry-run mode showing what would change. Requires confirm=true to actually apply.",
    {
      filename: z.string().describe("Backup filename to restore from"),
      confirm: z.boolean().default(false).describe("Must be true to apply changes (false = dry run)"),
    },
    async ({ filename, confirm }) => {
      const filepath = join(BACKUP_DIR, filename);
      let data: ConfigBackup;
      try {
        data = JSON.parse(await readFile(filepath, "utf-8"));
      } catch {
        return { isError: true, content: [{ type: "text", text: `❌ Cannot read backup file: ${filename}` }] };
      }

      // Only restore $ settings, not coordinate offsets
      const settingsToRestore = data.settings.filter(s => s.id.startsWith("$") && s.id.match(/^\$\d/));

      if (!confirm) {
        const preview = settingsToRestore.map(s => `  ${s.id} = ${s.value}${s.description ? `  (${s.description})` : ""}`);
        return {
          content: [{
            type: "text",
            text: `🚨 CRITICAL: Dry-run restore from ${filename}:\n\nWill apply ${settingsToRestore.length} settings:\n${preview.join("\n")}\n\nSet confirm=true to apply these settings.`,
          }],
        };
      }

      const results: string[] = [];
      let applied = 0;
      let failed = 0;
      for (const s of settingsToRestore) {
        const cmd = `${s.id}=${s.value}`;
        const r = await client.sendGcode(cmd);
        if (r.success) {
          applied++;
        } else {
          failed++;
          results.push(`❌ ${cmd}: ${r.error}`);
        }
      }

      results.unshift(`Restore complete: ${applied} applied, ${failed} failed.`);
      return { content: [{ type: "text", text: results.join("\n") }] };
    }
  );
}
