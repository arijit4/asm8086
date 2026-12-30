import type { AluValue, Snapshot } from "../emulator/machine";
import { cn, groupBin, hex } from "../utils";

const FLAGS = [
  { name: "CF", bit: 0 },
  { name: "PF", bit: 2 },
  { name: "AF", bit: 4 },
  { name: "ZF", bit: 6 },
  { name: "SF", bit: 7 },
  { name: "OF", bit: 11 },
];

const signed = ({ value, bits }: AluValue) => (value >= 2 ** (bits - 1) ? value - 2 ** bits : value);

/** Binary in groups of four, at the width of the value. */
function binary({ value, bits }: AluValue) {
  if (bits === 1) return String(value);
  if (bits === 32) return `${groupBin(value >>> 16, 16)} ${groupBin(value & 0xffff, 16)}`;
  return groupBin(value, bits);
}

function Rows({ title, values }: { title: string; values: AluValue[] }) {
  return (
    <tbody>
      <tr>
        <th colSpan={5} className="pb-0.5 pt-3 text-left text-[10px] font-bold uppercase tracking-[0.16em] text-faint">
          {title}
        </th>
      </tr>
      {values.map((entry) => (
        <tr key={entry.label} className="border-t border-line">
          <td className="py-1.5 pr-3 text-muted">{entry.label}</td>
          <td className="py-1.5 pr-3 text-right font-semibold text-accent">{hex(entry.value, Math.ceil(entry.bits / 4))}</td>
          <td className="py-1.5 pr-3 text-right text-fg">{entry.value}</td>
          <td className="py-1.5 pr-3 text-right text-muted">{entry.bits > 1 ? signed(entry) : ""}</td>
          <td className="whitespace-nowrap py-1.5 text-right text-fg">{binary(entry)}</td>
        </tr>
      ))}
    </tbody>
  );
}

export default function AluPanel({ snap }: { snap: Snapshot }) {
  const alu = snap.alu;
  if (!alu) {
    return (
      <p className="p-4 text-center text-xs text-faint">
        No arithmetic or logic instruction has run yet. Step through a program to see its operands and result here.
      </p>
    );
  }

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 items-baseline gap-3 border-b border-line px-3 py-2 font-mono text-xs">
        <b className="text-sm text-fg">{alu.op}</b>
        <span className="text-muted">line {alu.line}</span>
        <span className="ml-auto text-faint">instruction {alu.cycle}</span>
      </header>

      <div className="min-h-0 flex-1 overflow-auto px-3 pb-3">
        <table className="w-full border-collapse font-mono text-xs">
          <thead className="text-[10px] uppercase tracking-wider text-muted">
            <tr>
              <th aria-label="Value" />
              <th className="pt-2 pr-3 text-right font-semibold">Hex</th>
              <th className="pt-2 pr-3 text-right font-semibold">Unsigned</th>
              <th className="pt-2 pr-3 text-right font-semibold">Signed</th>
              <th className="pt-2 text-right font-semibold">Binary</th>
            </tr>
          </thead>
          <Rows title="In" values={alu.inputs} />
          <Rows title="Out" values={alu.outputs} />
        </table>

        <p className="pb-1 pt-4 font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-faint">
          Flags, before → after
        </p>
        <ul className="grid grid-cols-6 gap-1 text-center font-mono text-xs">
          {FLAGS.map(({ name, bit }) => {
            const before = (alu.flagsBefore >> bit) & 1;
            const after = (alu.flagsAfter >> bit) & 1;
            return (
              <li
                key={name}
                className={cn("rounded border py-1", before !== after ? "border-accent/40 bg-accent/10" : "border-line")}
              >
                <span className="block text-[10px] font-bold text-muted">{name}</span>
                <span className={before !== after ? "text-accent" : "text-fg"}>
                  {before} → {after}
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
