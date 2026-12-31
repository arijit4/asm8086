//! What the arithmetic and logic unit last did, for the ALU view.

use crate::emulator::assembler::{Instruction, Operand};
use crate::emulator::cpu::CPU;
use serde::Serialize;

/// Where a value was read from, or where it was written to.
#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Place {
    Register { name: &'static str },
    Memory { segment: &'static str, base: u16, offset: u16, address: u32 },
    /// Part of the instruction itself, or implied by it.
    Immediate,
    Flag { name: &'static str },
}

#[derive(Clone, Debug, Serialize)]
pub struct AluValue {
    pub label: &'static str,
    pub value: u32,
    pub bits: u8,
    /// `None` for a result that is thrown away.
    pub place: Option<Place>,
}

const WORD_REGISTERS: [&str; 8] = ["AX", "CX", "DX", "BX", "SP", "BP", "SI", "DI"];
const BYTE_REGISTERS: [&str; 8] = ["AL", "CL", "DL", "BL", "AH", "CH", "DH", "BH"];
const SEGMENTS: [&str; 4] = ["ES", "CS", "SS", "DS"];

fn register(name: &'static str) -> Option<Place> {
    Some(Place::Register { name })
}

impl AluValue {
    fn at(mut self, place: Option<Place>) -> Self {
        self.place = place;
        self
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AluOp {
    pub op: String,
    pub line: usize,
    /// Instructions executed when this ran.
    pub cycle: u64,
    pub inputs: Vec<AluValue>,
    pub outputs: Vec<AluValue>,
    pub flags_before: u16,
    pub flags_after: u16,
}

fn value(label: &'static str, value: u32, bits: u8) -> AluValue {
    let mask = if bits >= 32 { u32::MAX } else { (1 << bits) - 1 };
    AluValue { label, value: value & mask, bits, place: None }
}

impl CPU {
    fn memory_place(&self, segment: usize, offset: u16) -> Place {
        let base = self.s[segment];
        Place::Memory { segment: SEGMENTS[segment], base, offset, address: self.phys(base, offset) as u32 }
    }

    fn place(&self, operand: &Operand) -> Option<Place> {
        Some(match operand {
            Operand::Reg { idx, size: 8 } => Place::Register { name: BYTE_REGISTERS[*idx as usize & 7] },
            Operand::Reg { idx, .. } => Place::Register { name: WORD_REGISTERS[*idx as usize & 7] },
            Operand::Sreg { idx } => Place::Register { name: SEGMENTS[*idx as usize & 3] },
            Operand::Mem { base, seg, .. } => {
                // The same choice of segment as `mem_addr`.
                let segment = seg.map_or(if *base == Some(5) { 2 } else { 3 }, |s| s as usize & 3);
                self.memory_place(segment, self.mem_offset(operand)?)
            }
            _ => Place::Immediate,
        })
    }

    fn alu_op(&self, ins: &Instruction, inputs: Vec<AluValue>) -> AluOp {
        AluOp {
            op: ins.op.clone(),
            line: ins.line as usize,
            cycle: self.cycles,
            inputs,
            outputs: Vec::new(),
            flags_before: self.f,
            flags_after: self.f,
        }
    }

    /// Reads the operands before the instruction overwrites them.
    pub(super) fn alu_before(&self, ins: &Instruction) -> Option<AluOp> {
        let op = ins.op.as_str();
        let size = self.operand_size(ins).unwrap_or(16);
        let read = |index: usize| {
            let operand = ins.ops.get(index)?;
            self.read_op(operand, size).ok().map(u32::from)
        };
        let carry = || value("Carry in", u32::from(self.flag(0)), 1).at(Some(Place::Flag { name: "CF" }));
        let from = |index: usize| ins.ops.get(index).and_then(|operand| self.place(operand));

        let inputs = match op {
            "ADD" | "ADC" | "SUB" | "SBB" | "CMP" | "AND" | "OR" | "XOR" | "TEST" => {
                let mut inputs = vec![
                    value("Destination", read(0)?, size).at(from(0)),
                    value("Source", read(1)?, size).at(from(1)),
                ];
                if op == "ADC" || op == "SBB" {
                    inputs.push(carry());
                }
                inputs
            }
            "INC" | "DEC" => vec![
                value("Destination", read(0)?, size).at(from(0)),
                value("Source", 1, size).at(Some(Place::Immediate)),
            ],
            "NEG" | "NOT" => vec![value("Destination", read(0)?, size).at(from(0))],
            "SHL" | "SAL" | "SHR" | "SAR" | "ROL" | "ROR" | "RCL" | "RCR" => {
                let count = match ins.ops.get(1)? {
                    Operand::Reg { .. } => self.get_reg8(1),
                    operand => self.read_op(operand, 8).ok()? as u8,
                } & 0x1f;
                let count_from = match ins.ops.get(1)? {
                    Operand::Reg { .. } => register("CL"),
                    _ => Some(Place::Immediate),
                };
                let mut inputs = vec![
                    value("Destination", read(0)?, size).at(from(0)),
                    value("Count", u32::from(count), 8).at(count_from),
                ];
                if op == "RCL" || op == "RCR" {
                    inputs.push(carry());
                }
                inputs
            }
            "MUL" | "IMUL" | "DIV" | "IDIV" => {
                let size = match ins.ops.first()? {
                    Operand::Reg { size, .. } => *size as u8,
                    Operand::Mem { size: Some(size), .. } => *size as u8,
                    _ => 16,
                };
                let by = u32::from(self.read_op(ins.ops.first()?, size).ok()?);
                let ax = u32::from(self.r[0]);
                let wide = (u32::from(self.r[2]) << 16) | ax;
                match (op.ends_with("DIV"), size) {
                    (false, 8) => vec![value("AL", ax, 8).at(register("AL")), value("Multiplier", by, 8).at(from(0))],
                    (false, _) => vec![value("AX", ax, 16).at(register("AX")), value("Multiplier", by, 16).at(from(0))],
                    (true, 8) => vec![value("Dividend AX", ax, 16).at(register("AX")), value("Divisor", by, 8).at(from(0))],
                    (true, _) => vec![value("Dividend DX:AX", wide, 32).at(register("DX:AX")), value("Divisor", by, 16).at(from(0))],
                }
            }
            "DAA" | "DAS" | "AAA" | "AAS" | "AAM" | "AAD" => vec![value("AX", u32::from(self.r[0]), 16).at(register("AX"))],
            _ => return None,
        };
        Some(self.alu_op(ins, inputs))
    }

    /// Fills in the results once the instruction has run.
    pub(super) fn alu_after(&mut self, ins: &Instruction, mut record: AluOp) {
        let op = ins.op.as_str();
        let input = |index: usize| record.inputs[index].value;
        let outputs = match op {
            // These two only set flags.
            "CMP" => vec![value("Result (discarded)", input(0).wrapping_sub(input(1)), record.inputs[0].bits)],
            "TEST" => vec![value("Result (discarded)", input(0) & input(1), record.inputs[0].bits)],
            "MUL" | "IMUL" => {
                if record.inputs[0].bits == 8 {
                    vec![value("Result AX", u32::from(self.r[0]), 16).at(register("AX"))]
                } else {
                    let product = (u32::from(self.r[2]) << 16) | u32::from(self.r[0]);
                    vec![value("Result DX:AX", product, 32).at(register("DX:AX"))]
                }
            }
            "DIV" | "IDIV" => {
                if record.inputs[1].bits == 8 {
                    vec![
                        value("Quotient AL", u32::from(self.get_reg8(0)), 8).at(register("AL")),
                        value("Remainder AH", u32::from(self.get_reg8(4)), 8).at(register("AH")),
                    ]
                } else {
                    vec![
                        value("Quotient AX", u32::from(self.r[0]), 16).at(register("AX")),
                        value("Remainder DX", u32::from(self.r[2]), 16).at(register("DX")),
                    ]
                }
            }
            "DAA" | "DAS" | "AAA" | "AAS" | "AAM" | "AAD" => vec![value("Result AX", u32::from(self.r[0]), 16).at(register("AX"))],
            _ => {
                let bits = record.inputs[0].bits;
                match self.read_op(&ins.ops[0], bits) {
                    Ok(result) => vec![value("Result", u32::from(result), bits).at(record.inputs[0].place.clone())],
                    Err(_) => return,
                }
            }
        };
        record.outputs = outputs;
        record.flags_after = self.f;
        self.alu = Some(record);
    }

    /// `SCAS` and `CMPS` compare inside their own loop; the last one is kept.
    pub(super) fn alu_compare(&mut self, ins: &Instruction, a: u32, b: u32, bits: u8, flags_before: u16) {
        // Called before SI and DI move on, so they still point at what was compared.
        let destination = if ins.op.starts_with("SCAS") {
            register(if bits == 8 { "AL" } else { "AX" })
        } else {
            Some(self.memory_place(3, self.r[6]))
        };
        let source = Some(self.memory_place(0, self.r[7]));
        let inputs = vec![value("Destination", a, bits).at(destination), value("Source", b, bits).at(source)];
        let mut record = self.alu_op(ins, inputs);
        record.outputs = vec![value("Result (discarded)", a.wrapping_sub(b), bits)];
        record.flags_before = flags_before;
        self.alu = Some(record);
    }
}
