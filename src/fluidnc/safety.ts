import { SafetyLevel } from "./types.js";

// Classify a G-code or Grbl command by safety level
export function classifyCommand(command: string): SafetyLevel {
  const cmd = command.trim().toUpperCase();

  // CRITICAL commands
  if (cmd === "\x18" || cmd === "0X18") return "CRITICAL";
  if (cmd.startsWith("$RST")) return "CRITICAL";

  // SAFE — status queries
  if (cmd === "?" || cmd === "$G" || cmd === "$$" || cmd === "$#" ||
      cmd === "$I" || cmd === "$N" || cmd === "$C") return "SAFE";
  if (cmd.startsWith("[ESP")) return "SAFE";

  // SAFE — settings reads
  if (cmd.match(/^\$\d+$/) || cmd === "$S") return "SAFE";

  // CAUTION — unlock and homing
  if (cmd === "$X") return "CAUTION";
  if (cmd === "$H" || cmd.startsWith("$H")) return "CAUTION";

  // CAUTION — jogging
  if (cmd.startsWith("$J=")) return "CAUTION";

  // CAUTION — feed hold and resume
  if (cmd === "!" || cmd === "~") return "CAUTION";

  // DANGEROUS — spindle on
  if (cmd.startsWith("M3") || cmd.startsWith("M4")) return "DANGEROUS";

  // SAFE — spindle/coolant off
  if (cmd === "M5" || cmd === "M9") return "SAFE";

  // DANGEROUS — rapid moves
  if (cmd.startsWith("G0") && (cmd.includes("X") || cmd.includes("Y") || cmd.includes("Z")))
    return "DANGEROUS";

  // CAUTION — controlled moves (G1/G2/G3)
  if (cmd.match(/^G[123]\s/)) return "CAUTION";

  // DANGEROUS — SD run
  if (cmd.startsWith("$SD/RUN")) return "DANGEROUS";

  // CAUTION — work offset commands
  if (cmd.startsWith("G10") || cmd.startsWith("G92")) return "CAUTION";

  // DANGEROUS — settings writes
  if (cmd.match(/^\$\d+=./)) return "DANGEROUS";

  // Default: CAUTION for unknown commands
  return "CAUTION";
}

// Get human-readable warning for safety level
export function getSafetyWarning(level: SafetyLevel, command: string): string | null {
  switch (level) {
    case "SAFE":
      return null;
    case "CAUTION":
      return `⚠️ CAUTION: This will execute "${command}" which causes machine movement or state change.`;
    case "DANGEROUS":
      return `🔴 DANGEROUS: This will execute "${command}". The machine will move or the spindle will activate. Set confirm=true to proceed.`;
    case "CRITICAL":
      return `🚨 CRITICAL: This will execute "${command}". This can interrupt operations or alter machine configuration. Set confirm=true to proceed.`;
  }
}

// Validate jog parameters
export function validateJog(axis: string, distance: number, feedRate: number): string | null {
  if (!["X", "Y", "Z"].includes(axis.toUpperCase())) {
    return `Invalid axis "${axis}". Must be X, Y, or Z.`;
  }
  if (feedRate <= 0) {
    return "Feed rate must be positive.";
  }
  if (feedRate > 10000) {
    return "Feed rate too high. Maximum is 10000 mm/min.";
  }
  if (Math.abs(distance) > 1000) {
    return `Distance ${distance}mm seems too large. Maximum single jog is 1000mm.`;
  }
  return null;
}
