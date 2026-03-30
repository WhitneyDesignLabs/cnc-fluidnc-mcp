import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { FluidNCClient } from "../fluidnc/client.js";
import {
  parseStatusReport, parseFirmwareInfo,
  parseSystemStatus, parseSettings, parseGcodeState,
} from "../fluidnc/parser.js";

export function registerStatusTools(server: McpServer, client: FluidNCClient) {

  server.tool(
    "get_machine_status",
    "Get real-time CNC machine status: position, state, feed rate, spindle speed, and overrides",
    {},
    async () => {
      const raw = await client.getRealtimeStatus();
      const status = parseStatusReport(raw);
      const lines = [
        `State: ${status.state}`,
        `Machine Position: X=${status.machinePosition.x} Y=${status.machinePosition.y} Z=${status.machinePosition.z}`,
        `Work Position: X=${status.workPosition.x} Y=${status.workPosition.y} Z=${status.workPosition.z}`,
        `Feed Rate: ${status.feedRate} mm/min`,
        `Spindle Speed: ${status.spindleSpeed} RPM`,
      ];
      if (status.overrides) {
        lines.push(`Overrides: Feed=${status.overrides.feed}% Rapid=${status.overrides.rapid}% Spindle=${status.overrides.spindle}%`);
      }
      if (status.inputPins) {
        lines.push(`Input Pins: ${status.inputPins}`);
      }
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "get_system_info",
    "Get FluidNC system information: firmware version, CPU, memory, WiFi, SD card status",
    {},
    async () => {
      const [fwRaw, sysRaw] = await Promise.all([
        client.getFirmwareInfo(),
        client.getSystemStatus(),
      ]);
      const fw = parseFirmwareInfo(fwRaw);
      const sys = parseSystemStatus(sysRaw);
      // Format memory nicely
      const memKB = (sys.freeMemory / 1024).toFixed(1);

      const lines = [
        `Firmware: ${fw.fwVersion} (${fw.fwTarget})`,
        `Hostname: ${fw.hostname || sys.hostname}`,
        `WiFi: ${sys.wifiMode || fw.wifiMode}${sys.signal ? ` — ${sys.signal}` : ""}`,
        `IP Address: ${sys.ipAddress}`,
        `CPU: ${sys.cpuFreqMHz} MHz, ${sys.cpuTemp}°C`,
        `Free Memory: ${memKB} KB`,
        `Flash: ${sys.flashFileSystem}`,
        `SD Card: ${fw.sdConnection}`,
        `Axes: ${fw.axisCount}`,
        `Authentication: ${fw.authentication}`,
        `Chip ID: ${sys.chipId}`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "get_machine_settings",
    "Get all FluidNC/Grbl machine settings. Optionally filter by keyword (e.g. 'accel', 'steps', 'max_rate').",
    { filter: z.string().optional().describe("Optional keyword to filter settings by name or description") },
    async ({ filter }) => {
      const raw = await client.getSettings();
      let settings = parseSettings(raw);
      if (filter) {
        const f = filter.toLowerCase();
        settings = settings.filter(
          s => s.id.toLowerCase().includes(f) ||
               (s.description || "").toLowerCase().includes(f) ||
               s.value.toLowerCase().includes(f)
        );
      }
      if (settings.length === 0) {
        return { content: [{ type: "text", text: filter ? `No settings matching "${filter}"` : "No settings found" }] };
      }
      const lines = settings.map(s => `${s.id} = ${s.value}${s.description ? `  (${s.description})` : ""}`);
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );

  server.tool(
    "get_gcode_state",
    "Get active G-code modal state: motion mode, coordinate system, units, distance mode, spindle, coolant",
    {},
    async () => {
      const raw = await client.getGcodeState();
      const state = parseGcodeState(raw);
      const lines = [
        `Motion Mode: ${state.motionMode}`,
        `Coordinate System: ${state.coordinateSystem}`,
        `Plane: ${state.plane}`,
        `Units: ${state.units === "G21" ? "mm (G21)" : "inches (G20)"}`,
        `Distance Mode: ${state.distanceMode === "G90" ? "Absolute (G90)" : "Incremental (G91)"}`,
        `Feed Rate Mode: ${state.feedRateMode}`,
        `Spindle: ${state.spindleState}`,
        `Coolant: ${state.coolant}`,
        `Feed Rate: ${state.feedRate} mm/min`,
        `Spindle Speed: ${state.spindleSpeed} RPM`,
        `Tool: ${state.tool}`,
      ];
      return { content: [{ type: "text", text: lines.join("\n") }] };
    }
  );
}
