use crate::emulator::alu::AluOp;
use crate::emulator::assembler::{EMU, Instruction, Operand, Program};
use chrono::{Datelike, Local, Timelike};
use serde::Serialize;
use std::cell::Cell;
use std::fmt;

pub const CF: u8 = 0;
pub const PF: u8 = 2;
pub const AF: u8 = 4;
pub const ZF: u8 = 6;
pub const SF: u8 = 7;
pub const IF: u8 = 9;
pub const DF: u8 = 10;
pub const OF: u8 = 11;
const MEMORY_SIZE: usize = 0x10_0000;
const WRITE_LIMIT: usize = 4096;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct NeedInput {
    pub kind: InputKind,
    pub echo: bool,
    pub seg_addr: usize,
    pub max: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InputKind {
    Char,
    Line,
}

impl NeedInput {
    pub fn character(echo: bool) -> Self {
        Self {
            kind: InputKind::Char,
            echo,
            seg_addr: 0,
            max: 0,
        }
    }

    pub fn line(seg_addr: usize, max: usize) -> Self {
        Self {
            kind: InputKind::Line,
            echo: true,
            seg_addr,
            max,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CpuError {
    Fault(String),
    NeedInput(NeedInput),
}

impl CpuError {
    fn line(line: usize, message: impl fmt::Display) -> Self {
        Self::Fault(format!("line {line}: {message}"))
    }
}

impl fmt::Display for CpuError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Fault(message) => f.write_str(message),
            Self::NeedInput(input) => write!(f, "input required ({:?})", input.kind),
        }
    }
}

impl std::error::Error for CpuError {}

impl From<NeedInput> for CpuError {
    fn from(input: NeedInput) -> Self {
        Self::NeedInput(input)
    }
}

/// Host callbacks used by DOS and BIOS services.
pub trait IoBridge {
    fn write_char(&mut self, c: u8);
    fn write_string(&mut self, s: &str);
    fn input_available(&self) -> bool;
    fn read_char(&mut self) -> u8;
    /// Return -1 when the input queue is empty.
    fn peek_char(&self) -> i16;
    fn clear_input(&mut self);
    fn set_cursor(&mut self, row: usize, col: usize);
    fn get_cursor(&self) -> (usize, usize);
    fn clear_screen(&mut self);
    fn system_message(&mut self, msg: &str);
}

/// One transfer between the processor and memory.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct BusAccess {
    pub address: u32,
    pub data: u16,
    pub bits: u8,
    pub write: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct CPU {
    /// AX, CX, DX, BX, SP, BP, SI, DI.
    pub r: [u16; 8],
    /// ES, CS, SS, DS.
    pub s: [u16; 4],
    pub f: u16,
    /// Instruction index in `Program::instructions`.
    pub ip: usize,
    pub mem: Vec<u8>,
    pub halted: bool,
    pub cycles: u64,
    pub writes: Vec<usize>,
    /// Address of the newest write since reset, however long ago it was.
    pub last_write: Option<usize>,
    pub line_ready: bool,
    pub recording: bool,
    /// Flattened address/value pairs, matching the interpreter's undo journal.
    pub undo_log: Vec<usize>,
    /// The latest arithmetic or logic operation since reset.
    pub alu: Option<AluOp>,
    /// The last data transfer of the latest instruction, if it touched memory.
    /// A `Cell` because reads only borrow the CPU.
    pub bus: Cell<Option<BusAccess>>,
    pub program: Option<Program>,
    next_ip: usize,
    branched: bool,
}

impl Default for CPU {
    fn default() -> Self {
        Self::new()
    }
}

impl CPU {
    pub fn new() -> Self {
        Self {
            r: [0; 8],
            s: [0; 4],
            f: 0x0002,
            ip: 0,
            mem: vec![0; MEMORY_SIZE],
            halted: false,
            cycles: 0,
            writes: Vec::new(),
            last_write: None,
            line_ready: false,
            recording: false,
            undo_log: Vec::new(),
            alu: None,
            bus: Cell::new(None),
            program: None,
            next_ip: 0,
            branched: false,
        }
    }

    pub fn reset(&mut self, program: &Program) {
        self.program = Some(program.clone());
        self.r = [0; 8];
        self.s = [EMU.es_init, EMU.cs_init, EMU.ss_init, EMU.ds_init];
        self.r[4] = program.stack_size as u16;
        self.f = 0x0002;
        self.ip = program.entry_index as usize;
        self.halted = false;
        self.cycles = 0;
        self.mem.resize(MEMORY_SIZE, 0);
        for (i, byte) in self.mem.iter_mut().enumerate() {
            *byte = ((i * 73 + 41) & 0xff) as u8;
        }
        self.writes.clear();
        self.last_write = None;
        self.line_ready = false;
        self.undo_log.clear();
        self.alu = None;
        self.bus.set(None);
        if program.flat {
            // As in a .com file: one segment, and a `RET` from the top level exits.
            self.s = [EMU.cs_init; 4];
            self.r[4] = 0xfffe;
            let top = self.phys(EMU.cs_init, 0xfffe);
            self.mem[top] = 0xff;
            self.mem[top + 1] = 0xff;
        }
        let base = program.data_segment() as usize * 16;
        for (i, byte) in program.data.iter().enumerate() {
            if base + i >= self.mem.len() {
                break;
            }
            *self.mem.get_mut(base + i).unwrap() = *byte as u8;
        }
    }

    pub fn flag(&self, bit: u8) -> u16 {
        (self.f >> bit) & 1
    }

    pub fn set_flag(&mut self, bit: u8, value: bool) {
        if value {
            self.f |= 1u16 << bit;
        } else {
            self.f &= !(1u16 << bit);
        }
    }

    pub fn get_reg16(&self, index: usize) -> u16 {
        self.r[index & 7]
    }

    pub fn get_reg8(&self, index: usize) -> u8 {
        let word = self.r[index & 3];
        if index < 4 {
            word as u8
        } else {
            (word >> 8) as u8
        }
    }

    pub fn set_reg16(&mut self, index: usize, value: u16) {
        self.r[index & 7] = value;
    }

    pub fn set_reg8(&mut self, index: usize, value: u8) {
        let reg = index & 3;
        if index < 4 {
            self.r[reg] = (self.r[reg] & 0xff00) | value as u16;
        } else {
            self.r[reg] = (self.r[reg] & 0x00ff) | ((value as u16) << 8);
        }
    }

    pub fn phys(&self, segment: u16, offset: u16) -> usize {
        (((segment as usize) << 4).wrapping_add(offset as usize)) & 0x000f_ffff
    }

    fn on_bus(&self, address: usize, data: u16, bits: u8, write: bool) {
        let address = (address & 0x000f_ffff) as u32;
        self.bus.set(Some(BusAccess { address, data, bits, write }));
    }

    pub fn rd8(&self, address: usize) -> u8 {
        let value = self.mem[address & 0x000f_ffff];
        self.on_bus(address, value.into(), 8, false);
        value
    }

    pub fn rd16(&self, address: usize) -> u16 {
        let value = self.rd8(address) as u16 | ((self.rd8(address + 1) as u16) << 8);
        self.on_bus(address, value, 16, false);
        value
    }

    pub fn wr8(&mut self, address: usize, value: u8) {
        let address = address & 0x000f_ffff;
        if self.recording {
            self.undo_log.push(address);
            self.undo_log.push(self.mem[address] as usize);
        }
        self.mem[address] = value;
        self.on_bus(address, value.into(), 8, true);
        self.last_write = Some(address);
        if self.writes.len() < WRITE_LIMIT {
            self.writes.push(address);
        }
    }

    pub fn wr16(&mut self, address: usize, value: u16) {
        self.wr8(address, value as u8);
        self.wr8(address + 1, (value >> 8) as u8);
        self.on_bus(address, value, 16, true);
    }

    pub fn mem_offset(&self, operand: &Operand) -> Option<u16> {
        if let Operand::Mem {
            base, index, disp, ..
        } = operand
        {
            let base_value = base.map(|r| self.r[r as usize & 7] as i64).unwrap_or(0);
            let index_value = index.map(|r| self.r[r as usize & 7] as i64).unwrap_or(0);
            Some(((*disp as i64 + base_value + index_value) & 0xffff) as u16)
        } else {
            None
        }
    }

    pub fn mem_addr(&self, operand: &Operand) -> Option<usize> {
        if let Operand::Mem { base, seg, .. } = operand {
            let offset = self.mem_offset(operand)?;
            let segment = seg.map(|s| self.s[s as usize & 3]).unwrap_or_else(|| {
                if base == &Some(5) {
                    self.s[2]
                } else {
                    self.s[3]
                }
            });
            Some(self.phys(segment, offset))
        } else {
            None
        }
    }

    pub fn step(&mut self, io: &mut dyn IoBridge) -> Result<(), CpuError> {
        let program = self
            .program
            .as_ref()
            .ok_or_else(|| CpuError::Fault("no program loaded".into()))?;
        if self.halted {
            return Ok(());
        }
        if self.ip >= program.instructions.len() {
            self.halted = true;
            io.system_message("[asm8086] instruction pointer left the program — halted");
            return Ok(());
        }
        let ins = program.instructions[self.ip].clone();
        self.next_ip = self.ip + 1;
        self.branched = false;
        self.cycles += 1;
        let alu = self.alu_before(&ins);
        // Reading the operands for the ALU view is not a transfer of the program's.
        self.bus.set(None);
        self.exec(&ins, io)?;
        if let Some(record) = alu {
            // Nor is reading the result back.
            let bus = self.bus.get();
            self.alu_after(&ins, record);
            self.bus.set(bus);
        }
        self.ip = if self.branched {
            self.next_ip
        } else {
            self.ip + 1
        };
        Ok(())
    }

    fn szp(&mut self, value: u32, size: u8) {
        let mask = if size == 8 { 0xff } else { 0xffff };
        let value = value & mask;
        self.set_flag(ZF, value == 0);
        self.set_flag(SF, value & (if size == 8 { 0x80 } else { 0x8000 }) != 0);
        self.set_flag(PF, (value as u8).count_ones() % 2 == 0);
    }

    fn add_flags(&mut self, a: u32, b: u32, carry: u32, size: u8) -> u32 {
        let mask = if size == 8 { 0xff } else { 0xffff };
        let sign = if size == 8 { 0x80 } else { 0x8000 };
        let full = a + b + carry;
        let result = full & mask;
        self.set_flag(CF, full > mask);
        self.set_flag(AF, ((a ^ (b + carry) ^ result) & 0x10) != 0);
        let adjusted_b = (b + carry) & mask;
        self.set_flag(OF, (!(a ^ adjusted_b) & (a ^ result) & sign) != 0);
        self.szp(result, size);
        result
    }

    fn sub_flags(&mut self, a: u32, b: u32, borrow: u32, size: u8) -> u32 {
        let mask = if size == 8 { 0xff } else { 0xffff };
        let sign = if size == 8 { 0x80 } else { 0x8000 };
        let result = a.wrapping_sub(b).wrapping_sub(borrow) & mask;
        self.set_flag(CF, a < b + borrow);
        self.set_flag(AF, (a & 0x0f) < ((b & 0x0f) + borrow));
        self.set_flag(OF, ((a ^ b) & (a ^ result) & sign) != 0);
        self.szp(result, size);
        result
    }

    fn logic_flags(&mut self, value: u32, size: u8) -> u32 {
        self.set_flag(CF, false);
        self.set_flag(OF, false);
        self.set_flag(AF, false);
        let result = value & if size == 8 { 0xff } else { 0xffff };
        self.szp(result, size);
        result
    }

    pub(super) fn operand_size(&self, ins: &Instruction) -> Result<u8, CpuError> {
        let first = ins.ops.first();
        let second = ins.ops.get(1);
        if let Some(Operand::Reg { size, .. }) = first {
            return Ok(*size);
        }
        if let Some(Operand::Reg { size, .. }) = second {
            return Ok(*size);
        }
        if matches!(first, Some(Operand::Sreg { .. }))
            || matches!(second, Some(Operand::Sreg { .. }))
        {
            return Ok(16);
        }
        if let Some(Operand::Mem {
            size: Some(size), ..
        }) = first
        {
            return Ok(*size);
        }
        if let Some(Operand::Mem {
            size: Some(size), ..
        }) = second
        {
            return Ok(*size);
        }
        Err(CpuError::line(
            ins.line as usize,
            "operand size is ambiguous — use BYTE PTR or WORD PTR",
        ))
    }

    pub(super) fn read_op(&self, operand: &Operand, size: u8) -> Result<u16, CpuError> {
        match operand {
            Operand::Reg { idx, size } => Ok(if *size as u8 == 8 {
                self.get_reg8(*idx as usize) as u16
            } else {
                self.get_reg16(*idx as usize)
            }),
            Operand::Sreg { idx } => Ok(self.s[*idx as usize & 3]),
            Operand::Imm { value } => Ok(*value as u16),
            Operand::Label { target, .. } => Ok(*target as u16),
            Operand::Mem { .. } => {
                let address = self
                    .mem_addr(operand)
                    .ok_or_else(|| CpuError::Fault("invalid memory operand".into()))?;
                Ok(if size == 8 {
                    self.rd8(address) as u16
                } else {
                    self.rd16(address)
                })
            }
        }
    }

    fn write_op(&mut self, operand: &Operand, value: u16, size: u8) -> Result<(), CpuError> {
        match operand {
            Operand::Reg {
                idx,
                size: reg_size,
            } => {
                if *reg_size as u8 == 8 {
                    self.set_reg8(*idx as usize, value as u8);
                } else {
                    self.set_reg16(*idx as usize, value);
                }
            }
            Operand::Sreg { idx } => self.s[*idx as usize & 3] = value,
            Operand::Mem { .. } => {
                let address = self
                    .mem_addr(operand)
                    .ok_or_else(|| CpuError::Fault("invalid memory operand".into()))?;
                if size == 8 {
                    self.wr8(address, value as u8);
                } else {
                    self.wr16(address, value);
                }
            }
            _ => {
                return Err(CpuError::Fault("cannot write to an immediate value".into()));
            }
        }
        Ok(())
    }

    fn push16(&mut self, value: u16) {
        self.r[4] = self.r[4].wrapping_sub(2);
        let address = self.phys(self.s[2], self.r[4]);
        self.wr16(address, value);
    }

    fn pop16(&mut self) -> u16 {
        let value = self.rd16(self.phys(self.s[2], self.r[4]));
        self.r[4] = self.r[4].wrapping_add(2);
        value
    }

    fn branch(&mut self, target: usize) {
        self.next_ip = target;
        self.branched = true;
    }

    fn require_ops(&self, ins: &Instruction, count: usize) -> Result<(), CpuError> {
        if ins.ops.len() != count {
            return Err(CpuError::line(
                ins.line as usize,
                format!(
                    "{} expects {count} operand(s), got {}",
                    ins.op,
                    ins.ops.len()
                ),
            ));
        }
        Ok(())
    }

    fn exec(&mut self, ins: &Instruction, io: &mut dyn IoBridge) -> Result<(), CpuError> {
        let op = ins.op.as_str();
        let size = self.operand_size(ins);
        if op.starts_with('J') || op == "CALL" || op.starts_with("LOOP") {
            return self.do_branch(ins);
        }
        match op {
            "MOV" => {
                self.require_ops(ins, 2)?;
                let size = size?;
                if matches!(&ins.ops[0], Operand::Imm { .. } | Operand::Label { .. }) {
                    return Err(CpuError::line(
                        ins.line as usize,
                        "destination cannot be immediate",
                    ));
                }
                if matches!(&ins.ops[0], Operand::Sreg { idx } if *idx as usize == 1) {
                    return Err(CpuError::line(
                        ins.line as usize,
                        "CS cannot be loaded directly",
                    ));
                }
                let value = self.read_op(&ins.ops[1], size)?;
                self.write_op(&ins.ops[0], value, size)?;
            }
            "XCHG" => {
                self.require_ops(ins, 2)?;
                let size = size?;
                let a = self.read_op(&ins.ops[0], size)?;
                let b = self.read_op(&ins.ops[1], size)?;
                self.write_op(&ins.ops[0], b, size)?;
                self.write_op(&ins.ops[1], a, size)?;
            }
            "LEA" => {
                self.require_ops(ins, 2)?;
                let value = match &ins.ops[1] {
                    Operand::Mem { .. } => self.mem_offset(&ins.ops[1]).unwrap() as u16,
                    Operand::Imm { value } => *value as u16,
                    _ => {
                        return Err(CpuError::line(
                            ins.line as usize,
                            "LEA needs a memory operand",
                        ));
                    }
                };
                self.write_op(&ins.ops[0], value, 16)?;
            }
            "LDS" | "LES" => {
                self.require_ops(ins, 2)?;
                if !matches!(&ins.ops[1], Operand::Mem { .. }) {
                    return Err(CpuError::line(
                        ins.line as usize,
                        format!("{op} needs a memory operand"),
                    ));
                }
                let addr = self.mem_addr(&ins.ops[1]).unwrap();
                let offset = self.rd16(addr);
                let segment = self.rd16(addr + 2);
                self.write_op(&ins.ops[0], offset, 16)?;
                self.s[if op == "LES" { 0 } else { 3 }] = segment;
            }
            "XLAT" => {
                let offset = self.r[3].wrapping_add(self.get_reg8(0) as u16);
                let value = self.rd8(self.phys(self.s[3], offset));
                self.set_reg8(0, value);
            }
            "PUSH" => {
                self.require_ops(ins, 1)?;
                self.push16(self.read_op(&ins.ops[0], 16)?);
            }
            "POP" => {
                self.require_ops(ins, 1)?;
                let value = self.pop16();
                self.write_op(&ins.ops[0], value, 16)?;
            }
            "PUSHF" => self.push16(self.f | 0xf002),
            "POPF" => self.f = (self.pop16() & 0x0fd5) | 2,
            "LAHF" => self.set_reg8(4, self.f as u8),
            "SAHF" => self.f = (self.f & 0xff00) | ((self.get_reg8(4) as u16) & 0xd5) | 2,
            "ADD" | "ADC" | "SUB" | "SBB" | "CMP" => {
                self.require_ops(ins, 2)?;
                let size = size?;
                let a = self.read_op(&ins.ops[0], size)? as u32;
                let b = self.read_op(&ins.ops[1], size)? as u32;
                let carry = if (op == "ADC" || op == "SBB") && self.flag(CF) != 0 {
                    1
                } else {
                    0
                };
                let result = if op == "ADD" || op == "ADC" {
                    self.add_flags(a, b, carry, size)
                } else {
                    self.sub_flags(a, b, carry, size)
                };
                if op != "CMP" {
                    self.write_op(&ins.ops[0], result as u16, size)?;
                }
            }
            "INC" | "DEC" | "NEG" | "NOT" => {
                self.require_ops(ins, 1)?;
                let size = size?;
                let value = self.read_op(&ins.ops[0], size)? as u32;
                if op == "NOT" {
                    self.write_op(&ins.ops[0], !(value as u16), size)?;
                } else {
                    let cf = self.flag(CF);
                    let result = if op == "INC" {
                        self.add_flags(value, 1, 0, size)
                    } else if op == "DEC" {
                        self.sub_flags(value, 1, 0, size)
                    } else {
                        self.sub_flags(0, value, 0, size)
                    };
                    if op == "INC" || op == "DEC" {
                        self.set_flag(CF, cf != 0);
                    } else {
                        self.set_flag(CF, value != 0);
                    }
                    self.write_op(&ins.ops[0], result as u16, size)?;
                }
            }
            "AND" | "OR" | "XOR" | "TEST" => {
                self.require_ops(ins, 2)?;
                let size = size?;
                let a = self.read_op(&ins.ops[0], size)? as u32;
                let b = self.read_op(&ins.ops[1], size)? as u32;
                let value = match op {
                    "AND" | "TEST" => a & b,
                    "OR" => a | b,
                    _ => a ^ b,
                };
                let result = self.logic_flags(value, size);
                if op != "TEST" {
                    self.write_op(&ins.ops[0], result as u16, size)?;
                }
            }
            "MUL" | "IMUL" | "DIV" | "IDIV" => {
                self.require_ops(ins, 1)?;
                let size = match &ins.ops[0] {
                    Operand::Reg { size, .. } => *size as u8,
                    Operand::Mem {
                        size: Some(size), ..
                    } => *size as u8,
                    _ => 16,
                };
                self.mul_div(op, &ins.ops[0], size, ins.line as usize)?;
            }
            "CBW" => self.set_reg8(
                4,
                if self.get_reg8(0) & 0x80 != 0 {
                    0xff
                } else {
                    0
                },
            ),
            "CWD" => self.r[2] = if self.r[0] & 0x8000 != 0 { 0xffff } else { 0 },
            "SHL" | "SAL" | "SHR" | "SAR" | "ROL" | "ROR" | "RCL" | "RCR" => {
                self.require_ops(ins, 2)?;
                let size = size?;
                let count = match &ins.ops[1] {
                    Operand::Reg { .. } => self.get_reg8(1),
                    _ => self.read_op(&ins.ops[1], 8)? as u8,
                } & 0x1f;
                self.shift(op, &ins.ops[0], count, size, ins.line as usize)?;
            }
            "NOP" => {}
            "HLT" => {
                self.halted = true;
                io.system_message("[asm8086] HLT — processor halted");
            }
            "CLC" => self.set_flag(CF, false),
            "STC" => self.set_flag(CF, true),
            "CMC" => self.set_flag(CF, self.flag(CF) == 0),
            "CLD" => self.set_flag(DF, false),
            "STD" => self.set_flag(DF, true),
            "CLI" => self.set_flag(IF, false),
            "STI" => self.set_flag(IF, true),
            "RET" => {
                let target = self.pop16() as usize;
                if target == 0xffff {
                    self.halted = true;
                }
                if !ins.ops.is_empty() {
                    self.r[4] = self.r[4].wrapping_add(self.read_op(&ins.ops[0], 16)?);
                }
                self.branch(target);
            }
            "RETF" => {
                let target = self.pop16() as usize;
                // `PUSH DS`, `PUSH 0` at the start of a DOS program leads back to DOS.
                if self.pop16() == EMU.ds_init && target == 0 {
                    self.halted = true;
                }
                self.branch(target);
            }
            "IRET" => {
                let target = self.pop16() as usize;
                self.pop16();
                self.f = (self.pop16() & 0x0fd5) | 2;
                self.branch(target);
            }
            "INT" => {
                self.require_ops(ins, 1)?;
                self.interrupt(self.read_op(&ins.ops[0], 8)? as u8, io)?;
            }
            "MOVSB" | "MOVSW" | "LODSB" | "LODSW" | "STOSB" | "STOSW" | "SCASB" | "SCASW"
            | "CMPSB" | "CMPSW" => {
                self.string_op(ins)?;
            }
            "AAA" | "AAS" => self.aaa_aas(op),
            "AAM" | "AAD" => {
                let base = if ins.ops.is_empty() {
                    10
                } else {
                    self.read_op(&ins.ops[0], 8)? as u8
                };
                if op == "AAM" {
                    if base == 0 {
                        return Err(CpuError::line(ins.line as usize, "AAM with base 0"));
                    }
                    let al = self.get_reg8(0);
                    self.set_reg8(4, al / base);
                    self.set_reg8(0, al % base);
                    self.szp(self.get_reg8(0) as u32, 8);
                } else {
                    let al = self
                        .get_reg8(0)
                        .wrapping_add(self.get_reg8(4).wrapping_mul(base));
                    self.set_reg8(0, al);
                    self.set_reg8(4, 0);
                    self.szp(al as u32, 8);
                }
            }
            "DAA" | "DAS" => self.daa_das(op),
            "IN" => {
                self.require_ops(ins, 2)?;
                io.system_message(&format!(
                    "[asm8086] IN from port {} is not supported by the emulator",
                    self.read_op(&ins.ops[1], 16)?
                ));
                self.write_op(&ins.ops[0], 0xff, size?)?;
            }
            "OUT" => {
                self.require_ops(ins, 2)?;
                io.system_message(&format!(
                    "[asm8086] OUT to port {} — ignored is not supported by the emulator",
                    self.read_op(&ins.ops[0], 16)?
                ));
            }
            _ => {
                return Err(CpuError::line(
                    ins.line as usize,
                    format!("'{op}' is not implemented by this emulator"),
                ));
            }
        }
        Ok(())
    }

    fn do_branch(&mut self, ins: &Instruction) -> Result<(), CpuError> {
        let op = ins.op.as_str();
        let target = ins
            .ops
            .first()
            .ok_or_else(|| CpuError::line(ins.line as usize, "missing branch target"))?;
        let target_index = match target {
            Operand::Label { target, .. } if *target >= 0 => *target as usize,
            _ => {
                return Err(CpuError::line(
                    ins.line as usize,
                    format!("{op} target must be a label"),
                ));
            }
        };
        if op == "CALL" {
            self.push16((self.ip + 1) as u16);
            self.branch(target_index);
            return Ok(());
        }
        if matches!(op, "LOOP" | "LOOPE" | "LOOPZ" | "LOOPNE" | "LOOPNZ") {
            self.r[1] = self.r[1].wrapping_sub(1);
            let take = self.r[1] != 0
                && (!matches!(op, "LOOPE" | "LOOPZ") || self.flag(ZF) != 0)
                && (!matches!(op, "LOOPNE" | "LOOPNZ") || self.flag(ZF) == 0);
            if take {
                self.branch(target_index);
            }
            return Ok(());
        }
        if op == "JCXZ" {
            if self.r[1] == 0 {
                self.branch(target_index);
            }
            return Ok(());
        }
        let cf = self.flag(CF) != 0;
        let zf = self.flag(ZF) != 0;
        let sf = self.flag(SF) != 0;
        let of = self.flag(OF) != 0;
        let pf = self.flag(PF) != 0;
        let take = match op {
            "JMP" => true,
            "JA" | "JNBE" => !cf && !zf,
            "JAE" | "JNB" | "JNC" => !cf,
            "JB" | "JNAE" | "JC" => cf,
            "JBE" | "JNA" => cf || zf,
            "JE" | "JZ" => zf,
            "JNE" | "JNZ" => !zf,
            "JG" | "JNLE" => !zf && sf == of,
            "JGE" | "JNL" => sf == of,
            "JL" | "JNGE" => sf != of,
            "JLE" | "JNG" => zf || sf != of,
            "JO" => of,
            "JNO" => !of,
            "JS" => sf,
            "JNS" => !sf,
            "JP" | "JPE" => pf,
            "JNP" | "JPO" => !pf,
            _ => false,
        };
        if take {
            self.branch(target_index);
        }
        Ok(())
    }

    fn signed8(value: u8) -> i32 {
        value as i8 as i32
    }

    fn signed16(value: u16) -> i32 {
        value as i16 as i32
    }

    fn mul_div(
        &mut self,
        op: &str,
        operand: &Operand,
        size: u8,
        line: usize,
    ) -> Result<(), CpuError> {
        let value = self.read_op(operand, size)? as u32;
        if op == "MUL" {
            if size == 8 {
                let result = self.get_reg8(0) as u16 * value as u16;
                self.r[0] = result;
                self.set_flag(CF, result >> 8 != 0);
                self.set_flag(OF, result >> 8 != 0);
            } else {
                let result = self.r[0] as u32 * value;
                self.r[0] = result as u16;
                self.r[2] = (result >> 16) as u16;
                self.set_flag(CF, self.r[2] != 0);
                self.set_flag(OF, self.r[2] != 0);
            }
            return Ok(());
        }
        if op == "IMUL" {
            if size == 8 {
                let result = Self::signed8(self.get_reg8(0)) * Self::signed8(value as u8);
                self.r[0] = result as u16;
                self.set_flag(CF, !(-128..=127).contains(&result));
                self.set_flag(OF, !(-128..=127).contains(&result));
            } else {
                let result = Self::signed16(self.r[0]) * Self::signed16(value as u16);
                self.r[0] = result as u16;
                self.r[2] = ((result as i64 >> 16) & 0xffff) as u16;
                self.set_flag(CF, !(-32768..=32767).contains(&result));
                self.set_flag(OF, !(-32768..=32767).contains(&result));
            }
            return Ok(());
        }
        if value == 0 {
            return Err(CpuError::line(line, "divide error — division by zero"));
        }
        if op == "DIV" {
            if size == 8 {
                let divisor = value as u8 as u32;
                let dividend = self.r[0] as u32;
                let quotient = dividend / divisor;
                if quotient > 0xff {
                    return Err(CpuError::line(line, "divide overflow (quotient too large)"));
                }
                self.set_reg8(0, quotient as u8);
                self.set_reg8(4, (dividend % divisor) as u8);
            } else {
                let dividend = ((self.r[2] as u32) << 16) | self.r[0] as u32;
                let quotient = dividend / value;
                if quotient > 0xffff {
                    return Err(CpuError::line(line, "divide overflow (quotient too large)"));
                }
                self.r[0] = quotient as u16;
                self.r[2] = (dividend % value) as u16;
            }
            return Ok(());
        }
        if size == 8 {
            let divisor = Self::signed8(value as u8);
            let dividend = Self::signed16(self.r[0]);
            let quotient = dividend / divisor;
            if !(-128..=127).contains(&quotient) {
                return Err(CpuError::line(line, "divide overflow (quotient too large)"));
            }
            self.set_reg8(0, quotient as i8 as u8);
            self.set_reg8(4, (dividend % divisor) as i8 as u8);
        } else {
            let dividend = ((self.r[2] as i32) << 16) | self.r[0] as i32;
            let divisor = Self::signed16(value as u16);
            let Some(quotient) = dividend.checked_div(divisor) else {
                return Err(CpuError::line(line, "divide overflow (quotient too large)"));
            };
            if !(-32768..=32767).contains(&quotient) {
                return Err(CpuError::line(line, "divide overflow (quotient too large)"));
            }
            self.r[0] = quotient as u16;
            self.r[2] = dividend.checked_rem(divisor).unwrap_or(0) as u16;
        }
        Ok(())
    }

    fn shift(
        &mut self,
        op: &str,
        operand: &Operand,
        count: u8,
        size: u8,
        line: usize,
    ) -> Result<(), CpuError> {
        if count == 0 {
            return Ok(());
        }
        let mask = if size == 8 { 0xffu32 } else { 0xffff };
        let msb = if size == 8 { 0x80u32 } else { 0x8000 };
        let mut value = self.read_op(operand, size)? as u32 & mask;
        let sign_before_shift = value & msb != 0;
        let mut carry = self.flag(CF) as u32;
        for _ in 0..count {
            match op {
                "SHL" | "SAL" => {
                    carry = u32::from(value & msb != 0);
                    value = (value << 1) & mask;
                }
                "SHR" => {
                    carry = value & 1;
                    value >>= 1;
                }
                "SAR" => {
                    carry = value & 1;
                    value = (value >> 1) | (value & msb);
                }
                "ROL" => {
                    carry = u32::from(value & msb != 0);
                    value = ((value << 1) | carry) & mask;
                }
                "ROR" => {
                    carry = value & 1;
                    value = (value >> 1) | if carry != 0 { msb } else { 0 };
                }
                "RCL" => {
                    let next = u32::from(value & msb != 0);
                    value = ((value << 1) | carry) & mask;
                    carry = next;
                }
                "RCR" => {
                    let next = value & 1;
                    value = (value >> 1) | if carry != 0 { msb } else { 0 };
                    carry = next;
                }
                _ => return Err(CpuError::line(line, "invalid shift operation")),
            }
        }
        self.set_flag(CF, carry != 0);
        if count == 1 {
            match op {
                "SHL" | "SAL" | "ROL" | "RCL" => {
                    self.set_flag(OF, ((value & msb != 0) as u32 ^ carry) != 0)
                }
                "SHR" => self.set_flag(OF, sign_before_shift),
                "SAR" => self.set_flag(OF, false),
                "ROR" | "RCR" => self.set_flag(OF, (value & msb != 0) ^ (value & (msb >> 1) != 0)),
                _ => {}
            }
        }
        if matches!(op, "SHL" | "SAL" | "SHR" | "SAR") {
            self.szp(value, size);
        }
        self.write_op(operand, value as u16, size)
    }

    fn aaa_aas(&mut self, op: &str) {
        let al = self.get_reg8(0);
        if al & 0x0f > 9 || self.flag(AF) != 0 {
            self.set_reg8(
                0,
                if op == "AAA" {
                    al.wrapping_add(6)
                } else {
                    al.wrapping_sub(6)
                },
            );
            self.set_reg8(
                4,
                if op == "AAA" {
                    self.get_reg8(4).wrapping_add(1)
                } else {
                    self.get_reg8(4).wrapping_sub(1)
                },
            );
            self.set_flag(AF, true);
            self.set_flag(CF, true);
        } else {
            self.set_flag(AF, false);
            self.set_flag(CF, false);
        }
        self.set_reg8(0, self.get_reg8(0) & 0x0f);
    }

    fn daa_das(&mut self, op: &str) {
        let old_al = self.get_reg8(0);
        let old_cf = self.flag(CF) != 0;
        let mut al = old_al;
        self.set_flag(CF, false);
        if old_al & 0x0f > 9 || self.flag(AF) != 0 {
            al = if op == "DAA" {
                al.wrapping_add(6)
            } else {
                al.wrapping_sub(6)
            };
            self.set_flag(AF, true);
            self.set_flag(
                CF,
                old_cf
                    || if op == "DAA" {
                        old_al as u16 + 6 > 0xff
                    } else {
                        old_al < 6
                    },
            );
        } else {
            self.set_flag(AF, false);
        }
        if old_al > 0x99 || old_cf {
            al = if op == "DAA" {
                al.wrapping_add(0x60)
            } else {
                al.wrapping_sub(0x60)
            };
            self.set_flag(CF, true);
        }
        self.set_reg8(0, al);
        self.szp(al as u32, 8);
    }

    fn string_op(&mut self, ins: &Instruction) -> Result<(), CpuError> {
        let op = ins.op.as_str();
        let size = if op.ends_with('B') { 8 } else { 16 };
        let delta: i32 = (if self.flag(DF) != 0 { -1 } else { 1 }) * if size == 8 { 1 } else { 2 };
        let is_compare = op.starts_with("SCAS") || op.starts_with("CMPS");
        let repeat = ins.rep.as_deref();
        let mut remaining = if repeat.is_some() {
            self.r[1] as usize
        } else {
            1
        };
        while remaining > 0 {
            let src = self.phys(self.s[3], self.r[6]);
            let dst = self.phys(self.s[0], self.r[7]);
            if op.starts_with("MOVS") {
                let value = if size == 8 {
                    self.rd8(src) as u16
                } else {
                    self.rd16(src)
                };
                self.write_memory_width(dst, value, size);
                self.r[6] = self.r[6].wrapping_add(delta as u16);
                self.r[7] = self.r[7].wrapping_add(delta as u16);
            } else if op.starts_with("LODS") {
                let value = if size == 8 {
                    self.rd8(src) as u16
                } else {
                    self.rd16(src)
                };
                if size == 8 {
                    self.set_reg8(0, value as u8)
                } else {
                    self.r[0] = value;
                }
                self.r[6] = self.r[6].wrapping_add(delta as u16);
            } else if op.starts_with("STOS") {
                let value = if size == 8 {
                    self.get_reg8(0) as u16
                } else {
                    self.r[0]
                };
                self.write_memory_width(dst, value, size);
                self.r[7] = self.r[7].wrapping_add(delta as u16);
            } else if op.starts_with("SCAS") {
                let a = if size == 8 {
                    self.get_reg8(0) as u32
                } else {
                    self.r[0] as u32
                };
                let b = if size == 8 {
                    self.rd8(dst) as u32
                } else {
                    self.rd16(dst) as u32
                };
                let before = self.f;
                self.sub_flags(a, b, 0, size);
                self.alu_compare(ins, a, b, size, before);
                self.r[7] = self.r[7].wrapping_add(delta as u16);
            } else if op.starts_with("CMPS") {
                let a = if size == 8 {
                    self.rd8(src) as u32
                } else {
                    self.rd16(src) as u32
                };
                let b = if size == 8 {
                    self.rd8(dst) as u32
                } else {
                    self.rd16(dst) as u32
                };
                let before = self.f;
                self.sub_flags(a, b, 0, size);
                self.alu_compare(ins, a, b, size, before);
                self.r[6] = self.r[6].wrapping_add(delta as u16);
                self.r[7] = self.r[7].wrapping_add(delta as u16);
            }
            if repeat.is_some() {
                self.r[1] = self.r[1].wrapping_sub(1);
                remaining -= 1;
                if is_compare && repeat == Some("REPE") && self.flag(ZF) == 0 {
                    break;
                }
                if is_compare && repeat == Some("REPNE") && self.flag(ZF) != 0 {
                    break;
                }
                if remaining > 0x2_0000 {
                    return Err(CpuError::line(
                        ins.line as usize,
                        "REP iteration limit exceeded",
                    ));
                }
            } else {
                break;
            }
        }
        Ok(())
    }

    fn write_memory_width(&mut self, address: usize, value: u16, size: u8) {
        if size == 8 {
            self.wr8(address, value as u8);
        } else {
            self.wr16(address, value);
        }
    }

    fn interrupt(&mut self, number: u8, io: &mut dyn IoBridge) -> Result<(), CpuError> {
        match number {
            0x21 => return self.dos(io),
            0x20 => {
                self.halted = true;
                io.system_message("[asm8086] INT 20h — program terminated");
            }
            0x10 => self.video(io),
            0x16 => self.keyboard(io)?,
            0x03 => io.system_message(&format!(
                "[asm8086] breakpoint (INT 3) at CS:{:X}",
                self.ip + EMU.code_base as usize
            )),
            n => io.system_message(&format!("[asm8086] INT {n:02X}h is not emulated — ignored")),
        }
        Ok(())
    }

    fn dos(&mut self, io: &mut dyn IoBridge) -> Result<(), CpuError> {
        let ah = self.get_reg8(4);
        match ah {
            0x01 => {
                if io.input_available() {
                    let c = io.read_char();
                    self.set_reg8(0, c);
                    io.write_char(c);
                } else {
                    return Err(NeedInput::character(true).into());
                }
            }
            0x02 => io.write_char(self.get_reg8(2)),
            0x06 => {
                let dl = self.get_reg8(2);
                if dl == 0xff {
                    if io.input_available() {
                        self.set_reg8(0, io.read_char());
                        self.set_flag(ZF, false);
                    } else {
                        self.set_reg8(0, 0);
                        self.set_flag(ZF, true);
                    }
                } else {
                    io.write_char(dl);
                }
            }
            0x08 => {
                if io.input_available() {
                    self.set_reg8(0, io.read_char());
                } else {
                    return Err(NeedInput::character(false).into());
                }
            }
            0x09 => {
                let mut address = self.phys(self.s[3], self.r[2]);
                let mut output = String::new();
                let mut terminated = false;
                for _ in 0..=0x8000 {
                    let byte = self.rd8(address);
                    if byte == b'$' {
                        terminated = true;
                        break;
                    }
                    output.push(char::from(byte));
                    address = (address + 1) & 0x000f_ffff;
                }
                if !terminated {
                    io.system_message(
                        "[asm8086] AH=09h: string not terminated with '$' — stopped early",
                    );
                }
                io.write_string(&output);
            }
            0x0a => {
                if self.line_ready {
                    self.line_ready = false;
                } else {
                    let address = self.phys(self.s[3], self.r[2]);
                    return Err(NeedInput::line(address, self.rd8(address) as usize).into());
                }
            }
            0x0b => self.set_reg8(0, if io.input_available() { 0xff } else { 0 }),
            0x0c => {
                io.clear_input();
                let sub = self.get_reg8(0);
                if sub == 0x01 || sub == 0x08 {
                    if io.input_available() {
                        let c = io.read_char();
                        self.set_reg8(0, c);
                        if sub == 0x01 {
                            io.write_char(c);
                        }
                    } else {
                        return Err(NeedInput::character(sub == 0x01).into());
                    }
                }
            }
            0x25 => {
                let addr = self.get_reg8(0) as usize * 4;
                self.wr16(addr, self.r[2]);
                self.wr16(addr + 2, self.s[3]);
            }
            0x2a => {
                let now = Local::now();
                self.r[1] = now.year() as u16;
                self.set_reg8(6, now.month() as u8);
                self.set_reg8(2, now.day() as u8);
                self.set_reg8(0, now.weekday().num_days_from_sunday() as u8);
            }
            0x2c => {
                let now = Local::now();
                self.set_reg8(5, now.hour() as u8);
                self.set_reg8(1, now.minute() as u8);
                self.set_reg8(6, now.second() as u8);
                self.set_reg8(2, (now.nanosecond() / 10_000_000) as u8);
            }
            0x35 => {
                let addr = self.get_reg8(0) as usize * 4;
                self.s[0] = self.rd16(addr + 2);
                self.r[3] = self.rd16(addr);
            }
            0x30 => {
                self.set_reg8(0, 5);
                self.set_reg8(3, 0);
            }
            0x4c => {
                self.halted = true;
                io.system_message(&format!(
                    "[asm8086] program exited — return code {} ({} instructions)",
                    self.get_reg8(0),
                    self.cycles
                ));
            }
            _ => io.system_message(&format!(
                "[asm8086] DOS function AH={ah:02X}h is not supported — ignored"
            )),
        }
        Ok(())
    }

    fn video(&mut self, io: &mut dyn IoBridge) {
        match self.get_reg8(4) {
            0x00 => io.clear_screen(),
            0x02 => io.set_cursor(self.get_reg8(6) as usize, self.get_reg8(2) as usize),
            0x03 => {
                let (row, col) = io.get_cursor();
                self.set_reg8(6, row as u8);
                self.set_reg8(2, col as u8);
                self.r[1] = 0x0607;
            }
            0x06 | 0x07 => {
                if self.get_reg8(0) == 0 {
                    io.clear_screen();
                }
            }
            0x0a | 0x0e => io.write_char(self.get_reg8(0)),
            ah => io.system_message(&format!(
                "[asm8086] BIOS video function AH={ah:02X}h is not supported — ignored"
            )),
        }
    }

    fn keyboard(&mut self, io: &mut dyn IoBridge) -> Result<(), CpuError> {
        match self.get_reg8(4) {
            0x00 => {
                if io.input_available() {
                    self.set_reg8(0, io.read_char());
                    self.set_reg8(4, 0);
                } else {
                    return Err(NeedInput::character(false).into());
                }
            }
            0x01 => {
                if io.input_available() {
                    self.set_reg8(0, io.peek_char().max(0) as u8);
                    self.set_reg8(4, 0);
                    self.set_flag(ZF, false);
                } else {
                    self.set_flag(ZF, true);
                }
            }
            ah => io.system_message(&format!(
                "[asm8086] BIOS keyboard function AH={ah:02X}h is not supported — ignored"
            )),
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::emulator::assembler::{MNEMONICS, assemble};
    use std::collections::VecDeque;

    #[derive(Default)]
    struct TestIo {
        output: String,
        messages: Vec<String>,
        input: VecDeque<u8>,
        cursor: (usize, usize),
    }

    impl IoBridge for TestIo {
        fn write_char(&mut self, value: u8) {
            self.output.push(char::from(value));
        }

        fn write_string(&mut self, value: &str) {
            self.output.push_str(value);
        }

        fn input_available(&self) -> bool {
            !self.input.is_empty()
        }

        fn read_char(&mut self) -> u8 {
            self.input.pop_front().unwrap_or(0)
        }

        fn peek_char(&self) -> i16 {
            self.input.front().copied().map(i16::from).unwrap_or(-1)
        }

        fn clear_input(&mut self) {
            self.input.clear();
        }

        fn set_cursor(&mut self, row: usize, col: usize) {
            self.cursor = (row, col);
        }

        fn get_cursor(&self) -> (usize, usize) {
            self.cursor
        }

        fn clear_screen(&mut self) {
            self.output.clear();
        }

        fn system_message(&mut self, message: &str) {
            self.messages.push(message.to_owned());
        }
    }

    fn execute_one(code: &str, setup: impl FnOnce(&mut CPU)) -> (CPU, TestIo) {
        let source = format!(".CODE\nmain:\n{code}\nnext: HLT\ntaken: HLT\nEND");
        let program = assemble(&source);
        assert!(
            program.ok,
            "assembly failed for `{code}`: {:?}",
            program.errors
        );

        let mut cpu = CPU::new();
        cpu.reset(&program);
        cpu.r[0] = 0x0010;
        cpu.r[1] = 1;
        cpu.r[2] = 0;
        cpu.r[3] = 1;
        setup(&mut cpu);

        let mut io = TestIo::default();
        cpu.step(&mut io)
            .unwrap_or_else(|error| panic!("`{code}` failed to execute: {error}"));
        assert_eq!(cpu.cycles, 1, "`{code}` should execute exactly once");
        (cpu, io)
    }

    #[test]
    fn every_advertised_mnemonic_executes() {
        const CASES: &[(&str, &str)] = &[
            ("MOV", "MOV AX,1"),
            ("XCHG", "XCHG AX,BX"),
            ("LEA", "LEA SI,[BX+2]"),
            ("LDS", "LDS DI,WORD PTR [0]"),
            ("LES", "LES DI,WORD PTR [0]"),
            ("XLAT", "XLAT"),
            ("PUSH", "PUSH AX"),
            ("POP", "POP AX"),
            ("PUSHF", "PUSHF"),
            ("POPF", "POPF"),
            ("LAHF", "LAHF"),
            ("SAHF", "SAHF"),
            ("ADD", "ADD AX,1"),
            ("ADC", "ADC AX,1"),
            ("SUB", "SUB AX,1"),
            ("SBB", "SBB AX,1"),
            ("INC", "INC AX"),
            ("DEC", "DEC AX"),
            ("NEG", "NEG AX"),
            ("NOT", "NOT AX"),
            ("CMP", "CMP AX,1"),
            ("TEST", "TEST AX,1"),
            ("AND", "AND AX,1"),
            ("OR", "OR AX,1"),
            ("XOR", "XOR AX,1"),
            ("MUL", "MUL BL"),
            ("IMUL", "IMUL BL"),
            ("DIV", "DIV BL"),
            ("IDIV", "IDIV BL"),
            ("CBW", "CBW"),
            ("CWD", "CWD"),
            ("SHL", "SHL AL,1"),
            ("SAL", "SAL AL,1"),
            ("SHR", "SHR AL,1"),
            ("SAR", "SAR AL,1"),
            ("ROL", "ROL AL,1"),
            ("ROR", "ROR AL,1"),
            ("RCL", "RCL AL,1"),
            ("RCR", "RCR AL,1"),
            ("JMP", "JMP taken"),
            ("CALL", "CALL taken"),
            ("RET", "RET"),
            ("RETF", "RETF"),
            ("LOOP", "LOOP taken"),
            ("LOOPE", "LOOPE taken"),
            ("LOOPZ", "LOOPZ taken"),
            ("LOOPNE", "LOOPNE taken"),
            ("LOOPNZ", "LOOPNZ taken"),
            ("JCXZ", "JCXZ taken"),
            ("JA", "JA taken"),
            ("JAE", "JAE taken"),
            ("JB", "JB taken"),
            ("JBE", "JBE taken"),
            ("JC", "JC taken"),
            ("JE", "JE taken"),
            ("JZ", "JZ taken"),
            ("JG", "JG taken"),
            ("JGE", "JGE taken"),
            ("JL", "JL taken"),
            ("JLE", "JLE taken"),
            ("JNA", "JNA taken"),
            ("JNAE", "JNAE taken"),
            ("JNB", "JNB taken"),
            ("JNBE", "JNBE taken"),
            ("JNC", "JNC taken"),
            ("JNE", "JNE taken"),
            ("JNG", "JNG taken"),
            ("JNGE", "JNGE taken"),
            ("JNL", "JNL taken"),
            ("JNLE", "JNLE taken"),
            ("JNO", "JNO taken"),
            ("JNP", "JNP taken"),
            ("JNS", "JNS taken"),
            ("JNZ", "JNZ taken"),
            ("JO", "JO taken"),
            ("JP", "JP taken"),
            ("JPE", "JPE taken"),
            ("JPO", "JPO taken"),
            ("JS", "JS taken"),
            ("INT", "INT 3"),
            ("IRET", "IRET"),
            ("CLC", "CLC"),
            ("STC", "STC"),
            ("CMC", "CMC"),
            ("CLD", "CLD"),
            ("STD", "STD"),
            ("CLI", "CLI"),
            ("STI", "STI"),
            ("NOP", "NOP"),
            ("HLT", "HLT"),
            ("MOVSB", "MOVSB"),
            ("MOVSW", "MOVSW"),
            ("LODSB", "LODSB"),
            ("LODSW", "LODSW"),
            ("STOSB", "STOSB"),
            ("STOSW", "STOSW"),
            ("SCASB", "SCASB"),
            ("SCASW", "SCASW"),
            ("CMPSB", "CMPSB"),
            ("CMPSW", "CMPSW"),
            ("REP", "REP MOVSB"),
            ("REPE", "REPE CMPSB"),
            ("REPZ", "REPZ CMPSB"),
            ("REPNE", "REPNE CMPSB"),
            ("REPNZ", "REPNZ CMPSB"),
            ("AAA", "AAA"),
            ("AAS", "AAS"),
            ("AAM", "AAM"),
            ("AAD", "AAD"),
            ("DAA", "DAA"),
            ("DAS", "DAS"),
            ("IN", "IN AL,1"),
            ("OUT", "OUT 1,AX"),
        ];

        assert_eq!(
            CASES.len(),
            MNEMONICS.len(),
            "add an execution case whenever an assembler mnemonic is added"
        );
        for (mnemonic, code) in CASES {
            assert!(
                MNEMONICS.contains(mnemonic),
                "test case `{mnemonic}` is not an advertised mnemonic"
            );
            let (cpu, _) = execute_one(code, |_| {});
            if matches!(*mnemonic, "REP" | "REPE" | "REPZ" | "REPNE" | "REPNZ") {
                assert!(cpu.program.as_ref().unwrap().instructions[0].rep.is_some());
            } else {
                assert_eq!(
                    cpu.program.as_ref().unwrap().instructions[0].op,
                    *mnemonic,
                    "test case does not dispatch `{mnemonic}`"
                );
            }
        }
        for mnemonic in MNEMONICS {
            assert!(
                CASES.iter().any(|(tested, _)| tested == mnemonic),
                "advertised mnemonic `{mnemonic}` has no execution test"
            );
        }
    }

    #[test]
    fn shifts_and_rotates_produce_expected_results_and_flags() {
        let cases = [
            (
                "SHL",
                0x40,
                false,
                0x80,
                false,
                true,
                Some((true, false, false)),
            ),
            (
                "SAL",
                0x40,
                false,
                0x80,
                false,
                true,
                Some((true, false, false)),
            ),
            (
                "SHR",
                0x80,
                false,
                0x40,
                false,
                true,
                Some((false, false, false)),
            ),
            (
                "SAR",
                0x81,
                false,
                0xc0,
                true,
                false,
                Some((true, false, true)),
            ),
            ("ROL", 0x81, false, 0x03, true, true, None),
            ("ROR", 0x01, false, 0x80, true, true, None),
            ("RCL", 0x40, false, 0x80, false, true, None),
            ("RCR", 0x00, true, 0x80, false, true, None),
        ];

        for (mnemonic, input, carry_in, result, carry_out, overflow, szp) in cases {
            let (cpu, _) = execute_one(&format!("{mnemonic} AL,1"), |cpu| {
                cpu.set_reg8(0, input);
                cpu.set_flag(CF, carry_in);
                cpu.set_flag(AF, true);
                cpu.set_flag(PF, true);
                cpu.set_flag(ZF, true);
                cpu.set_flag(SF, true);
                cpu.set_flag(OF, false);
            });
            assert_eq!(cpu.get_reg8(0), result, "{mnemonic} result");
            assert_eq!(cpu.flag(CF) != 0, carry_out, "{mnemonic} carry");
            assert_eq!(cpu.flag(OF) != 0, overflow, "{mnemonic} overflow");
            assert_eq!(cpu.flag(AF), 1, "{mnemonic} preserves auxiliary carry");
            if let Some((sign, zero, parity)) = szp {
                assert_eq!(cpu.flag(SF) != 0, sign, "{mnemonic} sign");
                assert_eq!(cpu.flag(ZF) != 0, zero, "{mnemonic} zero");
                assert_eq!(cpu.flag(PF) != 0, parity, "{mnemonic} parity");
            } else {
                assert_eq!(cpu.flag(SF), 1, "{mnemonic} preserves sign");
                assert_eq!(cpu.flag(ZF), 1, "{mnemonic} preserves zero");
                assert_eq!(cpu.flag(PF), 1, "{mnemonic} preserves parity");
            }
        }
    }

    #[test]
    fn zero_count_shift_preserves_operand_and_all_flags() {
        let (cpu, _) = execute_one("SHL AL,0", |cpu| {
            cpu.set_reg8(0, 0xa5);
            cpu.f = 0x0fd7;
        });

        assert_eq!(cpu.get_reg8(0), 0xa5);
        assert_eq!(cpu.f, 0x0fd7);
    }

    #[test]
    fn word_rotate_updates_carry_and_overflow() {
        let (cpu, _) = execute_one("RCL AX,1", |cpu| {
            cpu.set_reg16(0, 0x4000);
            cpu.set_flag(CF, false);
            cpu.set_flag(OF, false);
        });

        assert_eq!(cpu.get_reg16(0), 0x8000);
        assert_eq!(cpu.flag(CF), 0);
        assert_eq!(cpu.flag(OF), 1);
    }

    #[test]
    fn arithmetic_logic_and_flag_control_commands_update_flags() {
        let (cpu, _) = execute_one("SBB AL,127", |cpu| {
            cpu.set_reg8(0, 0x80);
            cpu.set_flag(CF, true);
        });
        assert_eq!(cpu.get_reg8(0), 0);
        assert_eq!(cpu.flag(CF), 0);
        assert_eq!(cpu.flag(AF), 1);
        assert_eq!(cpu.flag(OF), 1);
        assert_eq!(cpu.flag(ZF), 1);
        assert_eq!(cpu.flag(PF), 1);

        let (cpu, _) = execute_one("INC AL", |cpu| {
            cpu.set_reg8(0, 0x7f);
            cpu.set_flag(CF, true);
        });
        assert_eq!(cpu.get_reg8(0), 0x80);
        assert_eq!(cpu.flag(CF), 1, "INC preserves carry");
        assert_eq!(cpu.flag(OF), 1);
        assert_eq!(cpu.flag(SF), 1);

        let (cpu, _) = execute_one("NOT AL", |cpu| {
            cpu.set_reg8(0, 0x0f);
            cpu.f = 0x0fd7;
        });
        assert_eq!(cpu.get_reg8(0), 0xf0);
        assert_eq!(cpu.f, 0x0fd7, "NOT preserves all flags");

        let (cpu, _) = execute_one("TEST AL,128", |cpu| {
            cpu.set_reg8(0, 0x80);
            cpu.set_flag(AF, true);
            cpu.set_flag(CF, true);
            cpu.set_flag(OF, true);
        });
        assert_eq!(cpu.get_reg8(0), 0x80, "TEST does not write its operand");
        assert_eq!(cpu.flag(CF), 0);
        assert_eq!(cpu.flag(OF), 0);
        assert_eq!(cpu.flag(AF), 0);
        assert_eq!(cpu.flag(SF), 1);
        assert_eq!(cpu.flag(ZF), 0);
    }

    #[test]
    fn conditional_branch_aliases_honor_flags() {
        const FLAG_CF: u16 = 1 << CF;
        const FLAG_PF: u16 = 1 << PF;
        const FLAG_ZF: u16 = 1 << ZF;
        const FLAG_SF: u16 = 1 << SF;
        const FLAG_OF: u16 = 1 << OF;

        let cases = [
            ("JA", 0, FLAG_CF),
            ("JAE", 0, FLAG_CF),
            ("JB", FLAG_CF, FLAG_CF),
            ("JBE", FLAG_CF, FLAG_CF),
            ("JC", FLAG_CF, FLAG_CF),
            ("JE", FLAG_ZF, FLAG_ZF),
            ("JZ", FLAG_ZF, FLAG_ZF),
            ("JG", 0, FLAG_ZF),
            ("JGE", 0, FLAG_SF),
            ("JL", FLAG_SF, FLAG_SF),
            ("JLE", FLAG_ZF, FLAG_ZF),
            ("JNA", FLAG_ZF, FLAG_ZF),
            ("JNAE", FLAG_CF, FLAG_CF),
            ("JNB", 0, FLAG_CF),
            ("JNBE", 0, FLAG_ZF),
            ("JNC", 0, FLAG_CF),
            ("JNE", 0, FLAG_ZF),
            ("JNG", FLAG_ZF, FLAG_ZF),
            ("JNGE", FLAG_SF, FLAG_SF),
            ("JNL", 0, FLAG_SF),
            ("JNLE", 0, FLAG_ZF),
            ("JNO", 0, FLAG_OF),
            ("JNP", 0, FLAG_PF),
            ("JNS", 0, FLAG_SF),
            ("JNZ", 0, FLAG_ZF),
            ("JO", FLAG_OF, FLAG_OF),
            ("JP", FLAG_PF, FLAG_PF),
            ("JPE", FLAG_PF, FLAG_PF),
            ("JPO", 0, FLAG_PF),
            ("JS", FLAG_SF, FLAG_SF),
        ];

        for (mnemonic, taken_flags, toggled_flag) in cases {
            for (flags, should_take) in [(taken_flags, true), (taken_flags ^ toggled_flag, false)] {
                let source = format!(
                    ".CODE\nmain: {mnemonic} taken\nMOV AX,1\nJMP done\ntaken: MOV AX,2\ndone: HLT\nEND"
                );
                let program = assemble(&source);
                assert!(
                    program.ok,
                    "assembly failed for `{mnemonic}`: {:?}",
                    program.errors
                );
                let mut cpu = CPU::new();
                cpu.reset(&program);
                cpu.f = 2 | flags;
                let mut io = TestIo::default();
                cpu.step(&mut io)
                    .unwrap_or_else(|error| panic!("`{mnemonic}` failed: {error}"));
                assert_eq!(
                    cpu.ip,
                    if should_take { 3 } else { 1 },
                    "{mnemonic} with flags {flags:#06x}"
                );
            }
        }
    }

    #[test]
    fn loop_family_and_jcxz_test_count_and_zero_flag() {
        let cases = [
            ("LOOP", 2, false, true),
            ("LOOP", 1, false, false),
            ("LOOPE", 2, true, true),
            ("LOOPE", 2, false, false),
            ("LOOPZ", 2, true, true),
            ("LOOPNE", 2, false, true),
            ("LOOPNE", 2, true, false),
            ("LOOPNZ", 2, false, true),
            ("JCXZ", 0, false, true),
            ("JCXZ", 1, false, false),
        ];

        for (mnemonic, count, zero, should_take) in cases {
            let source = format!(
                ".CODE\nmain: {mnemonic} taken\nMOV AX,1\nJMP done\ntaken: MOV AX,2\ndone: HLT\nEND"
            );
            let program = assemble(&source);
            assert!(
                program.ok,
                "assembly failed for `{mnemonic}`: {:?}",
                program.errors
            );
            let mut cpu = CPU::new();
            cpu.reset(&program);
            cpu.r[1] = count;
            cpu.set_flag(ZF, zero);
            let mut io = TestIo::default();
            cpu.step(&mut io)
                .unwrap_or_else(|error| panic!("`{mnemonic}` failed: {error}"));
            assert_eq!(
                cpu.ip,
                if should_take { 3 } else { 1 },
                "{mnemonic} with CX={count} and ZF={zero}"
            );
        }
    }

    #[test]
    fn arithmetic_sets_result_and_flags() {
        let mut cpu = CPU::new();
        let result = cpu.add_flags(0xff, 1, 0, 8);
        assert_eq!(result, 0);
        assert_eq!(cpu.flag(CF), 1);
        assert_eq!(cpu.flag(ZF), 1);
        assert_eq!(cpu.flag(PF), 1);
    }

    #[test]
    fn memory_helpers_wrap_at_one_megabyte() {
        let mut cpu = CPU::new();
        cpu.wr16(0x000f_ffff, 0x1234);
        assert_eq!(cpu.rd8(0x000f_ffff), 0x34);
        assert_eq!(cpu.rd8(0), 0x12);
        assert_eq!(cpu.rd16(0x000f_ffff), 0x1234);
    }

    #[test]
    fn branch_changes_next_instruction() {
        let mut cpu = CPU::new();
        cpu.branch(17);
        assert!(cpu.branched);
        assert_eq!(cpu.next_ip, 17);
    }

    #[test]
    fn input_request_is_distinct_from_execution_fault() {
        let input_error = CpuError::from(NeedInput::line(0x1234, 20));
        assert!(matches!(
            input_error,
            CpuError::NeedInput(NeedInput {
                kind: InputKind::Line,
                echo: true,
                seg_addr: 0x1234,
                max: 20
            })
        ));
        assert!(matches!(
            CpuError::Fault("bad opcode".into()),
            CpuError::Fault(_)
        ));
    }

    #[test]
    fn explicit_register_size_precedes_memory_size() {
        let cpu = CPU::new();
        let instruction = Instruction {
            library: false,
            op: "MOV".into(),
            rep: None,
            ops: vec![
                Operand::Mem {
                    base: None,
                    index: None,
                    disp: 0,
                    size: Some(8),
                    seg: None,
                    name: None,
                },
                Operand::Reg { idx: 0, size: 16 },
            ],
            line: 1,
            addr: 0x100,
            size: 4,
            bytes: Vec::new(),
            raw: "MOV BYTE PTR [0], AX".into(),
        };
        assert_eq!(cpu.operand_size(&instruction), Ok(16));
    }
}
