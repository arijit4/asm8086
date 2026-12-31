import { useEffect, useRef, useState, type ReactNode } from "react";
import { Calculator, Flag, Layers, ListTree, MemoryStick, Pause, Play, RotateCcw, StepBack, StepForward, Terminal } from "lucide-react";
import type { Snapshot } from "../emulator/machine";
import { showContextMenu } from "../contextMenu";
import { cn, CPU_TOOLS, fmtCount, hex, groupBin, type CpuToolName } from "../utils";
import ValueDialog, { type ValueBits } from "./ValueDialog";

/* Highlight a value only when it changed in the latest machine snapshot. */
function useChanged(v: number, changeKey: number): boolean {
  const ref = useRef(v);
  const [changed, setChanged] = useState(false);
  const keyRef = useRef(changeKey);

  useEffect(() => {
    if (keyRef.current !== changeKey) {
      setChanged(ref.current !== v);
      ref.current = v;
      keyRef.current = changeKey;
    }
  }, [changeKey, v]);

  return changed;
}

function Cell({
  value,
  w = 4,
  mode,
  changeKey,
  className,
  dim,
  suffix,
}: {
  value: number;
  w?: number;
  mode: "hex" | "dec" | "bin";
  changeKey: number;
  className?: string;
  dim?: boolean;
  suffix?: string;
}) {
  const changed = useChanged(value, changeKey);
  const txt =
    mode === "hex"
      ? hex(value, w)
      : mode === "dec"
        ? value.toString(10).padStart(w === 2 ? 3 : 5, "\u2007")
        : groupBin(value, w === 2 ? 8 : 16);
  return (
    <span
      key={value}
      className={cn(
        "tabular-nums",
        dim && value === 0 ? "text-faint" : "text-fg",
        changed && "cell-flash",
        className
      )}
    >
      {txt}
      {suffix}
    </span>
  );
}

/* A value that opens its conversions when clicked. */
function Inspect({ name, onInspect, children }: { name: string; onInspect: (name: string) => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => onInspect(name)}
      title={`Show ${name} conversions`}
      className="rounded px-0.5 hover:bg-accent/10 focus-visible:outline focus-visible:outline-1 focus-visible:outline-accent"
    >
      {children}
    </button>
  );
}

/* ---------------- general register table ---------------- */

const GP = [
  { name: "AX", i: 0, hi: "AH", lo: "AL" },
  { name: "BX", i: 3, hi: "BH", lo: "BL" },
  { name: "CX", i: 1, hi: "CH", lo: "CL" },
  { name: "DX", i: 2, hi: "DH", lo: "DL" },
];

