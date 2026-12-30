import { useEffect, useRef, useState, type ReactNode } from "react";
import { Binary, Flag, Gauge, Minus, Pause, Play, Plus, RotateCcw, StepBack, StepForward } from "lucide-react";
import type { Snapshot } from "../emulator/machine";
import { showContextMenu } from "../contextMenu";
import { cn, CPU_TOOLS, fmtSpeed, hex, groupBin, type CpuToolName } from "../utils";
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

function FlagTable({ flags, changeKey, onInspect }: { flags: number; changeKey: number; onInspect: (name: string) => void }) {
  return (
    <table className="cpu-flags w-full table-fixed border-collapse text-center font-mono">
      <thead>
        <tr>
          {FLAG_DEFS.map((f) => {
            const on = (flags >> f.bit) & 1;
            return (
              <th
                key={f.name}
                className={cn(
                  "cursor-help border border-line py-1 text-[10px] font-bold tracking-wider",
                  on ? "border-accent/40 bg-accent/10 text-accent" : "bg-bg text-faint"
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
          {FLAG_DEFS.map((f) => {
            const on = (flags >> f.bit) & 1;
            return <FlagCell key={f.name} name={f.name} on={on} changeKey={changeKey} onInspect={onInspect} />;
          })}
        </tr>
      </tbody>
    </table>
  );
}

function FlagCell({
  name,
  on,
  changeKey,
  onInspect,
}: {
  name: string;
  on: number;
  changeKey: number;
  onInspect: (name: string) => void;
}) {
  const changed = useChanged(on, changeKey);
  return (
    <td
      className={cn(
        "border border-line py-1 text-[12px] font-semibold",
        on ? "border-accent/40 bg-accent/10" : "bg-bg"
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
      <header className="flex flex-wrap items-center gap-1 border-b border-line px-2 py-1.5">
        {running ? (
          <button
            type="button"
            onClick={onPause}
            disabled={!onPause}
            title="Pause"
            className="flex h-7 items-center gap-1 rounded border border-warn/40 px-2 font-mono text-[11px] text-warn enabled:hover:bg-warn/15 disabled:opacity-40"
          >
            <Pause size={10} /> Pause
          </button>
        ) : (
          <button
            type="button"
            onClick={onRun}
            disabled={!onRun || waiting}
            title={snap.status === "paused" ? "Resume" : "Run"}
            className="flex h-7 items-center gap-1 rounded border border-accent/40 px-2 font-mono text-[11px] text-accent enabled:hover:bg-accent/10 disabled:opacity-40"
          >
            <Play size={10} /> {snap.status === "paused" ? "Resume" : "Run"}
          </button>
        )}
        <button
          type="button"
          onClick={onStepBack}
          disabled={!onStepBack || running || waiting || !snap.canStepBack}
          title="Step back" aria-label="Step back"
          className="grid h-7 w-7 place-items-center rounded border border-line text-muted enabled:hover:text-fg disabled:opacity-40"
        >
          <StepBack size={11} />
        </button>
        <button
          type="button"
          onClick={onStep}
          disabled={!onStep || running || waiting}
          title="Step" aria-label="Step"
          className="grid h-7 w-7 place-items-center rounded border border-line text-muted enabled:hover:text-fg disabled:opacity-40"
        >
          <StepForward size={11} />
        </button>
        <button
          type="button"
          onClick={onReset}
          disabled={!onReset}
          title="Reset" aria-label="Reset"
          className="grid h-7 w-7 place-items-center rounded border border-line text-muted enabled:hover:text-fg disabled:opacity-40"
        >
          <RotateCcw size={11} />
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setBinMode((v) => !v)}
            className={cn(
              "flex h-7 items-center gap-1 rounded border px-1.5 font-mono text-[11px] font-bold transition-colors",
              binMode
                ? "border-accent/40 bg-accent/10 text-accent"
                : "border-line text-muted hover:text-fg",
              "ml-1"
            )}
          >
            <Binary size={9} />
            {binMode ? "BIN" : "HEX"}
          </button>
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-1 text-muted">
          <Gauge size={11} className="shrink-0 text-muted" />
          <span className="shrink-0 font-mono text-[11px] text-muted">{fmtSpeed(speeds[speedIdx])}</span>
          <button
            type="button"
            onClick={() => onSpeedIdx(Math.max(0, speedIdx - 1))}
            disabled={speedIdx === 0}
            title="Decrease execution speed"
            aria-label="Decrease execution speed"
            className="grid h-7 w-6 shrink-0 place-items-center rounded border border-line enabled:hover:text-fg disabled:opacity-40"
          >
            <Minus size={10} />
          </button>
          <input
            type="range"
            min={0}
            max={speeds.length - 1}
            step={1}
            value={speedIdx}
            onChange={(event) => onSpeedIdx(Number(event.target.value))}
            className="slider min-w-8 w-12"
            aria-label="Execution speed"
          />
          <button
            type="button"
            onClick={() => onSpeedIdx(Math.min(speeds.length - 1, speedIdx + 1))}
            disabled={speedIdx === speeds.length - 1}
            title="Increase execution speed"
            aria-label="Increase execution speed"
            className="grid h-7 w-6 shrink-0 place-items-center rounded border border-line enabled:hover:text-fg disabled:opacity-40"
          >
            <Plus size={10} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2">
        {/* general registers */}
        <GeneralTable regs={r} binMode={binMode} changeKey={changeKey} onInspect={setInspected} />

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
        <div className="border-t border-line pt-1.5">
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

      <footer className="mt-auto flex shrink-0 items-center gap-2 border-t border-line px-3 py-1.5">
        <span className="mr-auto text-[11px] font-medium text-muted">
          Windows
        </span>
        {CPU_TOOLS.map((tool) => {
          const isOpen = openTools.includes(tool);
          return (
            <button
              key={tool}
              type="button"
              onClick={() => onLaunchTool?.(tool)}
              disabled={!onLaunchTool || isOpen || launchingTool !== null}
              title={isOpen ? `${tool} window is open` : `Open the ${tool} window`}
              className="rounded border border-line px-2 py-1 font-mono text-[11px] text-muted transition-colors enabled:hover:border-accent/40 enabled:hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              {launchingTool === tool ? `Opening ${tool}…` : tool}
            </button>
          );
        })}
      </footer>

      {inspected && <ValueDialog label={inspected} {...valueOf(inspected)} onClose={() => setInspected(null)} />}
    </section>
  );
}
