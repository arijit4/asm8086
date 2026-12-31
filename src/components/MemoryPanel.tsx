/**
 * Memory, laid out for someone learning it: go to a part of the program by
 * name, click a byte to see what it is and how its address is worked out, and
 * find each variable with its current value.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ChevronLeft, ChevronRight, Crosshair, Tag } from "lucide-react";
import { copyText, showContextMenu, type ContextItem } from "../contextMenu";
import { cp437Char } from "../cp437";
import type { Machine, Snapshot } from "../emulator/machine";
import { cn, groupBin, hex } from "../utils";

const ROWS = 16;
const COLS = 16;
const PAGE = ROWS * COLS;
/** How much of the data segment is read to show the variables' values. */
const VARIABLE_BYTES = 4096;

type Place = "data" | "stack" | "extra" | "custom";
type Variable = Snapshot["dataLabels"][number];

/** Whether variables are marked among the bytes; off until asked for. */
const MARKS_KEY = "asm8086.memory-variables";

interface View {
  place: Place;
  /** Segment used by `custom`. */
  custom: number;
  /** Offset of the first byte shown. */
  top: number;
  selected: number | null;
}

const PLACES: Array<{ id: Exclude<Place, "custom">; label: string; register: string; about: string }> = [
  { id: "data", label: "Data", register: "DS", about: "Your variables" },
  { id: "stack", label: "Stack", register: "SS", about: "PUSH, POP and CALL" },
  { id: "extra", label: "Extra", register: "ES", about: "Used by string instructions" },
];

const physical = (segment: number, offset: number) => (segment * 16 + offset) & 0xfffff;
const character = (value: number) => (value >= 32 && value !== 127 && value !== 255 ? cp437Char(value) : "·");
const signed = (value: number, bits: number) => (value >= 2 ** (bits - 1) ? value - 2 ** bits : value);

/** The first row to show so that `offset` is on screen with some context. */
const topFor = (offset: number) => Math.min(Math.max(0, (offset & 0xfff0) - 0x40), 0x10000 - PAGE);

const itemSize = (type: string) => (/dd/i.test(type) ? 4 : /dw/i.test(type) ? 2 : 1);

/** A variable's value as a student would write it. */
function preview(variable: Variable, bytes: number[]) {
  const size = itemSize(variable.type);
  const own = bytes.slice(variable.offset, variable.offset + variable.size);
  if (!own.length) return "";
  const printable = own.filter((b) => b >= 32 && b < 127).length;
  if (size === 1 && own.length > 2 && printable >= own.length * 0.7) {
    const text = own.map((b) => (b >= 32 && b < 127 ? String.fromCharCode(b) : "·")).join("");
    return `'${text.length > 18 ? `${text.slice(0, 18)}…` : text}'`;
  }
  const items: string[] = [];
  for (let at = 0; at + size <= own.length && items.length < 6; at += size) {
    const value = own.slice(at, at + size).reduceRight((word, byte) => word * 256 + byte, 0);
    items.push(`${hex(value >>> 16, 4).replace(/^0000$/, "")}${hex(value & 0xffff, size === 1 ? 2 : 4)}h`);
  }
  return `${items.join(" ")}${own.length / size > 6 ? " …" : ""}`;
}

const Fact = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3 border-t border-line py-1">
    <dt className="text-muted">{label}</dt>
    <dd className="text-right font-mono text-fg">{children}</dd>
  </div>
);

