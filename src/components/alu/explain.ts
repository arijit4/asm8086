/** The last ALU operation as a walk through the 8086, one step at a time. */
import type { AluOp, AluPlace, AluValue } from "../../emulator/machine";
import { hex } from "../../utils";

/** The pieces of the diagram a step lights up. */
export type Part = string;

export interface Step {
  title: string;
  text: string;
  parts: Part[];
}

export const shown = ({ value, bits }: AluValue) => (bits === 1 ? String(value) : `${hex(value, Math.ceil(bits / 4))}h`);

/** The diagram cells a register name covers. */
export function registerCells(name: string): Part[] {
  if (["AX", "BX", "CX", "DX"].includes(name)) return [`reg:${name[0]}H`, `reg:${name[0]}L`];
  if (name === "DX:AX") return ["reg:DH", "reg:DL", "reg:AH", "reg:AL"];
  if (["CS", "DS", "SS", "ES"].includes(name)) return [`seg:${name}`];
  return [`reg:${name}`];
}

const VERBS: Record<string, [name: string, symbol: string]> = {
  ADD: ["adds", "+"], ADC: ["adds with carry", "+"], SUB: ["subtracts", "−"], SBB: ["subtracts with borrow", "−"],
  CMP: ["compares", "−"], SCASB: ["compares", "−"], SCASW: ["compares", "−"], CMPSB: ["compares", "−"], CMPSW: ["compares", "−"],
  AND: ["ANDs", "AND"], TEST: ["tests", "AND"], OR: ["ORs", "OR"], XOR: ["XORs", "XOR"],
  INC: ["adds one to", "+"], DEC: ["takes one from", "−"], MUL: ["multiplies", "×"], IMUL: ["multiplies", "×"],
  DIV: ["divides", "÷"], IDIV: ["divides", "÷"],
};

type Memory = Extract<AluPlace, { kind: "memory" }>;

const address = (m: Memory) => `${m.segment} × 10h + ${hex(m.offset, 4)}h = ${hex(m.address, 5)}h`;

const FLAG_BITS: Array<[string, number]> = [["CF", 0], ["PF", 2], ["AF", 4], ["ZF", 6], ["SF", 7], ["OF", 11]];

function source(entry: AluValue) {
  const place = entry.place;
  if (place?.kind === "register") return `${shown(entry)} from ${place.name}`;
  if (place?.kind === "memory") return `${shown(entry)} from memory`;
  if (place?.kind === "flag") return `the carry flag (${entry.value})`;
  return `${shown(entry)} from the instruction`;
}

export function explain(alu: AluOp): Step[] {
  const steps: Step[] = [
    {
      title: "Decode",
      text: `The instruction bytes wait in the queue. The EU control system takes ${alu.op} and tells the ALU what to do.`,
      parts: ["path:fetch", "queue", "path:queue-control", "control", "path:control-alu"],
    },
  ];

  const inMemory = alu.inputs.filter((entry) => entry.place?.kind === "memory");
  for (const entry of inMemory) {
    const memory = entry.place as Memory;
    steps.push({
      title: "Read memory",
      text: `The BIU adds the segment and offset (${address(memory)}), reads ${shown(entry)} there and puts it on the ALU data bus.`,
      parts: [
        `seg:${memory.segment}`, "segments", "path:segments-adder", "adder", "path:address", "bus-control",
        "path:data", "path:biu-bus", "bus",
      ],
    });
  }

  const parts: Part[] = ["bus", "path:bus-temp", "temp"];
  for (const { place } of alu.inputs) {
    if (place?.kind === "register") parts.push(...registerCells(place.name), "path:registers-bus");
    else if (place?.kind === "immediate") parts.push("queue", "path:queue-bus");
    else if (place?.kind === "memory") parts.push("path:biu-bus");
    else if (place?.kind === "flag") parts.push("flags", "path:flags-alu");
  }
  steps.push({
    title: "Load operands",
    text: `The temporary registers receive ${alu.inputs.map(source).join(" and ")}.`,
    parts,
  });

  const changed = FLAG_BITS.filter(([, bit]) => ((alu.flagsBefore ^ alu.flagsAfter) >> bit) & 1).map(
    ([name, bit]) => `${name} → ${(alu.flagsAfter >> bit) & 1}`
  );
  const [verb, symbol] = VERBS[alu.op] ?? [`applies ${alu.op} to`, ""];
  const operands = alu.inputs.filter((entry) => entry.place?.kind !== "flag");
  const carry = alu.inputs.find((entry) => entry.place?.kind === "flag");
  const sum = symbol && operands.length === 2 ? operands.map(shown).join(` ${symbol} `) : operands.map(shown).join(", ");
  const results = alu.outputs.map(shown).join(" and ");
  steps.push({
    title: "Execute",
    text:
      `The ALU ${verb}: ${sum}${carry ? ` ${symbol} carry ${carry.value}` : ""} = ${results}. ` +
      (changed.length ? `Flags that change: ${changed.join(", ")}.` : "No flag changes."),
    parts: ["temp", "path:temp-alu", "alu", "path:alu-flags", "flags"],
  });

  const store: Part[] = [];
  const places: string[] = [];
  for (const output of alu.outputs) {
    const place = output.place;
    if (place?.kind === "register") {
      store.push("alu", "path:alu-bus", "bus", "path:registers-bus", ...registerCells(place.name));
      places.push(`${shown(output)} goes back over the bus into ${place.name}`);
    } else if (place?.kind === "memory") {
      store.push(
        "alu", "path:alu-bus", "bus", "path:biu-bus", "segments", `seg:${place.segment}`, "path:segments-adder",
        "adder", "path:address", "bus-control", "path:data"
      );
      places.push(`the BIU writes ${shown(output)} to memory at ${hex(place.address, 5)}h`);
    }
  }
  const text = places.join("; ");
  steps.push({
    title: "Write back",
    text: text
      ? `${text[0].toUpperCase()}${text.slice(1)}.`
      : `${alu.op} only sets flags, so the result is thrown away.`,
    parts: store.length ? store : ["flags", "path:alu-flags"],
  });
  return steps;
}
