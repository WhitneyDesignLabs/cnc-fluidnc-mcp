import {
  StatusReport, MachineState, Position, FirmwareInfo,
  SystemStatus, MachineSetting, SdFileEntry, GcodeState,
} from "./types.js";

// Parse real-time status report: <Idle|MPos:0.000,0.000,0.000|WPos:0.000,0.000,0.000|FS:0,0>
export function parseStatusReport(raw: string): StatusReport {
  const match = raw.match(/<([^|>]+)\|(.+)>/);
  if (!match) {
    throw new Error(`Cannot parse status report: ${raw}`);
  }

  const state = match[1].split(":")[0] as MachineState;
  const fields = match[2].split("|");

  const report: StatusReport = {
    state,
    machinePosition: { x: 0, y: 0, z: 0 },
    workPosition: { x: 0, y: 0, z: 0 },
    feedRate: 0,
    spindleSpeed: 0,
  };

  for (const field of fields) {
    const [key, val] = field.split(":");
    if (!val) continue;

    switch (key) {
      case "MPos": {
        const [x, y, z] = val.split(",").map(Number);
        report.machinePosition = { x, y, z };
        break;
      }
      case "WPos": {
        const [x, y, z] = val.split(",").map(Number);
        report.workPosition = { x, y, z };
        break;
      }
      case "WCO": {
        // Work coordinate offset — derive WPos from MPos - WCO
        const [ox, oy, oz] = val.split(",").map(Number);
        report.workPosition = {
          x: report.machinePosition.x - ox,
          y: report.machinePosition.y - oy,
          z: report.machinePosition.z - oz,
        };
        break;
      }
      case "FS": {
        const [f, s] = val.split(",").map(Number);
        report.feedRate = f;
        report.spindleSpeed = s;
        break;
      }
      case "F": {
        report.feedRate = Number(val);
        break;
      }
      case "Ov": {
        const [feed, rapid, spindle] = val.split(",").map(Number);
        report.overrides = { feed, rapid, spindle };
        break;
      }
      case "Bf": {
        const [planned, rx] = val.split(",").map(Number);
        report.buffer = { planned, rx };
        break;
      }
      case "Pn": {
        report.inputPins = val;
        break;
      }
    }
  }

  return report;
}

// Parse [ESP800] firmware info response
// Format: "FW version: FluidNC v4.0.2 # FW target:grbl-embedded  # FW HW:Direct SD  # ..."
export function parseFirmwareInfo(raw: string): FirmwareInfo {
  // Split on # separator, then parse key:value from each segment
  const segments = raw.split("#").map(s => s.trim());
  const map = new Map<string, string>();
  for (const seg of segments) {
    const idx = seg.indexOf(":");
    if (idx === -1) continue;
    const key = seg.slice(0, idx).trim().toLowerCase();
    const val = seg.slice(idx + 1).trim();
    map.set(key, val);
  }

  return {
    fwVersion: map.get("fw version") || "",
    fwTarget: map.get("fw target") || "",
    fwTargetId: map.get("fw hw") || map.get("fw id") || "",
    sdConnection: map.get("primary sd") || map.get("sd connection") || "",
    authentication: map.get("authentication") || "",
    webcommunication: map.get("webcommunication") || "",
    hostname: map.get("hostname") || "",
    wifiMode: map.get("wifi mode") || "",
    axisCount: parseInt(map.get("axis") || map.get("axis count") || "3", 10),
  };
}

