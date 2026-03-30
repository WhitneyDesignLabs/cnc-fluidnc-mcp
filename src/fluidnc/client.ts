import WebSocket from "ws";
import { CommandResult } from "./types.js";

const DEFAULT_TIMEOUT = 5000;
const LONG_TIMEOUT = 30000;
const WS_CONNECT_TIMEOUT = 5000;

export class FluidNCClient {
  private baseUrl: string;
  private wsUrl: string;
  private ws: WebSocket | null = null;
  private wsConnecting: Promise<void> | null = null;

  constructor(host?: string) {
    this.baseUrl = (host || process.env.FLUIDNC_HOST || "http://bigorange.local").replace(/\/$/, "");
    // Derive WebSocket URL from HTTP URL
    this.wsUrl = this.baseUrl.replace(/^http/, "ws") + "/";
  }

  // Ensure WebSocket is connected
  private async ensureWs(): Promise<WebSocket> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return this.ws;
    }

    // If already connecting, wait for it
    if (this.wsConnecting) {
      await this.wsConnecting;
      if (this.ws && this.ws.readyState === WebSocket.OPEN) return this.ws;
    }

    // Close stale connection
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }

    this.wsConnecting = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`WebSocket connect timeout after ${WS_CONNECT_TIMEOUT}ms to ${this.wsUrl}`));
      }, WS_CONNECT_TIMEOUT);

      const ws = new WebSocket(this.wsUrl);
      ws.on("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        resolve();
      });
      ws.on("error", (err) => {
        clearTimeout(timer);
        reject(new Error(`WebSocket error connecting to ${this.wsUrl}: ${err.message}`));
      });
      ws.on("close", () => {
        if (this.ws === ws) this.ws = null;
      });
    });

    try {
      await this.wsConnecting;
    } finally {
      this.wsConnecting = null;
    }

    return this.ws!;
  }

  // Send a command via WebSocket and collect response lines until "ok" or "error:..."
  async sendWsCommand(command: string, timeout = DEFAULT_TIMEOUT): Promise<CommandResult> {
    const ws = await this.ensureWs();

    return new Promise<CommandResult>((resolve, reject) => {
      const lines: string[] = [];
      const timer = setTimeout(() => {
        ws.removeListener("message", onMessage);
        // If we got some lines but no ok/error, return what we have
        if (lines.length > 0) {
          resolve({ success: true, response: lines.join("\n") });
        } else {
          reject(new Error(`Timeout waiting for response to "${command}" after ${timeout}ms`));
        }
      }, timeout);

      const onMessage = (data: WebSocket.Data) => {
        const msg = data.toString();
        for (const line of msg.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          // Skip auto-status reports and currentID messages
          if (trimmed.startsWith("<") || trimmed.startsWith("currentID") || trimmed.startsWith("CURRENT_ID")) {
            continue;
          }

          if (trimmed === "ok") {
            clearTimeout(timer);
            ws.removeListener("message", onMessage);
            resolve({
              success: true,
              response: lines.join("\n") || "ok",
            });
            return;
          }
          if (trimmed.startsWith("error:")) {
            clearTimeout(timer);
            ws.removeListener("message", onMessage);
            resolve({
              success: false,
              response: lines.join("\n"),
              error: trimmed,
            });
            return;
          }
          lines.push(trimmed);
        }
      };

      ws.on("message", onMessage);
      ws.send(command + "\n");
    });
  }

  // Send an ESP3D command via HTTP (e.g., "[ESP800]")
  async sendEspCommand(command: string, timeout = DEFAULT_TIMEOUT): Promise<string> {
    const url = `${this.baseUrl}/command?plain=${encodeURIComponent(command)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      }
      return await resp.text();
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Timeout after ${timeout}ms connecting to FluidNC at ${this.baseUrl}`);
      }
      throw new Error(`Cannot reach FluidNC at ${this.baseUrl}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  // Send a G-code or Grbl command via WebSocket
  async sendGcode(command: string, timeout = DEFAULT_TIMEOUT): Promise<CommandResult> {
    return this.sendWsCommand(command, timeout);
  }

  // Send realtime command (!, ~, 0x18) via WebSocket
  async sendRealtime(char: string): Promise<CommandResult> {
    const ws = await this.ensureWs();
    ws.send(char);
    // Realtime commands don't get "ok" responses
    return { success: true, response: `Realtime command sent: ${char === "\x18" ? "Ctrl-X (reset)" : char}` };
  }

  // Get firmware info via [ESP800] (HTTP)
  async getFirmwareInfo(): Promise<string> {
    return this.sendEspCommand("[ESP800]");
  }

  // Get system status via [ESP420] (HTTP)
  async getSystemStatus(): Promise<string> {
    return this.sendEspCommand("[ESP420]");
  }

  // Get settings via [ESP400] (HTTP)
  async getSettings(): Promise<string> {
    return this.sendEspCommand("[ESP400]", LONG_TIMEOUT);
  }

  // Get real-time status via WebSocket ? command
  async getRealtimeStatus(): Promise<string> {
    const ws = await this.ensureWs();

    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        ws.removeListener("message", onMessage);
        reject(new Error("Timeout waiting for status report"));
      }, DEFAULT_TIMEOUT);

      const onMessage = (data: WebSocket.Data) => {
        const msg = data.toString();
        for (const line of msg.split("\n")) {
          const trimmed = line.trim();
          if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
            clearTimeout(timer);
            ws.removeListener("message", onMessage);
            resolve(trimmed);
            return;
          }
        }
      };

      ws.on("message", onMessage);
      ws.send("?");
    });
  }

  // Get G-code parser state via $G (WebSocket)
  async getGcodeState(): Promise<string> {
    const result = await this.sendWsCommand("$G");
    return result.response;
  }

  // Ping — try to reach the controller
  async ping(): Promise<boolean> {
    try {
      await this.sendEspCommand("[ESP800]", 3000);
      return true;
    } catch {
      return false;
    }
  }

  // SD card operations via /upload endpoint (NOT /files which is ESP32 flash)
  async listSdFiles(path = "/"): Promise<string> {
    const url = `${this.baseUrl}/upload?path=${encodeURIComponent(path)}&action=list`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      return await resp.text();
    } catch (err: unknown) {
      throw new Error(`Failed to list SD files: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async deleteSdFile(path: string): Promise<string> {
    // Use [ESP215] for reliable SD delete (the /upload?action=delete has caching issues)
    const sdPath = path.startsWith("/sd/") ? path : `/sd${path.startsWith("/") ? "" : "/"}${path}`;
    return this.sendEspCommand(`[ESP215]${sdPath}`);
  }

  async uploadToSd(filename: string, content: string, path = "/"): Promise<string> {
    const url = `${this.baseUrl}/upload`;
    // FluidNC expects the filename field to include the full SD path
    const normalizedPath = path.endsWith("/") ? path : path + "/";
    const fullPath = normalizedPath + filename;

    const formData = new FormData();
    formData.append("path", path);
    const blob = new Blob([content], { type: "application/octet-stream" });
    formData.append("myfiles", blob, fullPath);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LONG_TIMEOUT);
    try {
      const resp = await fetch(url, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      return await resp.text();
    } catch (err: unknown) {
      throw new Error(`Failed to upload to SD: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  async runSdFile(filepath: string): Promise<CommandResult> {
    return this.sendGcode(`$SD/Run=${filepath}`, LONG_TIMEOUT);
  }

  get host(): string {
    return this.baseUrl;
  }

  // Clean up WebSocket connection
  async close(): Promise<void> {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
