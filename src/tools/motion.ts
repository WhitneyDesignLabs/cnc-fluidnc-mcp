import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import { validateJog } from "../fluidnc/safety.js";

export function registerMotionTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "jog",
    "Jog the CNC machine along an axis by a specified distance at a given feed rate. Uses incremental mode ($J=G91).",
    {
      axis: z.enum(["X", "Y", "Z"]).describe("Axis to jog"),
      distance: z.number().describe("Distance in mm (positive or negative for direction)"),
      feedRate: z.number().default(1000).describe("Feed rate in mm/min (default 1000)"),
    },
    async ({ axis, distance, feedRate }) => {
      const err = validateJog(axis, distance, feedRate);
      if (err) return { isError: true, content: [{ type: "text", text: `❌ ${err}` }] };

      const cmd = `$J=G91 G21 ${axis}${distance} F${feedRate}`;
      const result = await client.sendGcode(cmd);
      if (!result.success) {
        return { isError: true, content: [{ type: "text", text: `❌ Jog failed: ${result.error || result.response}` }] };
      }
      return { content: [{ type: "text", text: `⚠️ Jogged ${axis} ${distance > 0 ? "+" : ""}${distance}mm at F${feedRate}` }] };
    }
  );

  server.tool(
    "home_axes",
    "Run homing cycle. Homes all axes by default, or specify individual axes.",
    {
      axes: z.array(z.enum(["X", "Y", "Z"])).optional().describe("Specific axes to home (default: all)"),
    },
    async ({ axes }) => {
      let cmd: string;
      if (axes && axes.length > 0) {
        // FluidNC supports $HX, $HY, $HZ for individual axis homing
        const results: string[] = [];
        for (const ax of axes) {
          const r = await client.sendGcode(`$H${ax}`);
          results.push(r.success ? `${ax}: homed` : `${ax}: ${r.error || "failed"}`);
        }
        return { content: [{ type: "text", text: `⚠️ Homing results:\n${results.join("\n")}` }] };
      } else {
        cmd = "$H";
        const result = await client.sendGcode(cmd);
        if (!result.success) {
          return { isError: true, content: [{ type: "text", text: `❌ Homing failed: ${result.error || result.response}` }] };
        }
        return { content: [{ type: "text", text: "⚠️ Homing cycle completed for all axes." }] };
      }
    }
  );

  server.tool(
    "unlock_machine",
    "Clear alarm state and unlock the machine ($X). Use after an alarm condition.",
    {},
    async () => {
      const result = await client.sendGcode("$X");
      if (!result.success) {
        return { isError: true, content: [{ type: "text", text: `❌ Unlock failed: ${result.error || result.response}` }] };
      }
      return { content: [{ type: "text", text: "⚠️ Machine unlocked. Alarm state cleared." }] };
    }
  );

  server.tool(
    "set_zero",
    "Set the work coordinate zero for specified axes at the current position (G10 L20 P1). If no axes specified, sets all axes to zero.",
    {
      axes: z.array(z.enum(["X", "Y", "Z"])).optional().describe("Axes to zero (default: all)"),
    },
    async ({ axes }) => {
      const axisArgs = (axes && axes.length > 0)
        ? axes.map(a => `${a}0`).join(" ")
        : "X0 Y0 Z0";
      const cmd = `G10 L20 P1 ${axisArgs}`;
      const result = await client.sendGcode(cmd);
      if (!result.success) {
        return { isError: true, content: [{ type: "text", text: `❌ Set zero failed: ${result.error || result.response}` }] };
      }
      const which = (axes && axes.length > 0) ? axes.join(", ") : "X, Y, Z";
      return { content: [{ type: "text", text: `⚠️ Work zero set for ${which} at current position.` }] };
    }
  );

  server.tool(
    "go_to_zero",
    "Move to work coordinate zero. Raises Z to safe height first, then moves XY, then lowers Z.",
    {
      safeZ: z.number().default(10).describe("Safe Z height in mm above work zero (default 10)"),
      feedRate: z.number().default(1000).describe("Feed rate for XY move in mm/min (default 1000)"),
      confirm: z.boolean().default(false).describe("Must be true to execute. Shows preview without it."),
    },
    async ({ safeZ, feedRate, confirm }) => {
      const sequence = [
        `G21 G90`,                    // mm, absolute
        `G0 Z${safeZ}`,              // raise Z to safe height
        `G0 X0 Y0`,                  // move XY to zero
        `G1 Z0 F${Math.min(feedRate, 500)}`,  // lower Z slowly
      ];

      if (!confirm) {
        return {
          content: [{
            type: "text",
            text: `🔴 DANGEROUS: Go to work zero sequence:\n${sequence.map((c, i) => `  ${i + 1}. ${c}`).join("\n")}\n\nSet confirm=true to execute.`,
          }],
        };
      }

      const results: string[] = [];
      for (const cmd of sequence) {
        const r = await client.sendGcode(cmd);
        if (!r.success) {
          results.push(`❌ Failed at "${cmd}": ${r.error || r.response}`);
          break;
        }
        results.push(`✓ ${cmd}`);
      }
      return { content: [{ type: "text", text: results.join("\n") }] };
    }
  );
}