export default function MemoryPanel({ machine, snap }: { machine: Machine; snap: Snapshot }) {
  const [view, setView] = useState<View>({ place: "data", custom: 0, top: 0, selected: null });
  const [marks, setMarks] = useState(() => localStorage.getItem(MARKS_KEY) === "true");
  const [memory, setMemory] = useState<number[]>([]);
  const [data, setData] = useState<number[]>([]);
  const [query, setQuery] = useState("");
  const [notFound, setNotFound] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);

  const segmentOf = (place: Place) =>
    place === "data" ? snap.dataSeg : place === "stack" ? snap.segs[2] : place === "extra" ? snap.segs[0] : view.custom;
  const segment = segmentOf(view.place);
  const base = physical(segment, view.top);
  const writes = useMemo(() => new Set(snap.writes), [snap.writes]);
  const sp = snap.regs[4];

  useEffect(() => {
    let active = true;
    Promise.all([machine.readMemory(base, PAGE), machine.readMemory(physical(snap.dataSeg, 0), VARIABLE_BYTES)])
      .then(([page, variables]) => {
        if (!active) return;
        setMemory(page);
        setData(variables);
      })
      .catch((error: unknown) => console.error("Unable to read emulator memory:", error));
    return () => {
      active = false;
    };
  }, [machine, base, snap.dataSeg, snap.cycles, snap.writes]);

  const byteAt = (offset: number) => memory[offset - view.top] ?? 0;
  const variableAt = (offset: number) =>
    segment === snap.dataSeg ? snap.dataLabels.find((v) => offset >= v.offset && offset < v.offset + Math.max(1, v.size)) : undefined;
  const onStack = (offset: number) => view.place === "stack" && offset >= sp && offset < snap.stackTop;

  /** Selects a byte, moving the page only if the byte isn't on it. */
  const select = (offset: number) => {
    const selected = Math.min(0xffff, Math.max(0, offset));
    setView((current) => {
      let { top } = current;
      if (selected < top) top = selected & 0xfff0;
      else if (selected >= top + PAGE) top = (selected & 0xfff0) - PAGE + COLS;
      return { ...current, top, selected };
    });
  };

  const clear = () => setView((current) => ({ ...current, selected: null }));

  const show = (place: Place, offset: number, custom = view.custom, selected: number | null = offset) => {
    setView({ place, custom, top: topFor(offset), selected });
    setNotFound(false);
  };

  const openPlace = (place: Exclude<Place, "custom">) =>
    show(place, place === "stack" ? Math.min(sp, 0xffff) : 0, view.custom, null);

  const toggleMarks = () => {
    localStorage.setItem(MARKS_KEY, String(!marks));
    setMarks(!marks);
  };

  /** Turns a page, carrying the selection along if there is one. */
  const turnPage = (by: number) =>
    setView((c) => ({
      ...c,
      top: Math.min(0x10000 - PAGE, Math.max(0, c.top + by)),
      selected: c.selected === null ? null : Math.min(0xffff, Math.max(0, c.selected + by)),
    }));

  /** Shows an address, naming the part of the program it is in when it has one. */
  const showAddress = (address: number) => {
    const inside = (place: Place) => {
      const offset = address - segmentOf(place) * 16;
      return offset >= 0 && offset <= 0xffff ? offset : null;
    };
    for (const place of ["data", "stack", "extra"] as const) {
      // Only nearby: every address below 64K is also "in" a segment at zero.
      const offset = inside(place);
      if (offset !== null && offset < 0x1000) return show(place, offset);
    }
    show("custom", address & 0xf, address >> 4);
  };

  const locateWrite = () => {
    if (snap.lastWrite !== null) showAddress(snap.lastWrite);
  };

  /** A variable name, an offset, or segment:offset. */
  const goTo = () => {
    const text = query.trim();
    if (!text) return;
    const variable = snap.dataLabels.find((v) => v.name.toLowerCase() === text.toLowerCase());
    if (variable) return show("data", variable.offset);
    const match = /^(?:([0-9a-f]{1,4})h?\s*:\s*)?([0-9a-f]{1,4})h?$/i.exec(text);
    if (!match) return setNotFound(true);
    const offset = parseInt(match[2], 16);
    if (match[1] === undefined) return show(view.place, offset);
    const wanted = parseInt(match[1], 16);
    const named = PLACES.find((p) => segmentOf(p.id) === wanted);
    show(named?.id ?? "custom", offset, wanted);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape") return clear();
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -COLS, ArrowDown: COLS, PageUp: -PAGE, PageDown: PAGE }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    select(view.selected === null ? view.top : view.selected + step);
  };

  const jumps: ContextItem[] = [
    { text: "Go to last change", enabled: snap.lastWrite !== null, action: locateWrite },
    { text: "Go to stack pointer", action: () => openPlace("stack") },
  ];

  const selected = view.selected;
  const value = selected === null ? 0 : byteAt(selected);
  const word = selected === null ? 0 : value + byteAt(selected + 1) * 256;
  const owner = selected === null ? undefined : variableAt(selected);
  const hint =
    view.place === "data" && snap.segs[3] !== snap.dataSeg && snap.dataLabels.length > 0
      ? `DS is ${hex(snap.segs[3], 4)}h, so your program can't reach these yet. Load it with MOV AX, @DATA then MOV DS, AX.`
      : view.place === "stack"
        ? sp < snap.stackTop
          ? `${snap.stackTop - sp} bytes are on the stack. SP points at the newest one, and PUSH moves it down.`
          : "The stack is empty. PUSH writes below the address SP points at."
        : null;

  const tool = "grid h-7 w-7 place-items-center rounded-md border border-line text-muted enabled:hover:text-fg disabled:opacity-40";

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
      className="mem-body flex h-full w-full min-h-0 flex-col overflow-hidden"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div data-tour="memory-go" role="group" aria-label="Part of memory" className="flex rounded-md border border-line p-0.5">
          {PLACES.map((place) => (
            <button
              key={place.id}
              type="button"
              title={`${place.about} (${place.register})`}
              aria-pressed={view.place === place.id}
              onClick={() => openPlace(place.id)}
              className={cn("rounded px-2.5 py-1 text-[11px] font-semibold", view.place === place.id ? "bg-accent/10 text-accent" : "text-muted hover:text-fg")}
            >
              {place.label}
              <span className="ml-1 font-mono text-[10px] font-normal opacity-70">{place.register}</span>
            </button>
          ))}
        </div>
        <form
          data-tour="memory-go"
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            goTo();
          }}
        >
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setNotFound(false);
            }}
            placeholder="Go to name or address"
            aria-label="Go to a variable name, offset or segment:offset"
            aria-invalid={notFound}
            spellCheck={false}
            className={cn("h-7 w-44 rounded-md border bg-bg px-2 font-mono text-[11px] text-fg outline-none focus:border-accent/40", notFound ? "border-danger" : "border-line")}
          />
          <button type="submit" className="h-7 rounded-md border border-line px-2 text-[11px] text-muted hover:text-fg">
            Go
          </button>
        </form>
        {notFound && <span className="text-[11px] text-danger">No variable or address like that</span>}
        <div className="ml-auto flex items-center gap-1">
          <button data-tour="memory-marks" type="button" onClick={toggleMarks} aria-pressed={marks} title="Mark where each variable is among the bytes" className={cn("flex h-7 items-center gap-1 rounded-md border px-2 text-[11px]", marks ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:text-fg")}>
            <Tag size={12} /> Show variables
          </button>
          <button data-tour="memory-marks" type="button" onClick={locateWrite} disabled={snap.lastWrite === null} title={snap.lastWrite === null ? "Nothing has been written yet" : "Show the last changed byte"} className="flex h-7 items-center gap-1 rounded-md border border-line px-2 text-[11px] text-muted enabled:hover:text-accent disabled:opacity-40">
            <Crosshair size={12} /> Last change
          </button>
          <button type="button" onClick={() => turnPage(-PAGE)} disabled={view.top === 0} aria-label="Previous memory page" title="Previous 256 bytes" className={tool}>
            <ChevronLeft size={13} />
          </button>
          <button type="button" onClick={() => turnPage(PAGE)} disabled={view.top >= 0x10000 - PAGE} aria-label="Next memory page" title="Next 256 bytes" className={tool}>
            <ChevronRight size={13} />
          </button>
        </div>
      </header>

      <p className="shrink-0 border-b border-line px-3 py-1.5 text-[11px] text-muted">
        <b className="font-mono text-fg">Segment {hex(segment, 4)}h</b> · {PLACES.find((p) => p.id === view.place)?.about ?? "Chosen address"}
        {hint && <span className="ml-1 text-warn">— {hint}</span>}
      </p>

      <div className="mem-layout">
        <div ref={gridRef} tabIndex={0} onKeyDown={onKeyDown} aria-label="Memory bytes; arrow keys move the selection" className="mem-grid outline-none">
          <table className="border-collapse font-mono text-xs leading-[1.7]">
            <thead className="sticky top-0 bg-bg text-[10px] text-faint">
              <tr>
                <th className="pr-3 text-right font-semibold">Offset</th>
                <th className="whitespace-nowrap text-left font-semibold">
                  {Array.from({ length: COLS }, (_, c) => (
                    <span key={c} className={cn("inline-block w-6 text-center", c === 7 && "mr-2", selected !== null && c === selected % COLS && "text-accent")}>
                      {c.toString(16).toUpperCase()}
                    </span>
                  ))}
                </th>
                <th className="pl-3 text-left font-semibold">Text</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: ROWS }, (_, r) => {
                const row = view.top + r * COLS;
                return (
                  <tr key={row}>
                    <td className={cn("select-none pr-3 text-right", selected !== null && row === (selected & 0xfff0) ? "text-accent" : "text-faint")}>{hex(row, 4)}</td>
                    <td className="whitespace-nowrap">
                      {Array.from({ length: COLS }, (_, c) => {
                        const offset = row + c;
                        const byte = byteAt(offset);
                        const address = physical(segment, offset);
                        const hit = writes.has(address);
                        const named = variableAt(offset);
                        const marked = marks ? named : undefined;
                        const stacked = onStack(offset);
                        return (
                          <span
                            key={c}
                            data-offset={offset}
                            title={named ? `${named.name}${offset > named.offset ? ` + ${offset - named.offset}` : ""}` : undefined}
                            onClick={() => {
                              // Clicking the chosen byte again lets go of it.
                              if (offset === selected) clear();
                              else select(offset);
                              gridRef.current?.focus({ preventScroll: true });
                            }}
                            onContextMenu={(event) => {
                              select(offset);
                              const label = `${hex(segment, 4)}:${hex(offset, 4)}`;
                              showContextMenu(event, [
                                { text: `Copy value (${hex(byte, 2)}H)`, action: () => copyText(hex(byte, 2)) },
                                { text: `Copy address (${label})`, action: () => copyText(label) },
                                { text: "Copy row", action: () => copyText(memory.slice(r * COLS, (r + 1) * COLS).map((b) => hex(b, 2)).join(" ")) },
                                "separator",
                                ...jumps,
                              ]);
                            }}
                            className={cn(
                              "inline-block w-6 cursor-pointer text-center hover:bg-hover",
                              c === 7 && "mr-2",
                              hit ? "bg-written font-bold text-written-fg" : marked || stacked ? "bg-info/15 text-fg" : marks || view.place === "stack" ? "text-faint" : "text-muted",
                              marked && offset === marked.offset && "border-l-2 border-info",
                              view.place === "stack" && offset === sp && "border-b-2 border-warn",
                              address === snap.lastWrite && "ring-2 ring-inset ring-written",
                              offset === selected && "outline outline-2 -outline-offset-1 outline-accent"
                            )}
                          >
                            {hex(byte, 2)}
                          </span>
                        );
                      })}
                    </td>
                    <td className="select-none whitespace-pre pl-3 text-muted">
                      {Array.from({ length: COLS }, (_, c) => (
                        <span key={c} className={cn(row + c === selected && "bg-accent/20 text-fg")}>
                          {character(byteAt(row + c))}
                        </span>
                      ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {(selected !== null || marks) && (
          <aside className="mem-aside space-y-3 text-xs">
            {selected !== null && (
              <section aria-label="Selected byte" aria-live="polite">
                <h2 className="mb-1 flex items-baseline justify-between text-[10px] font-bold uppercase tracking-[0.16em] text-faint">
                  Selected byte
                  <button type="button" onClick={clear} title="Clear the selection (Esc)" className="rounded px-1 font-medium normal-case tracking-normal text-muted hover:text-fg">
                    Clear
                  </button>
                </h2>
                <p className="font-mono text-lg font-semibold text-accent">
                  {hex(value, 2)}h
                  {owner && (
                    <span className="ml-2 rounded bg-info/15 px-1.5 text-[11px] text-fg">
                      {owner.name}
                      {selected > owner.offset && ` + ${selected - owner.offset}`}
                    </span>
                  )}
                  {view.place === "stack" && selected === sp && <span className="ml-2 rounded border border-warn/40 px-1.5 text-[11px] text-warn">SP</span>}
                </p>
                <dl className="mt-1">
                  <Fact label="Decimal">
                    {value}
                    {value > 127 && <span className="text-muted"> or {signed(value, 8)}</span>}
                  </Fact>
                  <Fact label="Binary">{groupBin(value, 8)}</Fact>
                  <Fact label="Character">{value >= 32 ? `'${character(value)}'` : "control code"}</Fact>
                  <Fact label="Word here">{hex(word, 4)}h</Fact>
                  <Fact label="Address">
                    {hex(segment, 4)}:{hex(selected, 4)}
                  </Fact>
                </dl>
                <p className="mt-1 rounded-md bg-surface px-2 py-1.5 font-mono text-[11px] leading-relaxed text-muted">
                  {hex(segment, 4)}h × 10h + {hex(selected, 4)}h
                  <br />= <b className="text-fg">{hex(physical(segment, selected), 5)}h</b> physical
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-faint">
                  A word is stored low byte first: {hex(word & 0xff, 2)} then {hex(word >> 8, 2)} reads as {hex(word, 4)}h.
                </p>
              </section>
            )}

            {marks && (
              <section aria-label="Variables">
                <h2 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-faint">Variables</h2>
                {snap.dataLabels.length === 0 ? (
                  <p className="text-[11px] leading-relaxed text-faint">None yet. Declare one under .DATA, such as NUM DB 5.</p>
                ) : (
                  <ul>
                    {snap.dataLabels.map((variable) => (
                      <li key={variable.name}>
                        <button
                          type="button"
                          onClick={() => show("data", variable.offset)}
                          className={cn("flex w-full items-baseline gap-2 border-t border-line px-1 py-1 text-left font-mono hover:bg-hover", owner?.name === variable.name && "bg-info/15")}
                        >
                          <b className="max-w-[45%] shrink-0 truncate text-fg">{variable.name}</b>
                          <span className="shrink-0 text-[10px] uppercase text-faint">{variable.type}</span>
                          <span className="ml-auto truncate text-muted">{preview(variable, data)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </aside>
        )}
      </div>

      <footer className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5 text-[11px] text-muted">
        {(marks || view.place === "stack") && (
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 border-l-2 border-info bg-info/15" /> {view.place === "stack" ? "on the stack" : "a variable"}
          </span>
        )}
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 bg-written" /> just written
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 ring-2 ring-inset ring-written" /> last change
        </span>
        <span className="ml-auto text-faint">Unused memory holds leftover values</span>
      </footer>
    </section>
  );
}
