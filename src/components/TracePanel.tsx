import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronUp, GripVertical, X } from "lucide-react";
import type { Machine, TraceEntry } from "../emulator/machine";
import { highlightAssemblyLine } from "../editor/asm8086";
import { hex } from "../utils";

type Metric = {
  id: string;
  label: string;
  value: (entry: TraceEntry) => number;
  bits: 1 | 8 | 16;
  group: "Registers" | "Register bytes" | "Segments & IP" | "Flags";
};

const METRICS: Metric[] = [
  { id: "AX", label: "AX", value: (entry) => entry.regs[0], bits: 16, group: "Registers" },
  { id: "BX", label: "BX", value: (entry) => entry.regs[3], bits: 16, group: "Registers" },
  { id: "CX", label: "CX", value: (entry) => entry.regs[1], bits: 16, group: "Registers" },
  { id: "DX", label: "DX", value: (entry) => entry.regs[2], bits: 16, group: "Registers" },
  { id: "SP", label: "SP", value: (entry) => entry.regs[4], bits: 16, group: "Registers" },
  { id: "BP", label: "BP", value: (entry) => entry.regs[5], bits: 16, group: "Registers" },
  { id: "SI", label: "SI", value: (entry) => entry.regs[6], bits: 16, group: "Registers" },
  { id: "DI", label: "DI", value: (entry) => entry.regs[7], bits: 16, group: "Registers" },
  { id: "AH", label: "AH", value: (entry) => entry.regs[0] >> 8, bits: 8, group: "Register bytes" },
  { id: "AL", label: "AL", value: (entry) => entry.regs[0] & 0xff, bits: 8, group: "Register bytes" },
  { id: "BH", label: "BH", value: (entry) => entry.regs[3] >> 8, bits: 8, group: "Register bytes" },
  { id: "BL", label: "BL", value: (entry) => entry.regs[3] & 0xff, bits: 8, group: "Register bytes" },
  { id: "CH", label: "CH", value: (entry) => entry.regs[1] >> 8, bits: 8, group: "Register bytes" },
  { id: "CL", label: "CL", value: (entry) => entry.regs[1] & 0xff, bits: 8, group: "Register bytes" },
  { id: "DH", label: "DH", value: (entry) => entry.regs[2] >> 8, bits: 8, group: "Register bytes" },
  { id: "DL", label: "DL", value: (entry) => entry.regs[2] & 0xff, bits: 8, group: "Register bytes" },
  { id: "CS", label: "CS", value: (entry) => entry.segs[1], bits: 16, group: "Segments & IP" },
  { id: "DS", label: "DS", value: (entry) => entry.segs[3], bits: 16, group: "Segments & IP" },
  { id: "ES", label: "ES", value: (entry) => entry.segs[0], bits: 16, group: "Segments & IP" },
  { id: "SS", label: "SS", value: (entry) => entry.segs[2], bits: 16, group: "Segments & IP" },
  { id: "IP", label: "IP", value: (entry) => entry.ipAddr, bits: 16, group: "Segments & IP" },
  ...[
    ["OF", 11], ["DF", 10], ["IF", 9], ["TF", 8], ["SF", 7],
    ["ZF", 6], ["AF", 4], ["PF", 2], ["CF", 0],
  ].map(([name, bit]) => ({
    id: name as string,
    label: name as string,
    value: (entry: TraceEntry) => (entry.flags >> (bit as number)) & 1,
    bits: 1 as const,
    group: "Flags" as const,
  })),
];

const METRIC_BY_ID = new Map(METRICS.map((metric) => [metric.id, metric]));
const DEFAULT_METRICS = METRICS
  .filter((metric) => metric.group === "Registers" || metric.group === "Flags")
  .map((metric) => metric.id);
const METRIC_GROUPS: Metric["group"][] = ["Registers", "Register bytes", "Segments & IP", "Flags"];
const STORAGE_KEY = "emu8086.trace-columns";
const ASCII_CONTROLS: Record<number, string> = {
  0: "NUL", 1: "SOH", 2: "STX", 3: "ETX", 4: "EOT", 5: "ENQ", 6: "ACK", 7: "BEL",
  8: "BS", 9: "TAB", 10: "LF", 11: "VT", 12: "FF", 13: "CR", 14: "SO", 15: "SI",
  16: "DLE", 17: "DC1", 18: "DC2", 19: "DC3", 20: "DC4", 21: "NAK", 22: "SYN",
  23: "ETB", 24: "CAN", 25: "EM", 26: "SUB", 27: "ESC", 28: "FS", 29: "GS",
  30: "RS", 31: "US", 127: "DEL",
};

