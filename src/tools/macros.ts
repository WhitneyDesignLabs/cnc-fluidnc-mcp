import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import { Macro } from "../fluidnc/types.js";
import { readdir, readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import { join } from "node:path";

const MACRO_DIR = join(import.meta.dirname, "../../data/macros");

async function ensureDir(dir: string) {
  await mkdir(dir, { recursive: true });
}

function macroPath(name: string): string {
  // Sanitize name for filesystem
  const safe = name.replace(/[^a-zA-Z0-9_-]/g, "_");
  return join(MACRO_DIR, `${safe}.json`);
}

export function registerMacroTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "list_macros",
    "List all saved CNC macros.",
    {},
    async () => {
      await ensureDir(MACRO_DIR);
      const files = (await readdir(MACRO_DIR)).filter(f => f.endsWith(".json")).sort();

      if (files.length === 0) {
        return { content: [{ type: "text", text: "No macros saved yet." }] };
      }

      const lines: string[] = [];
      for (const f of files) {
        try {
          const macro: Macro = JSON.parse(await readFile(join(MACRO_DIR, f), "utf-8"));
          const paramInfo = macro.parameters?.length
            ? ` (params: ${macro.parameters.map(p => p.name).join(", ")})`
            : "";
          lines.push(`${macro.name}${paramInfo}\n  ${macro.description}\n  ${macro.gcode.length} lines | updated ${macro.updatedAt}`);
        } catch {
          lines.push(`${f}  (unreadable)`);
        }
      }
      return { content: [{ type: "text", text: lines.join("\n\n") }] };
    }
  );

  server.tool(
    "get_macro",
    "View the contents of a saved macro.",
    {
      name: z.string().describe("Macro name"),
    },
    async ({ name }) => {
      await ensureDir(MACRO_DIR);
      let macro: Macro;
      try {
        macro = JSON.parse(await readFile(macroPath(name), "utf-8"));
      } catch {
        return { isError: true, content: [{ type: "text", text: `❌ Macro "${name}" not found.` }] };
      }

      const lines = [
        `Macro: ${macro.name}`,
        `Description: ${macro.description}`,
        `Created: ${macro.createdAt}`,
        `Updated: ${macro.updatedAt}`,
      ];

      if (macro.parameters?.length) {
        lines.push(`\nParameters:`);
        for (const p of macro.parameters) {
          lines.push(`  ${p.name} = ${p.defaultValue}  (${p.description})`);
        }
      }

      lines.push(`\nG-code (${macro.gcode.length} lines):`);
      macro.gcode.forEach((l, i) => lines.push(`  ${i + 1}. ${l}`));

      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "save_macro",
    "Create or update a macro. Parameters can be substituted in G-code using {param_name} syntax.",
    {
      name: z.string().describe("Macro name"),
      description: z.string().describe("What this macro does"),
      gcode: z.array(z.string()).describe("Array of G-code lines"),
      parameters: z.array(z.object({
        name: z.string(),
        description: z.string(),
        defaultValue: z.string(),
      })).optional().describe("Optional parameters for the macro"),
    },
    async ({ name, description, gcode, parameters }) => {
      await ensureDir(MACRO_DIR);
      const now = new Date().toISOString();

      // Try to load existing for createdAt
      let createdAt = now;
      try {
        const existing: Macro = JSON.parse(await readFile(macroPath(name), "utf-8"));
        createdAt = existing.createdAt;
      } catch { /* new macro */ }

      const macro: Macro = {
        name,
        description,
        gcode,
        parameters: parameters || [],
        createdAt,
        updatedAt: now,
      };

      await writeFile(macroPath(name), JSON.stringify(macro, null, 2));
      return { content: [{ type: "text", text: `Macro "${name}" saved (${gcode.length} lines).` }] };
    }
  );

  server.tool(
    "run_macro",
    "Execute a saved macro. Shows preview first; set confirm=true to run. Parameters can override defaults.",
    {
      name: z.string().describe("Macro name to run"),
      params: z.record(z.string()).optional().describe("Parameter overrides as key-value pairs"),
      confirm: z.boolean().default(false).describe("Must be true to execute"),
    },
    async ({ name, params, confirm }) => {
      await ensureDir(MACRO_DIR);
      let macro: Macro;
      try {
        macro = JSON.parse(await readFile(macroPath(name), "utf-8"));
      } catch {
        return { isError: true, content: [{ type: "text", text: `❌ Macro "${name}" not found.` }] };
      }

      // Substitute parameters
      const paramValues: Record<string, string> = {};
      for (const p of (macro.parameters || [])) {
        paramValues[p.name] = params?.[p.name] ?? p.defaultValue;
      }

      const expandedGcode = macro.gcode.map(line => {
        let expanded = line;
        for (const [key, val] of Object.entries(paramValues)) {
          expanded = expanded.replace(new RegExp(`\\{${key}\\}`, "g"), val);
        }
        return expanded;
      });

      if (!confirm) {
        const paramInfo = Object.keys(paramValues).length > 0
          ? `\nParameters:\n${Object.entries(paramValues).map(([k, v]) => `  ${k} = ${v}`).join("\n")}\n`
          : "";
        return {
          content: [{
            type: "text",
            text: `🔴 DANGEROUS: Will run macro "${name}" (${expandedGcode.length} lines):\n${paramInfo}\n${expandedGcode.map((l, i) => `  ${i + 1}. ${l}`).join("\n")}\n\nSet confirm=true to execute.`,
          }],
        };
      }

      const results: string[] = [];
      for (let i = 0; i < expandedGcode.length; i++) {
        const r = await client.sendGcode(expandedGcode[i]);
        if (!r.success) {
          results.push(`❌ Line ${i + 1} "${expandedGcode[i]}": ${r.error || r.response}`);
          results.push(`Stopped at line ${i + 1} of ${expandedGcode.length}.`);
          break;
        }
        results.push(`✓ ${expandedGcode[i]}`);
      }
      return { content: [{ type: "text", text: `Macro "${name}" execution:\n${results.join("\n")}` }] };
    }
  );

  server.tool(
    "delete_macro",
    "Delete a saved macro. Requires confirm=true.",
    {
      name: z.string().describe("Macro name to delete"),
      confirm: z.boolean().default(false).describe("Must be true to delete"),
    },
    async ({ name, confirm }) => {
      await ensureDir(MACRO_DIR);
      const path = macroPath(name);

      // Check it exists
      try {
        await readFile(path);
      } catch {
        return { isError: true, content: [{ type: "text", text: `❌ Macro "${name}" not found.` }] };
      }

      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 Will permanently delete macro "${name}". Set confirm=true to proceed.`,
          }],
        };
      }

      await unlink(path);
      return { content: [{ type: "text", text: `Macro "${name}" deleted.` }] };
    }
  );
}
