import { useState } from "react";
import { ASCII_CONTROLS, cp437Char } from "../cp437";
import { hex } from "../utils";
import ValueDialog from "./ValueDialog";

const CODES = Array.from({ length: 256 }, (_, code) => ({
  code,
  hex: hex(code, 2),
  glyph: code === 0 || code === 32 || code === 255 ? "" : cp437Char(code),
  name: ASCII_CONTROLS[code] ?? (code === 32 ? "space" : code === 255 ? "nbsp" : ""),
}));

/** A character, a decimal number, hex ("41h", "0x41") or a control name. */
function matches(entry: (typeof CODES)[number], query: string) {
  if (query.length === 1 && !/[0-9]/.test(query)) return entry.glyph === query;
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
        <span className="ml-auto text-[11px] text-faint">Dec · Hex · Char (code page 437)</span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {/* columns read top to bottom, like a printed chart */}
        <ul className="gap-2 font-mono text-xs [column-width:7.5rem]">
          {shown.map((entry) => (
            <li key={entry.code} className="break-inside-avoid">
              <button
                type="button"
                onClick={() => setPicked(entry.code)}
                className="grid w-full grid-cols-[2rem_2rem_1fr] items-baseline gap-1 rounded px-1 py-0.5 text-left hover:bg-hover"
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
        {!shown.length && <p className="p-3 text-center text-xs text-faint">No character matches.</p>}
      </div>

      {picked !== null && (
        <ValueDialog label={`Character ${picked}`} value={picked} bits={8} onClose={() => setPicked(null)} />
      )}
    </section>
  );
}
