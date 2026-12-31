import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Instructions per second: slow enough to follow, then fast enough to finish. The last is "Max". */
export const EXECUTION_SPEEDS = [1, 2, 5, 10, 25, 100, 1000, 2000000];

export const SPEED_STORAGE_KEY = "asm8086.speed";

/** The speed chosen last time, as an index into EXECUTION_SPEEDS; 10 a second to begin with. */
export const savedSpeedIdx = (): number => {
  const index = EXECUTION_SPEEDS.indexOf(Number(localStorage.getItem(SPEED_STORAGE_KEY)));
  return index < 0 ? 3 : index;
};

export const hex = (v: number, w = 4): string =>
  (v & (w === 2 ? 0xff : w === 4 ? 0xffff : 0xfffff)).toString(16).toUpperCase().padStart(w, "0");

export const dec = (v: number): string => (v & 0xffff).toString(10);

export const bin = (v: number, w = 16): string =>
  (v & (w === 8 ? 0xff : 0xffff)).toString(2).padStart(w, "0");

export const fmtCount = (v: number): string => v.toLocaleString("en-US");

export const fmtSpeed = (s: number): string => {
  if (s <= 1) return "1 op/s";
  if (s < 1000) return `${s} op/s`;
  if (s < 1e6) return `${s / 1000}k op/s`;
  return "MAX";
};

export function groupBin(v: number, w = 16): string {
  const b = bin(v, w);
  return b.replace(/(\d{4})(?=\d)/g, "$1 ");
}

/** Painted by a new window before its page does; matches --app-bg in index.css. */
export const WINDOW_BACKGROUND = { dark: "#0c0d0f", light: "#ffffff" } as const;

/** Tool windows that need no emulator, so they outlive a run session. */
export type ReferenceToolName = "ASCII" | "Calculator" | "Shortcuts";
export const REFERENCE_TOOLS: readonly string[] = ["ASCII", "Calculator", "Shortcuts"];

/** The windows that are opened from the CPU window. */
export const CPU_TOOLS = ["Console", "Memory", "Trace", "Stack", "ALU"] as const;
export type CpuToolName = (typeof CPU_TOOLS)[number];

export type ToolName = "CPU" | CpuToolName | ReferenceToolName;

export const TOOL_TITLE: Partial<Record<ToolName, string>> = { ASCII: "ASCII chart", Shortcuts: "Keyboard shortcuts" };

export const TOOL_WINDOW_SIZE: Record<ToolName, { width: number; height: number; minHeight: number; minWidth?: number }> = {
  // Exactly the CPU panel's content height, so it neither scrolls nor leaves a gap.
  CPU: { width: 440, height: 604, minHeight: 604 },
  Console: { width: 640, height: 460, minHeight: 280 },
  Memory: { width: 900, height: 580, minWidth: 560, minHeight: 340 },
  Trace: { width: 1000, height: 540, minHeight: 320 },
  Stack: { width: 420, height: 440, minHeight: 260 },
  ALU: { width: 760, height: 780, minWidth: 520, minHeight: 360 },
  ASCII: { width: 560, height: 560, minHeight: 320 },
  Calculator: { width: 420, height: 440, minHeight: 320 },
  Shortcuts: { width: 640, height: 480, minWidth: 340, minHeight: 300 },
};
