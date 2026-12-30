//! What the arithmetic and logic unit last did, for the ALU view.

use crate::emulator::assembler::{Instruction, Operand};
use crate::emulator::cpu::CPU;
use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
pub struct AluValue {
    pub label: &'static str,
    pub value: u32,
    pub bits: u8,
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
    AluValue { label, value: value & mask, bits }
}

impl CPU {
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
        let carry = || value("Carry in", u32::from(self.flag(0)), 1);

        let inputs = match op {
            "ADD" | "ADC" | "SUB" | "SBB" | "CMP" | "AND" | "OR" | "XOR" | "TEST" => {
                let mut inputs = vec![value("Destination", read(0)?, size), value("Source", read(1)?, size)];
                if op == "ADC" || op == "SBB" {
                    inputs.push(carry());
                }
                inputs
            }
            "INC" | "DEC" => vec![value("Destination", read(0)?, size), value("Source", 1, size)],
            "NEG" | "NOT" => vec![value("Destination", read(0)?, size)],
            "SHL" | "SAL" | "SHR" | "SAR" | "ROL" | "ROR" | "RCL" | "RCR" => {
                let count = match ins.ops.get(1)? {
                    Operand::Reg { .. } => self.get_reg8(1),
                    operand => self.read_op(operand, 8).ok()? as u8,
                } & 0x1f;
                let mut inputs = vec![value("Destination", read(0)?, size), value("Count", u32::from(count), 8)];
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
                    (false, 8) => vec![value("AL", ax, 8), value("Multiplier", by, 8)],
                    (false, _) => vec![value("AX", ax, 16), value("Multiplier", by, 16)],
                    (true, 8) => vec![value("Dividend AX", ax, 16), value("Divisor", by, 8)],
                    (true, _) => vec![value("Dividend DX:AX", wide, 32), value("Divisor", by, 16)],
                }
            }
            "DAA" | "DAS" | "AAA" | "AAS" | "AAM" | "AAD" => vec![value("AX", u32::from(self.r[0]), 16)],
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
                    vec![value("Result AX", u32::from(self.r[0]), 16)]
                } else {
                    vec![value("Result DX:AX", (u32::from(self.r[2]) << 16) | u32::from(self.r[0]), 32)]
                }
            }
            "DIV" | "IDIV" => {
                if record.inputs[1].bits == 8 {
                    vec![
                        value("Quotient AL", u32::from(self.get_reg8(0)), 8),
                        value("Remainder AH", u32::from(self.get_reg8(4)), 8),
                    ]
                } else {
                    vec![value("Quotient AX", u32::from(self.r[0]), 16), value("Remainder DX", u32::from(self.r[2]), 16)]
                }
            }
            "DAA" | "DAS" | "AAA" | "AAS" | "AAM" | "AAD" => vec![value("Result AX", u32::from(self.r[0]), 16)],
            _ => {
                let bits = record.inputs[0].bits;
                match self.read_op(&ins.ops[0], bits) {
                    Ok(result) => vec![value("Result", u32::from(result), bits)],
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
        let mut record = self.alu_op(ins, vec![value("Destination", a, bits), value("Source", b, bits)]);
        record.outputs = vec![value("Result (discarded)", a.wrapping_sub(b), bits)];
        record.flags_before = flags_before;
        self.alu = Some(record);
    }
}
