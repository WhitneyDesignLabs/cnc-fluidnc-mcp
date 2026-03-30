# BigOrange Project Knowledge Updates — 2026-03-29

## Corrections to BigOrange_FluidNC_Backup.md

### Firmware Version
- **Was:** v3.7.6
- **Now:** v4.0.2 ✓ (upgrade already completed)

Update the header section:
```
**Firmware:** FluidNC v4.0.2  
**Latest Available:** (check GitHub for current)
```

Update the `$I` output section:
```
[VER:3.7 FluidNC v4.0.2:]
```

Remove or mark complete the "Firmware Upgrade Notes" section — upgrade is done.

---

## New Information to Add

### Operating Mode
Add a section clarifying the no-homing workflow:

```markdown
## Operating Mode: Manual Zero (No Homing)

BigOrange runs without active homing or limit switches:
- `start: must_home: false` in config
- Limit switch pins are defined but machine doesn't require homing cycle
- **Workflow:** 
  1. Jog to workpiece origin
  2. Set work zero: `G10 L20 P1 X0 Y0 Z0`
  3. Run G-code

Negative coordinates in G-code are normal — they just mean "move in -X or -Y direction from work zero."
```

### MCP Integration
Add a section about remote control:

```markdown
## MCP Server Integration

BigOrange can be controlled via the `cnc-fluidnc` MCP server:
- **Status:** get_machine_status, get_gcode_state, get_system_info
- **Motion:** jog, send_gcode
- **Files:** list_sd_files, upload_to_sd, run_sd_file, delete_sd_file
- **Control:** feed_hold, cycle_resume, soft_reset, unlock_machine

Tested and working as of 2026-03-29.
```

---

## Memory Update Suggestion

Consider adding to Claude's memory:
- "BigOrange runs FluidNC v4.0.2 (upgraded from v3.7.6)"
- "BigOrange uses manual zeroing with no homing cycle"
