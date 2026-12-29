import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, LocateFixed } from "lucide-react";
import { cp437Char } from "../cp437";
import type { Machine, Snapshot } from "../emulator/machine";
import { cn, hex } from "../utils";

const ROWS = 8;
const COLS = 16;
const PAGE = ROWS * COLS;

type SegMode = "CS" | "DS" | "ES" | "SS" | "X";
const SEG_ORDER: Array<{ key: SegMode; idx: number | null }> = [
  { key: "CS", idx: 1 },
  { key: "DS", idx: 3 },
  { key: "ES", idx: 0 },
  { key: "SS", idx: 2 },
  { key: "X", idx: null },
];

function parseHex(s: string, fallback: number): number {
  const v = parseInt(s.replace(/[^0-9a-fA-F]/g, ""), 16);
  return Number.isFinite(v) ? v & 0xffff : fallback;
}

export default function MemoryPanel({
  machine,
  snap,
}: {
  machine: Machine;
  snap: Snapshot;
}) {
  const [segMode, setSegMode] = useState<SegMode>("DS");
  const [customSeg, setCustomSeg] = useState("0800");
  const [offStr, setOffStr] = useState("0000");
  const [memory, setMemory] = useState<number[]>(Array(PAGE).fill(0));

  const segVal = ((): number => {
    const def = SEG_ORDER.find((s) => s.key === segMode);
    if (def && def.idx !== null) return snap.segs[def.idx];
    return parseHex(customSeg, 0x0800);
  })();

  const base = parseHex(offStr, 0) & 0xfff0;
  const lastWrites = useMemo(() => new Set(snap.writes), [snap.writes]);
  const labelAt = useMemo(() => {
    const m = new Map<number, string>();
    for (const l of snap.dataLabels) m.set(l.offset, l.name);
    return m;
  }, [snap.dataLabels]);

  const physBase = (segVal << 4) + base;

  useEffect(() => {
    let active = true;
    machine.readMemory(physBase & 0xfffff, PAGE).then((bytes) => {
      if (active) setMemory(bytes);
    }).catch((error: unknown) => {
      console.error("Unable to read emulator memory:", error);
    });
    return () => {
      active = false;
    };
  }, [machine, physBase, snap.cycles, snap.writes]);

  const goPage = (dir: number) => {
    const next = (base + dir * PAGE) & 0xffff;
    setOffStr(hex(next));
  };

  const followSP = () => {
    setSegMode("SS");
    setOffStr(hex(snap.regs[4] & 0xfff0));
  };

  return (
    <section className="flex h-full w-full min-h-0 flex-col overflow-hidden">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-2 py-1.5">
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {/* segment preset */}
          <div className="flex overflow-hidden rounded-md border border-line">
            {SEG_ORDER.map((s) => (
              <button
                key={s.key}
                onClick={() => setSegMode(s.key)}
                className={cn(
                  "px-2 py-1 font-mono text-[10px] font-bold transition-colors",
                  segMode === s.key ? "bg-info/15 text-info" : "bg-bg text-muted hover:text-fg"
                )}
              >
                {s.key}
              </button>
            ))}
          </div>
          {segMode === "X" && (
            <input
              value={customSeg}
              onChange={(e) => setCustomSeg(e.target.value.toUpperCase())}
              className="h-7 w-16 rounded-md border border-line bg-bg px-1.5 font-mono text-[10px] text-info outline-none focus:border-info/40"
              maxLength={4}
              spellCheck={false}
            />
          )}
          <span className="font-mono text-[11px] text-faint">:</span>
          <input
            value={offStr}
            onChange={(e) => setOffStr(e.target.value.toUpperCase())}
            className="h-7 w-16 rounded-md border border-line bg-bg px-1.5 font-mono text-[10px] text-info outline-none focus:border-info/40"
            maxLength={4}
            spellCheck={false}
            aria-label="Offset in hexadecimal"
          />
          <button onClick={() => goPage(-1)} aria-label="Previous memory page" className="grid h-7 w-7 place-items-center rounded-md border border-line bg-bg text-muted transition-colors hover:text-fg">
            <ChevronLeft size={12} />
          </button>
          <button onClick={() => goPage(1)} aria-label="Next memory page" className="grid h-7 w-7 place-items-center rounded-md border border-line bg-bg text-muted transition-colors hover:text-fg">
            <ChevronRight size={12} />
          </button>
          <button onClick={followSP} aria-label="Follow stack pointer" title="Follow stack pointer" className="grid h-7 w-7 place-items-center rounded-md border border-line bg-bg text-muted transition-colors hover:text-accent">
            <LocateFixed size={12} />
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-2 py-2">
        <table className="w-full border-collapse font-mono text-xs leading-[1.7]">
          <tbody>
            {Array.from({ length: ROWS }).map((_, r) => {
              const rowOff = (base + r * COLS) & 0xffff;
              const label = segMode === "DS" ? labelAt.get(rowOff) : undefined;
              return (
                <tr key={r} className="group/row">
                  <td className="w-[92px] select-none whitespace-nowrap pr-2 text-right text-faint">
                    {hex(segVal)}<span className="text-faint">:</span>{hex(rowOff)}
                  </td>
                  <td className="whitespace-nowrap">
                    {Array.from({ length: COLS }).map((_, c) => {
                      const p = (physBase + r * COLS + c) & 0xfffff;
                      const v = memory[r * COLS + c] ?? 0;
                      const hit = lastWrites.has(p);
                      return (
                        <span
                          key={c}
                          className={cn(
                            "inline-block w-[26px] rounded-[3px] text-center",
                            hit
                              ? "bg-warn/15 text-warn"
                              : v === 0
                                ? "text-faint"
                                : "text-fg",
                            c === 7 && "mr-3"
                          )}
                        >
                          {hex(v, 2)}
                        </span>
                      );
                    })}
                  </td>
                  <td className="w-[150px] select-none whitespace-pre pl-2 text-faint">
                    {Array.from({ length: COLS }).map((_, c) => {
                      const v = memory[r * COLS + c] ?? 0;
                      return v >= 32 && v !== 127 && v !== 255 ? cp437Char(v) : "·";
                    })}
                    {label && (
                      <span className="ml-2 rounded border border-line bg-hover px-1 text-[11px] font-bold tracking-wider text-muted">
                        {label}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <footer className="flex items-center justify-between border-t border-line px-3 py-1.5 font-mono text-[11px] tracking-wide text-faint">
        <span>1 MB address space · physical {hex(physBase, 5)}H</span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-2 rounded-[2px] bg-warn/15" /> written this step
        </span>
      </footer>
    </section>
  );
}
