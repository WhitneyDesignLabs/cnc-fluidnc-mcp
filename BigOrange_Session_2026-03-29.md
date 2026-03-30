# BigOrange CNC Session Log — 2026-03-29

## Session Summary

Successfully tested the full workflow from G-code review through live cutting using Claude.ai + MCP integration with FluidNC.

---

## System Status (Verified)

| Property | Value |
|----------|-------|
| **Firmware** | FluidNC v4.0.2 (upgraded from v3.7.6) |
| **Hostname** | bigorange.local |
| **IP** | 192.168.2.98 |
| **WiFi** | OrangeTent (STA mode) |
| **SD Card** | 14.83 GB, working |
| **WebUI** | ESP3D for FluidNC v2 |

---

## Testing Completed

### 1. G-code Review: cabinetTEST1.nc
- **Source:** Fusion 360 (Jonathon's post processor)
- **Tool:** T10 — 6.35mm (¼") flat end mill
- **Operations:** 2D Pocket1, Bore1 (×2), 2D Pocket2, 2D Contour1
- **Depth:** Z-11.5mm max
- **Work envelope:** ~154mm × ~154mm
- **Feed rates:** F333.3 (cutting), F1000 (rapid traverse)

**Review findings:**
- Initial concern about negative Y coordinates resolved — not an issue with manual zeroing (no homing/limit switches)
- G-code uses G18 (XZ plane) for helical bore entries — FluidNC handles correctly
- All arc moves (G2/G3) have valid I/J offsets

### 2. MCP Server SD Card Upload
- **Bug found:** Initial uploads went to ESP32 internal flash (~170KB) instead of actual SD card (14.83GB)
- **Bug fixed:** Claude Code updated the MCP server to use correct SD card API endpoint
- **Verified working:** File now appears in WebUI SD card browser

### 3. Air Run
- Z zeroed with tool 1" (25.4mm) above stock
- All motion paths verified correct
- No collisions or unexpected movements

### 4. Live Cut
- Z zeroed touching stock surface ("kissing" top left of work area)
- Job ran to completion
- Spindle relay activated correctly (S5000 M3)

---

## Configuration Notes

### No Homing / No Limit Switches
BigOrange operates with **manual zeroing only**:
- `start: must_home: false` in config
- Limit switch pins defined but not actively used for homing
- Workflow: Jog to workpiece origin → `G10 L20 P1 X0 Y0 Z0` → Run

### Spindle
- Relay-controlled (on/off only, no variable speed)
- Output pin: i2so.17 (HE0 terminal block)
- S-value just turns relay on (S1 = S5000 = on)

---

## Files

| File | Location | Notes |
|------|----------|-------|
| cabinetTEST1.nc | SD:/Gcode/ | Test job, 12.8 KB |
| HoverboardMotorArm2.nc | SD:/Gcode/ | Existing file, 120.2 KB |

---

## MCP Server Changes (for Claude Code commit)

The `cnc-fluidnc` MCP server was updated to fix SD card file operations:
- **Issue:** `upload_to_sd` and `list_sd_files` were using local filesystem API instead of SD card API
- **Fix:** Updated to use FluidNC's SD card HTTP endpoints
- **Endpoints:** `/sd/*` paths for actual SD card vs `/localfs/*` for ESP32 flash

---

## Next Steps

- [ ] Commit MCP server fixes to local git
- [ ] Update project knowledge with corrected firmware version (v4.0.2)
- [ ] Consider adding limit switches for safety (optional)
