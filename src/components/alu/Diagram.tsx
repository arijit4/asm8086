/** The 8086's two halves, the execution unit and the bus interface unit. */
import { useId } from "react";
import type { AluOp, Snapshot } from "../../emulator/machine";
import { hex } from "../../utils";
import { shown, type Part } from "./explain";

const ACCENT = "var(--app-accent)";
const LINE = "var(--app-faint)";
const TEXT = "var(--app-text)";
const MUTED = "var(--app-muted)";

/** Wires and buses. Those marked `both` carry data either way. */
const PATHS: Array<{ id: string; d: string; both?: boolean }> = [
  { id: "registers-bus", d: "M175 196 V230", both: true },
  { id: "bus-temp", d: "M140 250 V290" },
  { id: "bus-temp", d: "M220 250 V290" },
  { id: "temp-alu", d: "M140 330 V350" },
  { id: "temp-alu", d: "M220 330 V350" },
  { id: "alu-flags", d: "M180 404 V430" },
  { id: "alu-bus", d: "M145 402 V418 H44 V250" },
  { id: "flags-alu", d: "M100 450 H22 V250", both: true },
  { id: "control-alu", d: "M300 377 H260" },
  { id: "queue-control", d: "M486 377 H362" },
  { id: "queue-bus", d: "M396 377 V276 H340 V250" },
  { id: "biu-bus", d: "M392 240 H458", both: true },
  { id: "segments-adder", d: "M495 92 V118", both: true },
  { id: "segments-adder", d: "M555 118 V92" },
  { id: "address", d: "M525 40 V22 H675 V168" },
  { id: "data", d: "M592 196 H638", both: true },
  { id: "fetch", d: "M665 232 V377 H622" },
];

const GENERAL = ["A", "B", "C", "D"];
const POINTERS = ["SP", "BP", "DI", "SI"];
const SEGMENTS = ["CS", "DS", "SS", "ES", "IP"];
const FLAGS: Array<[string, number]> = [["CF", 0], ["PF", 2], ["AF", 4], ["ZF", 6], ["SF", 7], ["OF", 11]];