function asciiByte(value: number): { text: string; printable: boolean } {
  if (value >= 32 && value <= 126) {
    const character = String.fromCharCode(value);
    return {
      text: `'${character === "'" ? "\\'" : character === "\\" ? "\\\\" : character}'`,
      printable: true,
    };
  }
  const control = ASCII_CONTROLS[value];
  return { text: control ?? `0x${hex(value, 2)}`, printable: false };
}

function formatBinary(value: number, bits: Metric["bits"]): string {
  const binary = value.toString(2).padStart(bits, "0");
  return binary.match(/.{1,8}/g)?.join(" ") ?? binary;
}

function loadMetrics(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Array.isArray(saved)) {
      return [...new Set(saved.filter((id): id is string => typeof id === "string" && METRIC_BY_ID.has(id)))];
    }
  } catch (error) {
    console.error("Unable to load trace column settings.", error);
  }
  return DEFAULT_METRICS;
}

const AssemblyText = memo(function AssemblyText({ line }: { line: string }) {
  const parts = useMemo(() => highlightAssemblyLine(line), [line]);
  return (
    <>
      {parts.map((part, index) => (
        <span key={index} className={part.className}>{part.text}</span>
      ))}
    </>
  );
});

export default function TracePanel({ machine }: { machine: Machine }) {
  const [selected, setSelected] = useState(loadMetrics);
  const [showSettings, setShowSettings] = useState(false);
  const [initial, setInitial] = useState<TraceEntry | null>(null);
  const [entries, setEntries] = useState<TraceEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [selectedValue, setSelectedValue] = useState<{
    entry: TraceEntry;
    metric: Metric;
    executionNumber: number | null;
  } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const [movedId, setMovedId] = useState<string | null>(null);
  const position = useRef({ session: 0, revision: 0, cursor: 0 });
  const initialLoaded = useRef(false);
  const pointerDrag = useRef<{ id: string; pointerId: number; x: number; y: number; moved: boolean } | null>(null);
  const pointerCleanup = useRef<(() => void) | null>(null);
  const suppressClick = useRef(false);
  const movedTimer = useRef<number | null>(null);
  const traceViewport = useRef<HTMLDivElement>(null);
  const autoScroll = useRef(true);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(selected));
  }, [selected]);

  useEffect(() => () => {
    pointerCleanup.current?.();
    if (movedTimer.current !== null) window.clearTimeout(movedTimer.current);
  }, []);

  useEffect(() => {
    if (!selectedValue) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedValue(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [selectedValue]);

  useLayoutEffect(() => {
    const viewport = traceViewport.current;
    if (viewport && autoScroll.current) viewport.scrollTop = viewport.scrollHeight;
  }, [entries, initial]);

  useEffect(() => {
    let active = true;
    let timer = 0;
    let refreshing = false;
    const refresh = async () => {
      if (refreshing) return;
      refreshing = true;
      try {
        const previous = position.current;
        const batch = await machine.readTrace(previous.session, previous.revision, previous.cursor);
        if (!active) return;
        const reset = previous.session !== batch.session
          || previous.revision !== batch.revision
          || previous.cursor > batch.total;
        position.current = { session: batch.session, revision: batch.revision, cursor: batch.cursor };
        if (reset || !initialLoaded.current) {
          initialLoaded.current = true;
          setInitial(batch.initial);
          setEntries(batch.entries);
        } else if (batch.entries.length > 0) {
          setEntries((current) => [...current, ...batch.entries]);
        }
        setError(null);
      } catch (cause) {
        if (!active) return;
        const message = String(cause);
        console.error("Unable to read the execution trace.", cause);
        setError(message);
        if (timer) window.clearInterval(timer);
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    timer = window.setInterval(() => void refresh(), 150);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [machine]);

  const toggleMetric = (id: string) => {
    setSelected((current) => current.includes(id)
      ? current.filter((metric) => metric !== id)
      : [...current, id]);
  };

  const reorderMetrics = (draggedId: string, targetId: string | null) => {
    setSelected((current) => {
      const from = current.indexOf(draggedId);
      if (from < 0 || draggedId === targetId) return current;
      const reordered = [...current];
      reordered.splice(from, 1);
      const to = targetId === null ? reordered.length : reordered.indexOf(targetId);
      if (to < 0) return current;
      reordered.splice(to, 0, draggedId);
      return reordered;
    });
  };

  const beginChipDrag = (event: ReactPointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const drag = { id, pointerId: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
    pointerDrag.current = drag;

    const cleanup = () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerup", onUp);
      document.removeEventListener("pointercancel", onCancel);
      pointerCleanup.current = null;
    };
    const onMove = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== drag.pointerId) return;
      if (!drag.moved && Math.hypot(moveEvent.clientX - drag.x, moveEvent.clientY - drag.y) < 6) return;
      drag.moved = true;
      moveEvent.preventDefault();
      setDraggingId(id);
      setDragPosition({ x: moveEvent.clientX - drag.x, y: moveEvent.clientY - drag.y });
    };
    const onUp = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== drag.pointerId) return;
      cleanup();
      if (drag.moved) {
        const element = document.elementFromPoint(upEvent.clientX, upEvent.clientY);
        const order = element?.closest<HTMLElement>("[data-metric-order]");
        if (order) {
          const targetId = element?.closest<HTMLElement>("[data-metric-id]")?.dataset.metricId ?? null;
          reorderMetrics(id, targetId);
          setMovedId(id);
          if (movedTimer.current !== null) window.clearTimeout(movedTimer.current);
          movedTimer.current = window.setTimeout(() => setMovedId(null), 300);
        }
        suppressClick.current = true;
        window.setTimeout(() => { suppressClick.current = false; }, 0);
      }
      pointerDrag.current = null;
      setDraggingId(null);
      setDragPosition(null);
    };
    const onCancel = (cancelEvent: PointerEvent) => {
      if (cancelEvent.pointerId !== drag.pointerId) return;
      cleanup();
      pointerDrag.current = null;
      setDraggingId(null);
      setDragPosition(null);
    };

    pointerCleanup.current = cleanup;
    document.addEventListener("pointermove", onMove, { passive: false });
    document.addEventListener("pointerup", onUp);
    document.addEventListener("pointercancel", onCancel);
  };

  const rows = initial ? [initial, ...entries] : entries;
  const renderValue = (entry: TraceEntry, metric: Metric) => {
    const value = metric.value(entry);
    return metric.bits === 1 ? String(value) : `${hex(value, metric.bits === 8 ? 2 : 4)}h`;
  };
  const updateAutoScroll = () => {
    const viewport = traceViewport.current;
    if (viewport) {
      autoScroll.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 8;
    }
  };

  return (
    <section className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <header className="flex shrink-0 items-center gap-2 border-b border-white/[0.05] px-3 py-1.5">
        <span className="mr-auto font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-500">
          Instruction trace
        </span>
        <span className="font-mono text-[9px] text-zinc-600">{rows.length} states</span>
        <button
          type="button"
          onClick={() => setShowSettings((open) => !open)}
          aria-expanded={showSettings}
          className="flex h-6 items-center gap-1 rounded border border-white/10 px-2 font-mono text-[9px] text-zinc-400 hover:text-zinc-100"
        >
          Columns ({selected.length})
          {showSettings ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
      </header>

      {showSettings && (
        <div className="shrink-0 space-y-2 border-b border-white/[0.05] px-3 py-2">
          <div>
            <div className="mb-1 flex items-center gap-2 font-mono text-[8px] uppercase tracking-wider text-zinc-600">
              <span>Column order</span>
              <span className="normal-case tracking-normal">Drag to reorder · click to remove</span>
            </div>
            <div
              data-metric-order
              className="flex min-h-8 flex-wrap items-center gap-1 rounded border border-white/[0.05] bg-black/10 p-1"
            >
              {selected.map((id, index) => {
                const metric = METRIC_BY_ID.get(id);
                if (!metric) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    data-metric-id={id}
                    onPointerDown={(event) => beginChipDrag(event, id)}
                    onClick={() => {
                      if (suppressClick.current) return;
                      toggleMetric(id);
                    }}
                    aria-label={`Remove ${metric.label} column; position ${index + 1}`}
                    title="Drag to reorder; click to remove"
                    style={draggingId === id && dragPosition ? {
                      transform: `translate(${dragPosition.x}px, ${dragPosition.y}px) scale(1.05)`,
                      pointerEvents: "none",
                      zIndex: 20,
                    } : undefined}
                    className={`inline-flex h-6 touch-none cursor-grab select-none items-center gap-1 rounded border border-emerald-400/20 bg-emerald-500/10 px-1.5 font-mono text-[9px] text-emerald-300 hover:bg-emerald-500/20 active:cursor-grabbing ${draggingId === id ? "trace-chip-dragging" : ""} ${movedId === id ? "trace-chip-dropped" : ""}`}
                  >
                    <GripVertical size={10} className="text-emerald-400/60" />
                    {metric.label}
                    <X size={9} className="text-emerald-400/60" />
                  </button>
                );
              })}
              {selected.length === 0 && (
                <span className="px-1 font-mono text-[9px] text-zinc-600">No columns selected</span>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1 font-mono text-[8px] uppercase tracking-wider text-zinc-600">Add columns · click to select</div>
            <div className="space-y-1.5">
              {METRIC_GROUPS.map((group) => {
                const available = METRICS.filter((metric) => metric.group === group && !selected.includes(metric.id));
                if (!available.length) return null;
                return (
                  <div key={group} className="flex flex-wrap items-center gap-1">
                    <span className="mr-1 w-24 shrink-0 font-mono text-[8px] text-zinc-600">{group}</span>
                    {available.map((metric) => (
                      <button
                        key={metric.id}
                        type="button"
                        onClick={() => toggleMetric(metric.id)}
                        aria-label={`Add ${metric.label} column`}
                        className="h-6 rounded border border-white/10 px-2 font-mono text-[9px] text-zinc-500 hover:border-emerald-400/25 hover:text-emerald-300"
                      >
                        {metric.label}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="shrink-0 border-b border-red-400/20 px-3 py-1 font-mono text-[10px] text-red-300">
          Trace unavailable: {error}
        </p>
      )}

      <div ref={traceViewport} onScroll={updateAutoScroll} className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse font-mono text-[10px]">
          <thead className="sticky top-0 z-10 bg-[var(--app-surface)] text-[8px] uppercase tracking-wider text-zinc-600">
            <tr>
              <th className="whitespace-nowrap border-b border-white/[0.08] px-2 py-1 text-right">#</th>
              <th className="whitespace-nowrap border-b border-white/[0.08] px-2 py-1 text-right">Line</th>
              <th className="min-w-52 border-b border-white/[0.08] px-2 py-1 text-left">Instruction</th>
              {selected.map((id) => (
                <th key={id} className="whitespace-nowrap border-b border-white/[0.08] px-2 py-1 text-right">
                  {METRIC_BY_ID.get(id)?.label ?? id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((entry, index) => (
              <tr key={`${entry.cycle}-${index}`} className={index === 0 ? "bg-emerald-500/[0.05]" : "hover:bg-white/[0.03]"}>
                <td className="whitespace-nowrap border-b border-white/[0.035] px-2 py-1 text-right text-zinc-600">
                  {index === 0 ? "—" : entry.cycle}
                </td>
                <td className="whitespace-nowrap border-b border-white/[0.035] px-2 py-1 text-right text-zinc-500">
                  {entry.line ?? "—"}
                </td>
                <td className={`whitespace-nowrap border-b border-white/[0.035] px-2 py-1 text-left ${index === 0 ? "text-emerald-300" : "text-zinc-300"}`}>
                  {index === 0 ? entry.instruction : <AssemblyText line={entry.instruction} />}
                </td>
                {selected.map((id) => {
                  const metric = METRIC_BY_ID.get(id);
                  const previous = index > 0 ? rows[index - 1] : null;
                  const changed = Boolean(metric && previous && metric.value(entry) !== metric.value(previous));
                  return (
                    <td key={id} className="whitespace-nowrap border-b border-white/[0.035] px-2 py-1 text-right">
                      {metric && (
                        <button
                          type="button"
                          onClick={() => setSelectedValue({
                            entry,
                            metric,
                            executionNumber: index === 0 ? null : entry.cycle,
                          })}
                          aria-label={`Show ${metric.label} value for ${entry.line === null ? "initial state" : `line ${entry.line}`}`}
                          title={changed ? "Changed since the previous instruction" : undefined}
                          className={`rounded px-1 text-zinc-300 hover:bg-emerald-500/10 hover:text-emerald-300 focus-visible:outline focus-visible:outline-1 focus-visible:outline-emerald-400 ${changed ? "trace-value-changed" : ""}`}
                        >
                          {renderValue(entry, metric)}
                        </button>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && !error && (
          <p className="p-4 text-center font-mono text-[10px] text-zinc-600">Waiting for the initial machine state…</p>
        )}
      </div>
      {selectedValue && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          onClick={() => setSelectedValue(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="trace-value-title"
            onClick={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-lg border border-white/10 bg-[var(--app-surface)] p-4 shadow-2xl"
          >
            <header className="mb-3 flex items-start gap-3">
              <div className="mr-auto min-w-0">
                <h2 id="trace-value-title" className="font-mono text-[12px] font-bold text-zinc-200">
                  {selectedValue.metric.label} value
                </h2>
                <p className="mt-1 font-mono text-[9px] text-zinc-500">
                  Execution #{selectedValue.executionNumber ?? "—"}
                  <span className="mx-1.5 text-zinc-700">·</span>
                  Line {selectedValue.entry.line ?? "—"}
                </p>
                <p className="mt-1 truncate font-mono text-[10px] text-zinc-500">
                  {selectedValue.entry.line === null
                    ? selectedValue.entry.instruction
                    : <AssemblyText line={selectedValue.entry.instruction} />}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedValue(null)}
                aria-label="Close value details"
                className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-500 hover:bg-white/5 hover:text-zinc-100"
              >
                <X size={13} />
              </button>
            </header>
            <div className="mb-3 rounded border border-white/[0.06] bg-black/10 px-3 py-2 font-mono text-[11px] text-emerald-300">
              {selectedValue.metric.label} = {renderValue(selectedValue.entry, selectedValue.metric)}
            </div>
            <div className="grid gap-2 font-mono text-[10px]">
              <div className="rounded border border-white/[0.06] px-3 py-2">
                <div className="mb-1 text-[8px] uppercase tracking-wider text-zinc-600">Binary</div>
                <div className="break-all text-zinc-200">
                  0b{formatBinary(selectedValue.metric.value(selectedValue.entry), selectedValue.metric.bits)}
                </div>
              </div>
              <div className="rounded border border-white/[0.06] px-3 py-2">
                <div className="mb-1 text-[8px] uppercase tracking-wider text-zinc-600">Decimal</div>
                <div className="text-zinc-200">{selectedValue.metric.value(selectedValue.entry)}</div>
              </div>
              <div className="rounded border border-white/[0.06] px-3 py-2">
                <div className="mb-1 text-[8px] uppercase tracking-wider text-zinc-600">ASCII</div>
                {selectedValue.metric.bits !== 16 ? (
                  <AsciiValue value={selectedValue.metric.value(selectedValue.entry)} />
                ) : (
                  <div className="space-y-1 text-zinc-200">
                    <AsciiValue label="Low byte" value={selectedValue.metric.value(selectedValue.entry) & 0xff} />
                    <AsciiValue label="High byte" value={(selectedValue.metric.value(selectedValue.entry) >> 8) & 0xff} />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function AsciiValue({ label, value }: { label?: string; value: number }) {
  const character = asciiByte(value);
  return (
    <div className="flex items-center gap-2 text-zinc-200">
      {label && <span className="text-zinc-500">{label}:</span>}
      <span>{character.text}</span>
      {!character.printable && (
        <span className="rounded-full border border-amber-400/20 bg-amber-500/10 px-1.5 py-0.5 text-[8px] uppercase tracking-wide text-amber-300">
          Non-printable
        </span>
      )}
    </div>
  );
}