// Parse [ESP420] system status (line-based key: value)
// Also handles [MSG:Mode=STA:SSID=...:Status=Connected:IP=...:MAC=...]
export function parseSystemStatus(raw: string): SystemStatus {
  const lines = raw.trim().split("\n");
  const map = new Map<string, string>();

  for (const line of lines) {
    // Parse [MSG:Mode=STA:SSID=...:IP=...:MAC=...] WiFi info line
    const msgMatch = line.match(/^\[MSG:Mode=(\w+):SSID=([^:]*):Status=([^:]*):IP=([^:]*):MAC=([^\]]*)\]/);
    if (msgMatch) {
      map.set("wifi mode", msgMatch[1]);
      map.set("ssid", msgMatch[2]);
      map.set("wifi status", msgMatch[3]);
      map.set("ip address", msgMatch[4]);
      map.set("mac", msgMatch[5]);
      continue;
    }

    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    map.set(key, val);
  }

  // Parse free memory — handle "108.87 KB", "2.5 MB", or raw bytes
  let freeMemoryBytes = 0;
  const memStr = map.get("free memory") || map.get("free mem") || "0";
  const memMatch = memStr.match(/([\d.]+)\s*(KB|MB|GB)?/i);
  if (memMatch) {
    const num = parseFloat(memMatch[1]);
    const unit = (memMatch[2] || "").toUpperCase();
    if (unit === "KB") freeMemoryBytes = Math.round(num * 1024);
    else if (unit === "MB") freeMemoryBytes = Math.round(num * 1024 * 1024);
    else if (unit === "GB") freeMemoryBytes = Math.round(num * 1024 * 1024 * 1024);
    else freeMemoryBytes = Math.round(num);
  }

  // Parse CPU frequency — handle "240Mhz" or "240 MHz"
  const cpuFreqStr = map.get("cpu frequency") || map.get("cpu freq") || "0";
  const cpuFreqMatch = cpuFreqStr.match(/([\d.]+)/);
  const cpuFreqMHz = cpuFreqMatch ? parseInt(cpuFreqMatch[1], 10) : 0;

  // Parse CPU temp — handle "52.2°C" or "52.2"
  const cpuTempStr = map.get("cpu temperature") || map.get("cpu temp") || "0";
  const cpuTempMatch = cpuTempStr.match(/([\d.]+)/);
  const cpuTemp = cpuTempMatch ? parseFloat(cpuTempMatch[1]) : 0;

  return {
    chipId: map.get("chip id") || "",
    cpuFreqMHz,
    cpuTemp,
    freeMemory: freeMemoryBytes,
    sdCardStatus: map.get("sd card") || map.get("sd card status") || "",
    flashFileSystem: map.get("flash size") || map.get("flash fs") || "",
    wifiMode: map.get("wifi mode") || "",
    hostname: map.get("hostname") || "",
    ipAddress: map.get("ip address") || map.get("ip") || "",
    signal: map.get("wifi status") || map.get("signal") || "",
    channel: parseInt(map.get("channel") || "0", 10),
    fwVersion: map.get("fw version") || "",
  };
}

// Parse [ESP400] settings response (JSON format)
export function parseSettings(raw: string): MachineSetting[] {
  try {
    const data = JSON.parse(raw);
    if (data.EEPROM) {
      return data.EEPROM.map((s: Record<string, unknown>) => ({
        id: String(s.F ?? s.P ?? ""),
        value: String(s.V ?? ""),
        description: String(s.H ?? s.T ?? ""),
      }));
    }
  } catch {
    // Fall through to line-based parsing
  }

  // Line-based fallback: $100=800.000 (x:steps/mm)
  const settings: MachineSetting[] = [];
  for (const line of raw.trim().split("\n")) {
    const m = line.match(/^(\$\d+)=(.+?)(?:\s*\((.+)\))?$/);
    if (m) {
      settings.push({ id: m[1], value: m[2], description: m[3] || "" });
    }
  }
  return settings;
}

// Parse SD file listing (JSON from FluidNC /files endpoint)
export function parseSdFileList(raw: string): { files: SdFileEntry[]; path: string; total: string; used: string } {
  try {
    const data = JSON.parse(raw);
    const files: SdFileEntry[] = (data.files || []).map((f: Record<string, unknown>) => ({
      name: String(f.name || ""),
      size: Number(f.size || -1),
      isDirectory: f.size === "-1" || f.size === -1,
    }));
    return {
      files,
      path: String(data.path || "/"),
      total: String(data.total || ""),
      used: String(data.used || ""),
    };
  } catch {
    throw new Error(`Cannot parse SD file listing: ${raw.slice(0, 200)}`);
  }
}

// Parse $G G-code state response
export function parseGcodeState(raw: string): GcodeState {
  // Response format: [GC:G0 G54 G17 G21 G90 G94 M5 M9 T0 F0 S0]
  const match = raw.match(/\[GC:(.+)\]/);
  const tokens = match ? match[1].split(" ") : raw.trim().split(" ");

  const state: GcodeState = {
    motionMode: "G0",
    coordinateSystem: "G54",
    plane: "G17",
    units: "G21",
    distanceMode: "G90",
    feedRateMode: "G94",
    spindleState: "M5",
    coolant: "M9",
    toolLengthOffset: "G49",
    feedRate: 0,
    spindleSpeed: 0,
    tool: 0,
  };

  for (const t of tokens) {
    if (t.startsWith("F")) state.feedRate = parseFloat(t.slice(1));
    else if (t.startsWith("S")) state.spindleSpeed = parseFloat(t.slice(1));
    else if (t.startsWith("T")) state.tool = parseInt(t.slice(1), 10);
    else if (["G0", "G1", "G2", "G3"].includes(t) || t.startsWith("G38"))
      state.motionMode = t;
    else if (["G54", "G55", "G56", "G57", "G58", "G59"].includes(t))
      state.coordinateSystem = t;
    else if (["G17", "G18", "G19"].includes(t)) state.plane = t;
    else if (["G20", "G21"].includes(t)) state.units = t;
    else if (["G90", "G91"].includes(t)) state.distanceMode = t;
    else if (["G93", "G94"].includes(t)) state.feedRateMode = t;
    else if (["M3", "M4", "M5"].includes(t)) state.spindleState = t;
    else if (["M7", "M8", "M9"].includes(t)) state.coolant = t;
    else if (["G43", "G43.1", "G49"].includes(t)) state.toolLengthOffset = t;
  }

  return state;
}
