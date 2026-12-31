import { useEffect, useMemo, useState } from "react";
import { copyText, showContextMenu } from "../contextMenu";
import { cp437Char } from "../cp437";
import type { Machine, Snapshot } from "../emulator/machine";
import { cn, hex } from "../utils";
import ValueDialog from "./ValueDialog";

/** Most words listed; a stack deeper than this is cut off at the bottom. */
const LIMIT = 512;

const printable = (byte: number) => (byte === 0 || byte === 32 || byte === 255 ? "·" : cp437Char(byte));

export default function StackPanel({ machine, snap }: { machine: Machine; snap: Snapshot }) {
  const ss = snap.segs[2];
  const sp = snap.regs[4];
  const bp = snap.regs[5];
  // A program that moves SP above the declared stack is using the whole segment.
  const top = sp <= snap.stackTop ? snap.stackTop : 0x10000;
  // SP wraps to 0 when the last word of a full segment is popped.
  const depth = top === 0x10000 && sp === 0 ? 0 : Math.max(0, Math.floor((top - sp) / 2));
  const shown = Math.min(depth, LIMIT);

  const [bytes, setBytes] = useState<number[]>([]);
  const [picked, setPicked] = useState<number | null>(null);
  const written = useMemo(() => new Set(snap.writes), [snap.writes]);
  const base = ss * 16 + sp;

  useEffect(() => {
    let active = true;
    if (!shown) {
      setBytes([]);
      return;
    }
    machine.readMemory(base & 0xfffff, shown * 2).then((read) => {
      if (active) setBytes(read);
    }).catch((error: unknown) => console.error("Unable to read the stack:", error));
    return () => {
      active = false;
    };
  }, [machine, base, shown, snap.cycles, snap.writes]);

  const words = Array.from({ length: Math.min(shown, Math.floor(bytes.length / 2)) }, (_, i) => {
    const offset = sp + i * 2;
    return {
      offset,
      value: bytes[i * 2] | (bytes[i * 2 + 1] << 8),
      changed: written.has(base + i * 2) || written.has(base + i * 2 + 1),
    };
  });
  const pickedWord = words.find((word) => word.offset === picked);

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 gap-4 border-b border-line px-3 py-2 font-mono text-xs text-muted">
        <span>SS <b className="text-fg">{hex(ss, 4)}</b></span>
        <span>SP <b className="text-fg">{hex(sp, 4)}</b></span>
        <span>BP <b className="text-fg">{hex(bp, 4)}</b></span>
        <span className="ml-auto">{depth} {depth === 1 ? "word" : "words"}</span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {!depth ? (
          <p className="p-4 text-center text-xs text-faint">The stack is empty.</p>
        ) : (
          <table data-tour="stack" className="w-full border-collapse font-mono text-xs">
            <thead className="sticky top-0 bg-bg text-[10px] uppercase tracking-wider text-muted">
              <tr className="border-b border-line">
                <th className="px-3 py-1.5 text-left font-semibold">Address</th>
                <th className="py-1.5 text-right font-semibold">Hex</th>
                <th className="py-1.5 text-right font-semibold">Dec</th>
                <th className="py-1.5 pl-4 text-left font-semibold">Chars</th>
                <th className="px-3 py-1.5" aria-label="Pointers" />
              </tr>
            </thead>
            <tbody>
              {words.map((word) => (
                <tr
                  key={word.offset}
                  onClick={() => setPicked(word.offset)}
                  onContextMenu={(event) =>
                    showContextMenu(event, [
                      { text: "Show value", action: () => setPicked(word.offset) },
                      "separator",
                      { text: "Copy value", action: () => copyText(hex(word.value, 4)) },
                      { text: "Copy address", action: () => copyText(`${hex(ss, 4)}:${hex(word.offset, 4)}`) },
                    ])
                  }
                  className={cn("cursor-pointer border-b border-line/60", word.changed ? "bg-written text-written-fg" : "hover:bg-hover")}
                >
                  <td className={cn("px-3 py-1", !word.changed && "text-muted")}>{hex(ss, 4)}:{hex(word.offset, 4)}</td>
                  <td className="py-1 text-right font-semibold">{hex(word.value, 4)}</td>
                  <td className="py-1 text-right">{word.value}</td>
                  <td className="whitespace-pre py-1 pl-4">{printable(word.value >> 8)} {printable(word.value & 0xff)}</td>
                  <td className={cn("px-3 py-1 text-right font-bold", !word.changed && "text-accent")}>
                    {[word.offset === sp && "SP", word.offset === bp && "BP"].filter(Boolean).join(" ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {depth > LIMIT && <p className="p-2 text-center text-xs text-faint">Showing the top {LIMIT} words.</p>}
      </div>

      {pickedWord && (
        <ValueDialog label={`Stack ${hex(pickedWord.offset, 4)}`} value={pickedWord.value} bits={16} onClose={() => setPicked(null)} />
      )}
    </section>
  );
}
