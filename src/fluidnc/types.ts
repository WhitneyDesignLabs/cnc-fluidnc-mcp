// FluidNC machine states
export type MachineState =
  | "Idle"
  | "Run"
  | "Hold"
  | "Jog"
  | "Alarm"
  | "Door"
  | "Check"
  | "Home"
  | "Sleep";

// Position coordinates
export interface Position {
  x: number;
  y: number;
  z: number;
}

// Real-time status report from '?' command
export interface StatusReport {
  state: MachineState;
  machinePosition: Position;
  workPosition: Position;
  feedRate: number;
  spindleSpeed: number;
  inputPins?: string;
  overrides?: {
    feed: number;
    rapid: number;
    spindle: number;
  };
  buffer?: {
    planned: number;
    rx: number;
  };
}

// Firmware info from [ESP800]
export interface FirmwareInfo {
  fwVersion: string;
  fwTarget: string;
  fwTargetId: string;
  sdConnection: string;
  authentication: string;
  webcommunication: string;
  hostname: string;
  wifiMode: string;
  axisCount: number;
}

// System status from [ESP420]
export interface SystemStatus {
  chipId: string;
  cpuFreqMHz: number;
  cpuTemp: number;
  freeMemory: number;
  sdCardStatus: string;
  flashFileSystem: string;
  wifiMode: string;
  hostname: string;
  ipAddress: string;
  signal: string;
  channel: number;
  fwVersion: string;
}

// FluidNC/Grbl setting
export interface MachineSetting {
  id: string;
  value: string;
  description?: string;
}

// Jog parameters
export interface JogParams {
  axis: "X" | "Y" | "Z";
  distance: number;
  feedRate: number;
  unitsMM?: boolean;
}

// SD card file entry
export interface SdFileEntry {
  name: string;
  size: number;
  isDirectory: boolean;
}

// Macro definition
export interface Macro {
  name: string;
  description: string;
  gcode: string[];
  parameters?: MacroParameter[];
  createdAt: string;
  updatedAt: string;
}

export interface MacroParameter {
  name: string;
  description: string;
  defaultValue: string;
}

// Config backup
export interface ConfigBackup {
  timestamp: string;
  description: string;
  firmwareVersion: string;
  settings: MachineSetting[];
}

// Safety classification
export type SafetyLevel = "SAFE" | "CAUTION" | "DANGEROUS" | "CRITICAL";

// Command result from FluidNC
export interface CommandResult {
  success: boolean;
  response: string;
  error?: string;
}

// G-code modal state from $G
export interface GcodeState {
  motionMode: string;       // G0, G1, G2, G3, G38.x
  coordinateSystem: string; // G54-G59
  plane: string;            // G17, G18, G19
  units: string;            // G20, G21
  distanceMode: string;     // G90, G91
  feedRateMode: string;     // G93, G94
  spindleState: string;     // M3, M4, M5
  coolant: string;          // M7, M8, M9
  toolLengthOffset: string; // G43, G49
  feedRate: number;
  spindleSpeed: number;
  tool: number;
}
