import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Crosshair, LocateFixed } from "lucide-react";
import { copyText, showContextMenu, type ContextItem } from "../contextMenu";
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

  // The last page ends at FFFF rather than running into the next segment.
  const base = Math.min(parseHex(offStr, 0) & 0xfff0, 0x10000 - PAGE);
  const lastWrites = useMemo(() => new Set(snap.writes), [snap.writes]);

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

  /** Shows the newest write, keeping the chosen segment if it can reach it. */
  const locateWrite = () => {
    const address = snap.lastWrite;
    if (address === null) return;
    const segmentOf = (mode: SegMode) => {
      const index = SEG_ORDER.find((s) => s.key === mode)!.idx;
      return index === null ? parseHex(customSeg, 0x0800) : snap.segs[index];
    };
    // Variables are easiest to read through DS; then whatever is on screen.
    const mode = (["DS", segMode, "SS", "ES", "CS"] as const).find((key) => {
      const offset = address - (segmentOf(key) << 4);
      return offset >= 0 && offset <= 0xffff;
    });
    const segment = mode === undefined ? (address >> 4) & 0xf000 : segmentOf(mode);
    if (mode === undefined) setCustomSeg(hex(segment));
    setSegMode(mode ?? "X");
    setOffStr(hex((address - (segment << 4)) & 0xfff0));
  };

  const followSP = () => {
    setSegMode("SS");
    setOffStr(hex(snap.regs[4] & 0xfff0));
  };

  const jumps: ContextItem[] = [
    { text: "Go to last change", enabled: snap.lastWrite !== null, action: locateWrite },
    { text: "Go to stack pointer", action: followSP },
  ];

  return (
    <section
      onContextMenu={(event) => {
        if (event.defaultPrevented || (event.target as Element).closest("input")) return;
        const selection = window.getSelection()?.toString() ?? "";
        showContextMenu(event, [
          ...(selection ? ([{ text: "Copy", action: () => copyText(selection) }, "separator"] as ContextItem[]) : []),
          ...jumps,
        ]);
      }}
      className="flex h-full w-full min-h-0 flex-col overflow-hidden">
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
          <button
            onClick={locateWrite}
            disabled={snap.lastWrite === null}
            title={snap.lastWrite === null ? "Nothing has been written yet" : `Show the last changed byte (${hex(snap.lastWrite, 5)}H)`}
            className="flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-[11px] text-muted transition-colors hover:text-accent disabled:opacity-40 disabled:hover:text-muted"
          >
            <Crosshair size={12} /> Last change
          </button>
          <button
            onClick={followSP}
            title="Follow stack pointer"
            className="flex h-7 items-center gap-1 rounded-md border border-line bg-bg px-2 text-[11px] text-muted transition-colors hover:text-accent"
          >
            <LocateFixed size={12} /> Stack pointer
          </button>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-2 py-2">
        <table className="w-full border-collapse font-mono text-xs leading-[1.7]">
          <tbody>
            {Array.from({ length: ROWS }).map((_, r) => {
              const rowOff = (base + r * COLS) & 0xffff;
              // Data is assembled at 0800:0000, so names apply where DS points there.
              const label =
                segVal === snap.dataSeg
                  ? snap.dataLabels.filter((l) => l.offset >= rowOff && l.offset < rowOff + COLS).map((l) => l.name).join(" ")
                  : "";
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
                          onContextMenu={(event) => {
                            const address = `${hex(segVal)}:${hex((rowOff + c) & 0xffff)}`;
                            showContextMenu(event, [
                              { text: `Copy value (${hex(v, 2)}H)`, action: () => copyText(hex(v, 2)) },
                              { text: `Copy address (${address})`, action: () => copyText(address) },
                              { text: "Copy row", action: () => copyText(memory.slice(r * COLS, (r + 1) * COLS).map((b) => hex(b, 2)).join(" ")) },
                              "separator",
                              ...jumps,
                            ]);
                          }}
                          className={cn(
                            "inline-block w-[26px] rounded-[3px] text-center",
                            p === snap.lastWrite && "ring-2 ring-inset ring-written",
                            hit
                              ? "bg-written font-bold text-written-fg"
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
                  <td className="select-none whitespace-pre pl-2 text-faint">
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
          <span className="inline-block h-2 w-2 rounded-[2px] bg-written" /> just written
          <span className="ml-2 inline-block h-2 w-2 rounded-[2px] ring-2 ring-inset ring-written" /> last change
        </span>
      </footer>
    </section>
  );
}
