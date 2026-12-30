import { useLayoutEffect, useRef, useState } from "react";
import { ASCII_CONTROLS, cp437Char } from "../cp437";
import { hex } from "../utils";
import ValueDialog from "./ValueDialog";

const CODES = Array.from({ length: 256 }, (_, code) => ({
  code,
  hex: hex(code, 2),
  glyph: code === 0 || code === 32 || code === 255 ? "" : cp437Char(code),
  name: ASCII_CONTROLS[code] ?? (code === 32 ? "space" : code === 255 ? "nbsp" : ""),
}));

/** Narrowest a column gets, and the space between two, in pixels. */
const COLUMN_WIDTH = 120;
const COLUMN_GAP = 8;
/** Shared by a column's header and its rows, so they line up. */
const ROW = "grid grid-cols-[2rem_2rem_1fr] items-baseline gap-1 px-1";

/**
 * A character, a decimal number, hex ("41h", "0x41") or a control name.
 * A single digit is both a character and a number, so both are listed.
 */
function matches(entry: (typeof CODES)[number], query: string) {
  if (query === " ") return entry.code === 32;
  if (query.length === 1) return entry.glyph === query || (/[0-9]/.test(query) && entry.code === Number(query));
  const text = query.trim().toUpperCase();
  const asHex = text.match(/^(?:0X([0-9A-F]+)|([0-9A-F]+)H)$/);
  if (asHex) return entry.code === parseInt(asHex[1] ?? asHex[2], 16);
  if (/^[0-9]+$/.test(text)) return entry.code === Number(text) || entry.hex === text;
  return !text || entry.name.toUpperCase() === text;
}

export default function AsciiPanel() {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number | null>(null);
  const shown = CODES.filter((entry) => matches(entry, query));

  // As many columns as fit, each under its own headers.
  const chart = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const element = chart.current!;
    const observer = new ResizeObserver(([entry]) =>
      setFit(Math.max(1, Math.floor((entry.contentRect.width + COLUMN_GAP) / (COLUMN_WIDTH + COLUMN_GAP))))
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const rows = Math.ceil(shown.length / fit);
  const columns = Array.from({ length: rows ? Math.ceil(shown.length / rows) : 0 }, (_, i) =>
    shown.slice(i * rows, (i + 1) * rows)
  );

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find: A, 65, 41h, ESC"
          spellCheck={false}
          aria-label="Find a character"
          className="w-52 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-xs text-fg outline-none placeholder:text-faint focus:border-accent"
        />
        <span className="ml-auto text-[11px] text-faint">Code page 437</span>
      </header>

      <div ref={chart} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {/* columns read top to bottom, like a printed chart */}
        <div className="grid gap-2 font-mono text-xs" style={{ gridTemplateColumns: `repeat(${fit}, minmax(0, 1fr))` }}>
          {columns.map((column) => (
            <div key={column[0].code}>
              <div aria-hidden className={`${ROW} sticky top-0 border-b border-line bg-bg py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted`}>
                <span className="text-right">Dec</span>
                <span className="text-right">Hex</span>
                <span className="pl-1">Char</span>
              </div>
              <ul className="pt-1">
                {column.map((entry) => (
                  <li key={entry.code}>
                    <button
                      type="button"
                      onClick={() => setPicked(entry.code)}
                      className={`${ROW} w-full rounded py-0.5 text-left hover:bg-hover`}
                    >
                      <span className="text-right text-fg">{entry.code}</span>
                      <span className="text-right text-accent">{entry.hex}</span>
                      <span className="truncate pl-1 text-fg">
                        {entry.glyph}
                        {entry.name && <span className="ml-1 text-[10px] text-faint">{entry.name}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {!shown.length && <p className="p-3 text-center text-xs text-faint">No character matches.</p>}
      </div>

      {picked !== null && (
        <ValueDialog label={`Character ${picked}`} value={picked} bits={8} onClose={() => setPicked(null)} />
      )}
    </section>
  );
}
