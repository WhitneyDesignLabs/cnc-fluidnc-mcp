import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import { classifyCommand, getSafetyWarning } from "../fluidnc/safety.js";

export function registerGcodeTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "send_gcode",
    "Send a single G-code or Grbl command to the CNC machine. Safety level is auto-classified. DANGEROUS/CRITICAL commands require confirm=true.",
    {
      command: z.string().describe("G-code or Grbl command to send"),
      confirm: z.boolean().default(false).describe("Must be true for DANGEROUS or CRITICAL commands"),
    },
    async ({ command, confirm }) => {
      const level = classifyCommand(command);
      const warning = getSafetyWarning(level, command);

      if ((level === "DANGEROUS" || level === "CRITICAL") && !confirm) {
        return {
          content: [{
            type: "text",
            text: `${warning}\n\nCommand not sent. Set confirm=true to execute.`,
          }],
        };
      }

      const result = await client.sendGcode(command);
      const prefix = warning ? `${warning}\n\n` : "";

      if (!result.success) {
        return { isError: true, content: [{ type: "text", text: `${prefix}❌ Error: ${result.error || result.response}` }] };
      }

      return { content: [{ type: "text", text: `${prefix}${result.response || "ok"}` }] };
    }
  );

  server.tool(
    "run_gcode_program",
    "Send a multi-line G-code program to the machine, one line at a time. Requires confirm=true.",
    {
      gcode: z.string().describe("Multi-line G-code program"),
      confirm: z.boolean().default(false).describe("Must be true to execute"),
    },
    async ({ gcode, confirm }) => {
      const lines = gcode.split("\n").map(l => l.trim()).filter(l => l && !l.startsWith(";") && !l.startsWith("("));

      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 DANGEROUS: Will send ${lines.length} G-code lines:\n\n${lines.map((l, i) => `  ${i + 1}. ${l}`).join("\n")}\n\nSet confirm=true to execute.`,
          }],
        };
      }

      const results: string[] = [];
      for (let i = 0; i < lines.length; i++) {
        const r = await client.sendGcode(lines[i]);
        if (!r.success) {
          results.push(`❌ Line ${i + 1} "${lines[i]}": ${r.error || r.response}`);
          results.push(`Stopped at line ${i + 1} of ${lines.length}.`);
          break;
        }
        results.push(`✓ ${lines[i]}`);
      }
      return { content: [{ type: "text", text: results.join("\n") }] };
    }
  );

  server.tool(
    "spindle_control",
    "Control the spindle: turn on (CW/CCW with speed) or off. Turning on requires confirm=true.",
    {
      action: z.enum(["on_cw", "on_ccw", "off"]).describe("Spindle action: on_cw (M3), on_ccw (M4), or off (M5)"),
      speed: z.number().optional().describe("Spindle speed in RPM (required for on)"),
      confirm: z.boolean().default(false).describe("Must be true to turn spindle on"),
    },
    async ({ action, speed, confirm }) => {
      if (action === "off") {
        const result = await client.sendGcode("M5");
        return { content: [{ type: "text", text: result.success ? "Spindle OFF" : `❌ ${result.error}` }] };
      }

      const mCode = action === "on_cw" ? "M3" : "M4";
      const sParam = speed ? ` S${speed}` : "";
      const cmd = `${mCode}${sParam}`;

      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 DANGEROUS: Will turn spindle ${action === "on_cw" ? "clockwise" : "counter-clockwise"}${speed ? ` at ${speed} RPM` : ""} (${cmd}).\n\nSet confirm=true to execute.`,
          }],
        };
      }

      const result = await client.sendGcode(cmd);
      return {
        content: [{
          type: "text",
          text: result.success
            ? `⚠️ Spindle ON: ${cmd}`
            : `❌ Spindle command failed: ${result.error || result.response}`,
        }],
      };
    }
  );

  server.tool(
    "feed_hold",
    "Pause machine motion immediately (feed hold). Sends '!' realtime command.",
    {},
    async () => {
      const result = await client.sendRealtime("!");
      return { content: [{ type: "text", text: result.success ? "⚠️ Feed hold — machine paused" : `❌ ${result.error}` }] };
    }
  );

  server.tool(
    "cycle_resume",
    "Resume machine motion after a feed hold. Sends '~' realtime command.",
    {},
    async () => {
      const result = await client.sendRealtime("~");
      return { content: [{ type: "text", text: result.success ? "⚠️ Cycle resumed" : `❌ ${result.error}` }] };
    }
  );

  server.tool(
    "soft_reset",
    "Emergency stop — soft reset the controller (0x18). Stops all motion and spindle immediately. Requires confirm=true.",
    {
      confirm: z.boolean().default(false).describe("Must be true to execute emergency stop"),
    },
    async ({ confirm }) => {
      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: "🚨 CRITICAL: This will perform an emergency soft reset. ALL motion will stop immediately. Position may be lost.\n\nSet confirm=true to execute.",
          }],
        };
      }
      const result = await client.sendRealtime("\x18");
      return {
        content: [{
          type: "text",
          text: result.success
            ? "🚨 Soft reset sent. Machine stopped. You may need to re-home."
            : `❌ Reset failed: ${result.error}`,
        }],
      };
    }
  );
}
