import { useState, type ReactNode } from "react";
import { evaluate, type Width } from "../calc";
import { cp437Char } from "../cp437";
import { cn } from "../utils";

const WIDTHS: Array<[Width, string]> = [[8, "Byte"], [16, "Word"], [32, "DWord"]];

/** Splits from the right into groups: ("1010110", 4) is "101 0110". */
const group = (digits: string, size: number) => digits.replace(new RegExp(`\\B(?=(.{${size}})+$)`, "g"), " ");

export default function CalculatorPanel() {
  const [source, setSource] = useState("");
  const [width, setWidth] = useState<Width>(16);
  const [signed, setSigned] = useState(false);

  let value: bigint | null = null;
  let error: string | null = null;
  if (source.trim()) {
    try {
      value = evaluate(source, width, signed);
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
  }

  const show = (render: (v: bigint) => ReactNode) => (value === null ? <span className="text-faint">—</span> : render(value));
  const characters = (v: bigint) =>
    Array.from({ length: width / 8 }, (_, i) => Number((v >> BigInt(width - 8 * (i + 1))) & 0xffn))
      .map((byte) => (byte === 0 ? "·" : byte === 32 ? "␠" : cp437Char(byte)))
      .join(" ");

  return (
    <section className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
      <div>
        <input
          autoFocus
          value={source}
          onChange={(event) => setSource(event.target.value)}
          placeholder="0FFh + 1010b * 3"
          spellCheck={false}
          aria-label="Expression"
          aria-invalid={error !== null}
          className="w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm text-fg outline-none placeholder:text-faint focus:border-accent"
        />
        <p role="status" className="mt-1 min-h-4 text-[11px] text-danger">{error}</p>
      </div>

      <div className="flex items-center gap-2 text-xs">
        <div className="flex gap-0.5 rounded-lg border border-line p-0.5">
          {WIDTHS.map(([bits, label]) => (
            <button
              key={bits}
              type="button"
              onClick={() => setWidth(bits)}
              aria-pressed={width === bits}
              className={cn("rounded-md px-2.5 py-1", width === bits ? "bg-hover text-fg" : "text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-muted" title="Affects / and %">
          <input type="checkbox" checked={signed} onChange={(event) => setSigned(event.target.checked)} />
          Signed division
        </label>
      </div>

      <dl className="divide-y divide-line rounded-md border border-line font-mono text-xs">
        <Row name="Hex">{show((v) => `${group(v.toString(16).toUpperCase().padStart(width / 4, "0"), 4)}h`)}</Row>
        <Row name="Unsigned">{show((v) => v.toString())}</Row>
        <Row name="Signed">{show((v) => BigInt.asIntN(width, v).toString())}</Row>
        <Row name="Octal">{show((v) => `${v.toString(8)}o`)}</Row>
        <Row name="Binary">{show((v) => `${group(v.toString(2).padStart(width, "0"), 8)}b`)}</Row>
        <Row name="ASCII">{show(characters)}</Row>
      </dl>

      <p className="text-[11px] leading-relaxed text-faint">
        Numbers: 255, 0FFh, 0xFF, 377o, 1010b, 'A'. Operators: + - * / % ( ), and or xor not, shl shr.
      </p>
    </section>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 px-3 py-1.5">
      <dt className="w-16 shrink-0 text-[10px] uppercase tracking-wider text-faint">{name}</dt>
      <dd className="min-w-0 select-text break-all text-fg">{children}</dd>
    </div>
  );
}