function GeneralTable({
  regs,
  binMode,
  changeKey,
  onInspect,
}: {
  regs: number[];
  binMode: boolean;
  changeKey: number;
  onInspect: (name: string) => void;
}) {
  return (
    <table className="w-full table-fixed border-collapse font-mono text-xs">
      <thead>
        <tr className="text-[10px] font-bold uppercase tracking-[0.16em] text-faint">
          <th className="w-10 py-0.5 text-left font-bold">Reg</th>
          <th className="py-0.5 text-right font-bold">{binMode ? "Binary" : "Hex"}</th>
          <th className="w-14 py-0.5 text-right font-bold">Dec</th>
          <th className={cn("py-0.5 text-right font-bold", binMode ? "w-20" : "w-10")}>Hi</th>
          <th className={cn("py-0.5 text-right font-bold", binMode ? "w-20" : "w-10")}>Lo</th>
        </tr>
      </thead>
      <tbody>
        {GP.map((g) => {
          const v = regs[g.i];
          return (
            <tr key={g.name} className="border-t border-line hover:bg-hover">
              <td className="py-1 text-left font-bold tracking-wider text-accent">{g.name}</td>
              <td className="whitespace-nowrap py-1 text-right">
                <Inspect name={g.name} onInspect={onInspect}>
                  <Cell
                    value={v}
                    mode={binMode ? "bin" : "hex"}
                    changeKey={changeKey}
                    suffix={binMode ? undefined : "h"}
                  />
                </Inspect>
              </td>
              <td className="whitespace-nowrap py-1 text-right">
                <Inspect name={g.name} onInspect={onInspect}>
                  <Cell value={v} mode="dec" changeKey={changeKey} className="text-muted" dim />
                </Inspect>
              </td>
              <td className="whitespace-nowrap py-1 text-right">
                <Inspect name={g.hi} onInspect={onInspect}>
                  <Cell
                    value={(v >> 8) & 0xff}
                    w={2}
                    mode={binMode ? "bin" : "hex"}
                    changeKey={changeKey}
                    className="text-muted"
                    dim
                  />
                </Inspect>
              </td>
              <td className="whitespace-nowrap py-1 text-right">
                <Inspect name={g.lo} onInspect={onInspect}>
                  <Cell
                    value={v & 0xff}
                    w={2}
                    mode={binMode ? "bin" : "hex"}
                    changeKey={changeKey}
                    className="text-muted"
                    dim
                  />
                </Inspect>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ---------------- segment / pointer table ---------------- */

function PairTable({
  title,
  rows,
  changeKey,
  onInspect,
}: {
  title: string;
  rows: Array<{ name: string; value: number; accent?: boolean }>;
  changeKey: number;
  onInspect: (name: string) => void;
}) {
  return (
    <table className="w-full table-fixed border-collapse font-mono text-xs">
      <thead>
        <tr className="text-[10px] font-bold uppercase tracking-[0.16em] text-faint">
          <th className="w-9 py-0.5 text-left font-bold">{title}</th>
          <th className="py-0.5 text-right font-bold">Hex</th>
          <th className="py-0.5 text-right font-bold">Dec</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.name} className="border-t border-line hover:bg-hover">
            <td
              className={cn(
                "py-1 text-left font-bold tracking-wider",
                r.accent ? "text-accent" : "text-muted"
              )}
            >
              {r.name}
            </td>
            <td className="py-1 text-right">
              <Inspect name={r.name} onInspect={onInspect}>
                <Cell value={r.value} mode="hex" changeKey={changeKey} suffix="h" />
              </Inspect>
            </td>
            <td className="py-1 text-right">
              <Inspect name={r.name} onInspect={onInspect}>
                <Cell value={r.value} mode="dec" changeKey={changeKey} className="text-muted" dim />
              </Inspect>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/* ---------------- flags ---------------- */

const FLAG_DEFS: Array<{ name: string; bit: number; full: string }> = [
  { name: "OF", bit: 11, full: "Overflow Flag" },
  { name: "DF", bit: 10, full: "Direction Flag" },
  { name: "IF", bit: 9, full: "Interrupt-enable Flag" },
  { name: "TF", bit: 8, full: "Trap Flag" },
  { name: "SF", bit: 7, full: "Sign Flag" },
  { name: "ZF", bit: 6, full: "Zero Flag" },
  { name: "AF", bit: 4, full: "Auxiliary Carry Flag" },
  { name: "PF", bit: 2, full: "Parity Flag" },
  { name: "CF", bit: 0, full: "Carry Flag" },
];

/**
 * Each line between two flags is drawn once, by the cell on its left, and takes
 * the highlight if either neighbour is set. With collapsed borders the plain
 * line of an unset neighbour would win over part of a highlighted outline.
 */
function flagBorders(flags: number, index: number) {
  const isOn = (i: number) => i < FLAG_DEFS.length && !!((flags >> FLAG_DEFS[i].bit) & 1);
  return cn(
    "border-b border-r border-line first:border-l",
    isOn(index) ? "border-accent/40" : isOn(index + 1) && "border-r-accent/40"
  );
}

function FlagTable({ flags, changeKey, onInspect }: { flags: number; changeKey: number; onInspect: (name: string) => void }) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-center font-mono">
      <thead>
        <tr>
          {FLAG_DEFS.map((f, i) => {
            const on = (flags >> f.bit) & 1;
            return (
              <th
                key={f.name}
                className={cn(
                  "cursor-help border-t py-1 text-[10px] font-bold tracking-wider",
                  flagBorders(flags, i),
                  on ? "bg-accent/10 text-accent" : "bg-bg text-faint"
                )}
              >
                {f.name}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        <tr>
          {FLAG_DEFS.map((f, i) => {
            const on = (flags >> f.bit) & 1;
            return <FlagCell key={f.name} name={f.name} on={on} borders={flagBorders(flags, i)} changeKey={changeKey} onInspect={onInspect} />;
          })}
        </tr>
      </tbody>
    </table>
  );
}

function FlagCell({
  name,
  on,
  borders,
  changeKey,
  onInspect,
}: {
  name: string;
  on: number;
  borders: string;
  changeKey: number;
  onInspect: (name: string) => void;
}) {
  const changed = useChanged(on, changeKey);
  return (
    <td
      className={cn(
        "py-1 text-[12px] font-semibold",
        borders,
        on ? "bg-accent/10" : "bg-bg"
      )}
    >
      <Inspect name={name} onInspect={onInspect}>
        <span
          key={on}
          className={cn(
            on ? "text-accent" : "text-faint",
            changed && "cell-flash"
          )}
        >
          {on}
        </span>
      </Inspect>
    </td>
  );
}

const TOOL_ICONS: Record<CpuToolName, typeof Terminal> = {
  Console: Terminal,
  Memory: MemoryStick,
  Trace: ListTree,
  Stack: Layers,
  ALU: Calculator,
};

const STATUS_DOT: Record<Snapshot["status"], string> = {
  idle: "bg-faint",
  running: "bg-accent animate-pulse",
  paused: "bg-warn",
  waiting: "bg-warn animate-pulse",
  halted: "bg-muted",
  error: "bg-danger",
};

/* ---------------- panel ---------------- */

export default function CpuPanel({
  snap,
  onRun,
  onPause,
  onStep,
  onStepBack,
  onReset,
  speeds,
  speedIdx,
  onSpeedIdx,
  openTools = [],
  onLaunchTool,
  launchingTool = null,
}: {
  snap: Snapshot;
  onRun?: () => void;
  onPause?: () => void;
  onStep?: () => void;
  onStepBack?: () => void;
  onReset?: () => void;
  speeds: number[];
  speedIdx: number;
  onSpeedIdx: (index: number) => void;
  openTools?: CpuToolName[];
  onLaunchTool?: (tool: CpuToolName) => void;
  launchingTool?: CpuToolName | null;
}) {
  const [binMode, setBinMode] = useState(false);
  /** Name of the value shown in the dialog; it follows the CPU while open. */
  const [inspected, setInspected] = useState<string | null>(null);
  const r = snap.regs; // AX CX DX BX SP BP SI DI
  const s = snap.segs; // ES CS SS DS
  const changeKey = snap.cycles;
  const running = snap.status === "running";
  const waiting = snap.status === "waiting";

  const valueOf = (name: string): { value: number; bits: ValueBits } => {
    const general = GP.find((g) => g.name === name || g.hi === name || g.lo === name);
    if (general) {
      const word = r[general.i];
      if (name === general.name) return { value: word, bits: 16 };
      return { value: name === general.hi ? (word >> 8) & 0xff : word & 0xff, bits: 8 };
    }
    const flag = FLAG_DEFS.find((f) => f.name === name);
    if (flag) return { value: (snap.flags >> flag.bit) & 1, bits: 1 };
    const words: Record<string, number> = {
      ES: s[0], CS: s[1], SS: s[2], DS: s[3],
      SP: r[4], BP: r[5], SI: r[6], DI: r[7],
      IP: snap.ipAddr, FLAGS: snap.flags,
    };
    return { value: words[name], bits: 16 };
  };

  return (
    <section
      onContextMenu={(event) =>
        showContextMenu(event, [
          running
            ? { text: "Pause", enabled: !!onPause, action: () => onPause?.() }
            : { text: "Run", enabled: !waiting, action: () => onRun?.() },
          { text: "Step", enabled: !!onStep && !running && !waiting, action: () => onStep?.() },
          { text: "Step back", enabled: !!onStepBack && snap.canStepBack, action: () => onStepBack?.() },
          { text: "Reset", enabled: !!onReset, action: () => onReset?.() },
          "separator",
          { text: "Show binary", enabled: !binMode, action: () => setBinMode(true) },
          { text: "Show hexadecimal", enabled: binMode, action: () => setBinMode(false) },
        ])
      }
      className="flex h-full w-full min-h-0 flex-col overflow-hidden"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={running ? onPause : onRun}
          disabled={running ? !onPause : !onRun || waiting}
          title={running ? "Pause (Ctrl+Space)" : "Run (Ctrl+Space)"}
          className={cn(
            "flex h-8 w-24 items-center justify-center gap-1.5 rounded-md border text-xs font-semibold disabled:opacity-40",
            running ? "border-warn/40 text-warn enabled:hover:bg-warn/15" : "border-accent/40 bg-accent/10 text-accent enabled:hover:bg-accent/20"
          )}
        >
          {running ? <Pause size={12} /> : <Play size={12} />}
          {running ? "Pause" : snap.status === "paused" ? "Resume" : "Run"}
        </button>
        <div data-tour="step-controls" className="flex divide-x divide-line overflow-hidden rounded-md border border-line">
          <button type="button" onClick={onStepBack} disabled={!onStepBack || running || waiting || !snap.canStepBack} title="Step back (Ctrl+H)" aria-label="Step back" className="grid h-8 w-8 place-items-center text-muted enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-35">
            <StepBack size={13} />
          </button>
          <button type="button" onClick={onStep} disabled={!onStep || running || waiting} title="Step (Ctrl+L)" aria-label="Step" className="grid h-8 w-8 place-items-center text-muted enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-35">
            <StepForward size={13} />
          </button>
          <button type="button" onClick={onReset} disabled={!onReset} title="Reset" aria-label="Reset" className="grid h-8 w-8 place-items-center text-muted enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-35">
            <RotateCcw size={13} />
          </button>
        </div>
        <div role="group" aria-label="Number format" className="ml-auto flex rounded-md border border-line p-0.5 font-mono text-[11px] font-bold">
          {[false, true].map((binary) => (
            <button
              key={String(binary)}
              type="button"
              onClick={() => setBinMode(binary)}
              aria-pressed={binMode === binary}
              className={cn("rounded px-2 py-1", binMode === binary ? "bg-accent/10 text-accent" : "text-muted hover:text-fg")}
            >
              {binary ? "BIN" : "HEX"}
            </button>
          ))}
        </div>
      </header>

      <div data-tour="speed" className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1 text-muted">
        <span className="text-[11px]" title="Instructions run each second (Ctrl+Minus slower, Ctrl+Plus faster)">
          Speed<span className="text-faint">/s</span>
        </span>
        <div data-speed role="group" aria-label="Execution speed, instructions per second" className="flex min-w-0 flex-1 rounded-md border border-line p-px">
          {speeds.map((speed, index) => {
            const label = speed >= 1e6 ? "Max" : speed >= 1000 ? `${speed / 1000}k` : String(speed);
            return (
              <button
                key={speed}
                type="button"
                onClick={() => onSpeedIdx(index)}
                aria-pressed={index === speedIdx}
                title={speed >= 1e6 ? "As fast as possible (step back is not recorded)" : `${fmtCount(speed)} instruction${speed === 1 ? "" : "s"} per second`}
                className={cn("flex-1 rounded font-mono text-[11px] leading-5", index === speedIdx ? "bg-accent/15 font-semibold text-accent" : "hover:bg-hover hover:text-fg")}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <div className="rounded-lg bg-surface px-2.5 py-2" aria-live="polite">
          <div className="flex items-center gap-2 text-[11px] text-muted">
            <span className={cn("h-1.5 w-1.5 rounded-full", STATUS_DOT[snap.status])} />
            <span className="capitalize">{snap.status === "idle" ? "ready" : snap.status}</span>
            <span className="ml-auto tabular-nums text-faint">{fmtCount(snap.cycles)} instructions</span>
          </div>
          <div className="mt-1 flex items-baseline gap-2 font-mono text-[13px]">
            <span className="shrink-0 text-[11px] text-faint">{snap.execLine === null ? "Next" : `Line ${snap.execLine}`}</span>
            <span className="truncate text-fg" title={snap.current}>{snap.current.trim()}</span>
          </div>
        </div>

        {/* general registers */}
        <div data-tour="registers">
          <GeneralTable regs={r} binMode={binMode} changeKey={changeKey} onInspect={setInspected} />
        </div>

        {/* segments + pointers side by side */}
        <div className="flex gap-3 border-t border-line pt-1.5">
          <div className="flex-1">
            <PairTable
              title="Seg"
              changeKey={changeKey}
              onInspect={setInspected}
              rows={[
                { name: "CS", value: s[1] },
                { name: "DS", value: s[3], accent: true },
                { name: "ES", value: s[0] },
                { name: "SS", value: s[2] },
              ]}
            />
          </div>
          <div className="w-px border-l border-line" />
          <div className="flex-1">
            <PairTable
              title="Ptr"
              changeKey={changeKey}
              onInspect={setInspected}
              rows={[
                { name: "IP", value: snap.ipAddr, accent: true },
                { name: "SP", value: r[4] },
                { name: "BP", value: r[5] },
                { name: "SI", value: r[6] },
                { name: "DI", value: r[7] },
              ]}
            />
          </div>
        </div>

        {/* flags */}
        <div data-tour="flags" className="border-t border-line pt-1.5">
          <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-faint">
            <Flag size={8} />
            Flags
            <span className="ml-auto font-mono font-medium normal-case tracking-normal text-faint">
              <Inspect name="FLAGS" onInspect={setInspected}>
                {hex(snap.flags, 4)}h
              </Inspect>
            </span>
          </p>
          <FlagTable flags={snap.flags} changeKey={changeKey} onInspect={setInspected} />
        </div>
      </div>

      <footer data-tour="tools" className="grid shrink-0 grid-cols-5 gap-1 border-t border-line p-2">
        {CPU_TOOLS.map((tool) => {
          const isOpen = openTools.includes(tool);
          const Icon = TOOL_ICONS[tool];
          return (
            <button
              key={tool}
              type="button"
              onClick={() => onLaunchTool?.(tool)}
              disabled={!onLaunchTool || isOpen || launchingTool !== null}
              title={isOpen ? `${tool} window is open` : `Open the ${tool} window`}
              className={cn(
                "flex flex-col items-center gap-1 rounded-md py-1.5 text-[10px] transition-colors",
                isOpen ? "bg-accent/10 text-accent" : "text-muted enabled:hover:bg-hover enabled:hover:text-fg disabled:opacity-40"
              )}
            >
              <Icon size={14} />
              {tool}
            </button>
          );
        })}
      </footer>

      {inspected && <ValueDialog label={inspected} {...valueOf(inspected)} onClose={() => setInspected(null)} />}
    </section>
  );
}
