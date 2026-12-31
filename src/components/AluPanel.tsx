import { useEffect, useState, type ReactNode } from "react";
import type { AluOp, AluValue, Snapshot } from "../emulator/machine";
import { cn, groupBin, hex } from "../utils";
import Diagram from "./alu/Diagram";
import { explain } from "./alu/explain";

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

/** The diagram and its steps; choosing a step lights up only that part. */
function Walkthrough({ alu, snap, children }: { alu: AluOp; snap: Snapshot; children: ReactNode }) {
  const [chosen, setChosen] = useState<number | null>(null);
  useEffect(() => setChosen(null), [alu.cycle, alu.op]);
  const steps = explain(alu);
  const active = new Set(steps.filter((_, i) => chosen === null || chosen === i).flatMap((step) => step.parts));

  return (
    <div className="alu-layout">
      <div className="alu-diagram">
        <Diagram alu={alu} snap={snap} active={active} />
      </div>
      <div className="alu-details">
        <div className="mb-1 mt-3 flex items-center justify-between">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-faint">What happened</p>
          <button
            type="button"
            onClick={() => setChosen(null)}
            aria-pressed={chosen === null}
            className={cn("rounded border px-2 py-0.5 text-[11px]", chosen === null ? "border-accent/40 text-accent" : "border-line text-muted hover:text-fg")}
          >
            Whole path
          </button>
        </div>
        <ol className="space-y-1">
          {steps.map((step, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => setChosen(chosen === i ? null : i)}
                aria-pressed={chosen === i}
                className={cn(
                  "flex w-full gap-2.5 rounded-md border px-2.5 py-1.5 text-left text-xs leading-relaxed",
                  chosen === i ? "border-accent/40 bg-accent/10" : "border-line hover:bg-hover"
                )}
              >
                <span className="font-mono font-bold text-accent">{i + 1}</span>
                <span className="text-muted">
                  <b className="text-fg">{step.title}. </b>
                  {step.text}
                </span>
              </button>
            </li>
          ))}
        </ol>
        {children}
      </div>
    </div>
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

      <div className="alu-body">
        <Walkthrough alu={alu} snap={snap}>
          <table className="mt-3 w-full border-collapse border-t border-line font-mono text-xs">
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
        </Walkthrough>
      </div>
    </section>
  );
}