export default function Diagram({ alu, snap, active }: { alu: AluOp; snap: Snapshot; active: Set<Part> }) {
  const marker = useId().replace(/:/g, "");
  const on = (part: Part) => active.has(part);
  const box = (part: Part) => ({
    fill: on(part) ? ACCENT : "none",
    fillOpacity: on(part) ? 0.16 : 1,
    stroke: on(part) ? ACCENT : LINE,
    strokeWidth: on(part) ? 1.6 : 1,
  });
  const word = (name: string) => {
    const index = ["AX", "CX", "DX", "BX", "SP", "BP", "SI", "DI"].indexOf(name);
    return snap.regs[index];
  };
  const segment = (name: string) => (name === "IP" ? snap.ipAddr : snap.segs[["ES", "CS", "SS", "DS"].indexOf(name)]);

  const label = (x: number, y: number, text: string, color = TEXT, size = 11, bold = false) => (
    <text x={x} y={y} fill={color} fontSize={size} fontWeight={bold ? 700 : 400} textAnchor="middle">
      {text}
    </text>
  );
  /** A register: its name, then what it holds now. */
  const cell = (part: Part, x: number, y: number, width: number, name: string, value: string) => (
    <g key={part}>
      <rect x={x} y={y} width={width} height={20} {...box(part)} />
      {label(x + width * 0.3, y + 14, name, on(part) ? ACCENT : MUTED, 11, true)}
      {label(x + width * 0.7, y + 14, value)}
    </g>
  );

  // With no data to move, the BIU is fetching the next instruction.
  const address = snap.bus?.address ?? (snap.segs[1] * 16 + snap.ipAddr) & 0xfffff;
  const [low, high] = snap.queue;
  const data = snap.bus
    ? hex(snap.bus.data, snap.bus.bits / 4)
    : high !== undefined ? hex(low | (high << 8), 4) : low !== undefined ? hex(low, 2) : "—";

  const operands = alu.inputs.filter((entry) => entry.place?.kind !== "flag").slice(0, 2);

  return (
    <svg viewBox="0 0 720 486" className="font-mono" role="img" aria-label={`Data path of ${alu.op} through the 8086`}>
      <defs>
        {[["idle", LINE], ["active", ACCENT]].map(([state, color]) => (
          <marker key={state} id={`${marker}-${state}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 Z" fill={color} />
          </marker>
        ))}
      </defs>

      <line x1="424" y1="4" x2="424" y2="482" stroke={LINE} strokeDasharray="3 4" />
      {label(360, 18, "Execution Unit", MUTED, 11, true)}
      {label(360, 32, "(EU)", MUTED, 11)}
      {label(560, 450, "Bus Interface Unit", MUTED, 11, true)}
      {label(560, 464, "(BIU)", MUTED, 11)}

      {PATHS.map(({ id, d, both }) => {
        const lit = on(`path:${id}`);
        const end = `url(#${marker}-${lit ? "active" : "idle"})`;
        return (
          <path
            key={d}
            d={d}
            fill="none"
            stroke={lit ? ACCENT : LINE}
            strokeWidth={lit ? 2.5 : 1.2}
            markerEnd={end}
            markerStart={both ? end : undefined}
            className={lit ? "alu-flow" : undefined}
          />
        );
      })}

      {/* general and pointer registers */}
      {GENERAL.map((name, row) => {
        const value = word(`${name}X`);
        return (
          <g key={name}>
            {cell(`reg:${name}H`, 100, 34 + row * 20, 75, `${name}H`, hex(value >> 8, 2))}
            {cell(`reg:${name}L`, 175, 34 + row * 20, 75, `${name}L`, hex(value & 0xff, 2))}
          </g>
        );
      })}
      {POINTERS.map((name, row) => cell(`reg:${name}`, 100, 114 + row * 20, 150, name, hex(word(name), 4)))}

      <rect x="10" y="232" width="382" height="16" {...box("bus")} />
      {label(280, 244, "ALU data bus (16)", on("bus") ? ACCENT : MUTED, 10, true)}

      <rect x="96" y="292" width="168" height="38" {...box("temp")} />
      {label(180, 305, "Temp. registers", on("temp") ? ACCENT : MUTED, 10, true)}
      {operands.map((entry, i) => (
        <g key={entry.label}>{label(operands.length === 1 ? 180 : 140 + i * 80, 323, shown(entry), TEXT, 12, true)}</g>
      ))}

      <path d="M90 352 H160 L180 366 L200 352 H270 L240 402 H120 Z" {...box("alu")} />
      {label(180, 385, "ALU", MUTED, 10)}
      {label(180, 398, alu.op, on("alu") ? ACCENT : TEXT, 13, true)}

      <rect x="100" y="432" width="180" height="40" {...box("flags")} />
      {FLAGS.map(([name, bit], i) => {
        const changed = ((alu.flagsBefore ^ alu.flagsAfter) >> bit) & 1;
        return (
          <g key={name}>
            {label(116 + i * 30, 448, name, changed ? ACCENT : MUTED, 10, true)}
            {label(116 + i * 30, 463, String((alu.flagsAfter >> bit) & 1), changed ? ACCENT : TEXT, 11, !!changed)}
          </g>
        );
      })}

      <rect x="302" y="352" width="60" height="50" {...box("control")} />
      {label(332, 374, "EU", on("control") ? ACCENT : MUTED, 10, true)}
      {label(332, 390, "control", on("control") ? ACCENT : MUTED, 10, true)}

      {/* instruction queue */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <g key={i}>
          <rect x={488 + i * 22} y="364" width="22" height="26" {...box("queue")} />
          {label(499 + i * 22, 381, snap.queue[i] === undefined ? "--" : hex(snap.queue[i], 2), snap.queue[i] === undefined ? MUTED : TEXT, 10)}
        </g>
      ))}
      {label(554, 404, "Instruction queue", on("queue") ? ACCENT : MUTED, 10)}
      {label(455, 370, "Q (8)", MUTED, 10)}

      {/* address adder, segment registers and the external bus */}
      <path d="M450 40 H510 L525 54 L540 40 H600 L575 90 H475 Z" {...box("adder")} />
      {label(525, 80, "Σ", on("adder") ? ACCENT : TEXT, 18, true)}
      {SEGMENTS.map((name, row) => cell(`seg:${name}`, 460, 120 + row * 18, 130, name, hex(segment(name), 4)))}
      <rect x="460" y="212" width="130" height="34" {...box("segments")} />
      {label(525, 226, "Internal comm.", MUTED, 10)}
      {label(525, 239, "registers", MUTED, 10)}
      <rect x="640" y="170" width="70" height="60" {...box("bus-control")} />
      {label(675, 190, "Bus", on("bus-control") ? ACCENT : MUTED, 10, true)}
      {label(675, 204, "control", on("bus-control") ? ACCENT : MUTED, 10, true)}
      {label(675, 218, "logic", on("bus-control") ? ACCENT : MUTED, 10, true)}
      {label(600, 16, `A (20)  ${hex(address, 5)}`, on("path:address") ? ACCENT : TEXT, 10)}
      {label(615, 188, "D (16)", on("path:data") ? ACCENT : MUTED, 10)}
      {label(615, 210, data, on("path:data") ? ACCENT : TEXT, 10, true)}
    </svg>
  );
}
