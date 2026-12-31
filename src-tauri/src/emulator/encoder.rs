//! Turns assembled instructions into 8086 machine code.
//!
//! The emulator runs instructions as parsed, so these bytes are only what gets
//! shown, and what decides each instruction's size and address.

use super::assembler::{Instruction, Operand};

/// Combinations the processor has no encoding for fault when run; they still
/// need to take up room.
const NONE: u8 = 0x90;

fn fits_i8(value: i64) -> bool {
    (-128..=127).contains(&(value as u16 as i16))
}

fn word(out: &mut Vec<u8>, value: i64) {
    out.extend_from_slice(&(value as u16).to_le_bytes());
}

fn immediate(out: &mut Vec<u8>, value: i64, wide: bool) {
    if wide {
        word(out, value);
    } else {
        out.push(value as u8);
    }
}

fn value_of(operand: &Operand) -> Option<i64> {
    match operand {
        Operand::Imm { value } => Some(*value),
        Operand::Label { target, .. } => Some(*target as i64),
        _ => None,
    }
}

fn is_wide(ops: &[Operand]) -> bool {
    let register = ops.iter().find_map(|operand| match operand {
        Operand::Reg { size, .. } => Some(*size),
        Operand::Sreg { .. } => Some(16),
        _ => None,
    });
    let memory = ops.iter().find_map(|operand| match operand {
        Operand::Mem { size, .. } => *size,
        _ => None,
    });
    register.or(memory) != Some(8)
}

/// `opcode`, then the ModR/M byte and displacement addressing `rm`, after any
/// segment override.
fn modrm(opcode: u8, reg: u8, rm: &Operand) -> Vec<u8> {
    match rm {
        Operand::Reg { idx, .. } => vec![opcode, 0xc0 | reg << 3 | (idx & 7)],
        Operand::Mem { base, index, disp, seg, .. } => {
            let has = |register: u8| *base == Some(register) || *index == Some(register);
            let (bx, bp, si, di) = (has(3), has(5), has(6), has(7));
            let rm_field = match (bx, bp, si, di) {
                (true, _, true, _) => Some(0),
                (true, _, _, true) => Some(1),
                (_, true, true, _) => Some(2),
                (_, true, _, true) => Some(3),
                (_, _, true, _) => Some(4),
                (_, _, _, true) => Some(5),
                (_, true, _, _) => Some(6),
                (true, _, _, _) => Some(7),
                _ => None,
            };
            let mut out = Vec::new();
            if let Some(segment) = *seg {
                if segment != if bp { 2 } else { 3 } {
                    out.push(0x26 | (segment & 3) << 3);
                }
            }
            out.push(opcode);
            match rm_field {
                None => {
                    out.push(reg << 3 | 6);
                    word(&mut out, i64::from(*disp));
                }
                // `[BP]` alone has no form without a displacement.
                Some(field) if *disp == 0 && field != 6 => out.push(reg << 3 | field),
                Some(field) if fits_i8(i64::from(*disp)) => {
                    out.extend([0x40 | reg << 3 | field, *disp as u8]);
                }
                Some(field) => {
                    out.push(0x80 | reg << 3 | field);
                    word(&mut out, i64::from(*disp));
                }
            }
            out
        }
        _ => vec![NONE],
    }
}

/// The accumulator to or from a plain address has its own shorter opcodes.
fn direct_move(opcode: u8, memory: &Operand) -> Option<Vec<u8>> {
    let Operand::Mem { base: None, index: None, disp, seg, .. } = memory else {
        return None;
    };
    let mut out = Vec::new();
    if let Some(segment) = seg.filter(|&segment| segment != 3) {
        out.push(0x26 | (segment & 3) << 3);
    }
    out.push(opcode);
    word(&mut out, i64::from(*disp));
    Some(out)
}

fn mov(ops: &[Operand], wide: bool) -> Vec<u8> {
    let w = u8::from(wide);
    match ops {
        [Operand::Sreg { idx }, source] => modrm(0x8e, *idx, source),
        [destination, Operand::Sreg { idx }] => modrm(0x8c, *idx, destination),
        [memory @ Operand::Mem { .. }, Operand::Reg { idx: 0, .. }] => {
            direct_move(0xa2 | w, memory).unwrap_or_else(|| modrm(0x88 | w, 0, memory))
        }
        [Operand::Reg { idx: 0, .. }, memory @ Operand::Mem { .. }] => {
            direct_move(0xa0 | w, memory).unwrap_or_else(|| modrm(0x8a | w, 0, memory))
        }
        [destination, Operand::Reg { idx, .. }] => modrm(0x88 | w, *idx, destination),
        [Operand::Reg { idx, .. }, memory @ Operand::Mem { .. }] => modrm(0x8a | w, *idx, memory),
        [destination, source] => {
            let Some(value) = value_of(source) else { return vec![NONE] };
            let mut out = match destination {
                Operand::Reg { idx, .. } => vec![(if wide { 0xb8 } else { 0xb0 }) | (idx & 7)],
                _ => modrm(0xc6 | w, 0, destination),
            };
            immediate(&mut out, value, wide);
            out
        }
        _ => vec![NONE],
    }
}

/// The eight operations that share one opcode layout.
fn arithmetic(number: u8, ops: &[Operand], wide: bool) -> Vec<u8> {
    let w = u8::from(wide);
    let base = number << 3;
    match ops {
        [destination, Operand::Reg { idx, .. }] => modrm(base | w, *idx, destination),
        [Operand::Reg { idx, .. }, memory @ Operand::Mem { .. }] => modrm(base | 2 | w, *idx, memory),
        [destination, source] => {
            let Some(value) = value_of(source) else { return vec![NONE] };
            if matches!(destination, Operand::Reg { idx: 0, .. }) {
                let mut out = vec![base | 4 | w];
                immediate(&mut out, value, wide);
                return out;
            }
            // A word operation can take a byte that is sign-extended.
            let short = wide && fits_i8(value);
            let mut out = modrm(if short { 0x83 } else { 0x80 | w }, number, destination);
            immediate(&mut out, value, wide && !short);
            out
        }
        _ => vec![NONE],
    }
}

fn condition(op: &str) -> Option<u8> {
    Some(match op {
        "JO" => 0x70,
        "JNO" => 0x71,
        "JB" | "JC" | "JNAE" => 0x72,
        "JAE" | "JNB" | "JNC" => 0x73,
        "JE" | "JZ" => 0x74,
        "JNE" | "JNZ" => 0x75,
        "JBE" | "JNA" => 0x76,
        "JA" | "JNBE" => 0x77,
        "JS" => 0x78,
        "JNS" => 0x79,
        "JP" | "JPE" => 0x7a,
        "JNP" | "JPO" => 0x7b,
        "JL" | "JNGE" => 0x7c,
        "JGE" | "JNL" => 0x7d,
        "JLE" | "JNG" => 0x7e,
        "JG" | "JNLE" => 0x7f,
        "LOOPNE" | "LOOPNZ" => 0xe0,
        "LOOPE" | "LOOPZ" => 0xe1,
        "LOOP" => 0xe2,
        "JCXZ" => 0xe3,
        _ => return None,
    })
}

/// A jump or call from `address` to `target`, both offsets in the code segment.
fn branch(op: &str, address: i64, target: i64) -> Vec<u8> {
    let short = |length: i64| {
        let distance = target - (address + length);
        (-128..=127).contains(&distance).then_some(distance as u8)
    };
    let near = |opcode: u8, before: i64| {
        let mut out = vec![opcode];
        word(&mut out, target - (address + before + 3));
        out
    };
    match (op, condition(op)) {
        ("CALL", _) => near(0xe8, 0),
        ("JMP", _) => short(2).map_or_else(|| near(0xe9, 0), |distance| vec![0xeb, distance]),
        (_, Some(opcode)) => short(2).map_or_else(
            // Out of reach: go by way of a near jump.
            || {
                if opcode < 0xe0 {
                    [vec![opcode ^ 1, 3], near(0xe9, 2)].concat()
                } else {
                    [vec![opcode, 2, 0xeb, 3], near(0xe9, 4)].concat()
                }
            },
            |distance| vec![opcode, distance],
        ),
        _ => vec![NONE],
    }
}

fn plain(op: &str) -> Option<u8> {
    Some(match op {
        "XLAT" => 0xd7,
        "PUSHF" => 0x9c,
        "POPF" => 0x9d,
        "LAHF" => 0x9f,
        "SAHF" => 0x9e,
        "CBW" => 0x98,
        "CWD" => 0x99,
        "IRET" => 0xcf,
        "CLC" => 0xf8,
        "STC" => 0xf9,
        "CMC" => 0xf5,
        "CLD" => 0xfc,
        "STD" => 0xfd,
        "CLI" => 0xfa,
        "STI" => 0xfb,
        "NOP" => 0x90,
        "HLT" => 0xf4,
        "MOVSB" => 0xa4,
        "MOVSW" => 0xa5,
        "CMPSB" => 0xa6,
        "CMPSW" => 0xa7,
        "STOSB" => 0xaa,
        "STOSW" => 0xab,
        "LODSB" => 0xac,
        "LODSW" => 0xad,
        "SCASB" => 0xae,
        "SCASW" => 0xaf,
        "AAA" => 0x37,
        "AAS" => 0x3f,
        "DAA" => 0x27,
        "DAS" => 0x2f,
        _ => return None,
    })
}

/// The bytes of `ins` placed at `address`; `target` is where a branch goes.
pub fn encode(ins: &Instruction, address: u16, target: Option<u16>) -> Vec<u8> {
    let op = ins.op.as_str();
    let ops = ins.ops.as_slice();
    let wide = is_wide(ops);
    let w = u8::from(wide);

    if let Some(target) = target {
        return branch(op, address.into(), target.into());
    }
    if let Some(opcode) = plain(op) {
        return match ins.rep.as_deref() {
            Some("REPNE") => vec![0xf2, opcode],
            Some(_) => vec![0xf3, opcode],
            None => vec![opcode],
        };
    }
    let group = |opcode: u8, number: u8| match ops.first() {
        Some(operand) => modrm(opcode, number, operand),
        None => vec![NONE],
    };

    match (op, ops) {
        ("MOV", _) => mov(ops, wide),
        ("ADD", _) => arithmetic(0, ops, wide),
        ("OR", _) => arithmetic(1, ops, wide),
        ("ADC", _) => arithmetic(2, ops, wide),
        ("SBB", _) => arithmetic(3, ops, wide),
        ("AND", _) => arithmetic(4, ops, wide),
        ("SUB", _) => arithmetic(5, ops, wide),
        ("XOR", _) => arithmetic(6, ops, wide),
        ("CMP", _) => arithmetic(7, ops, wide),
        ("TEST", [destination, Operand::Reg { idx, .. }]) => modrm(0x84 | w, *idx, destination),
        ("TEST", [Operand::Reg { idx, .. }, memory @ Operand::Mem { .. }]) => modrm(0x84 | w, *idx, memory),
        ("TEST", [destination, source]) => {
            let Some(value) = value_of(source) else { return vec![NONE] };
            let mut out = if matches!(destination, Operand::Reg { idx: 0, .. }) {
                vec![0xa8 | w]
            } else {
                modrm(0xf6 | w, 0, destination)
            };
            immediate(&mut out, value, wide);
            out
        }
        ("XCHG", [Operand::Reg { idx: 0, size: 16 }, Operand::Reg { idx, size: 16 }])
        | ("XCHG", [Operand::Reg { idx, size: 16 }, Operand::Reg { idx: 0, size: 16 }]) => vec![0x90 | (idx & 7)],
        ("XCHG", [Operand::Reg { idx, .. }, other]) | ("XCHG", [other, Operand::Reg { idx, .. }]) => {
            modrm(0x86 | w, *idx, other)
        }
        ("LEA", [Operand::Reg { idx, .. }, memory @ Operand::Mem { .. }]) => modrm(0x8d, *idx, memory),
        // `LEA reg, OFFSET name` is a move of the offset.
        ("LEA", _) => mov(ops, true),
        ("LES", [Operand::Reg { idx, .. }, memory]) => modrm(0xc4, *idx, memory),
        ("LDS", [Operand::Reg { idx, .. }, memory]) => modrm(0xc5, *idx, memory),
        ("PUSH", [Operand::Reg { idx, .. }]) => vec![0x50 | (idx & 7)],
        ("PUSH", [Operand::Sreg { idx }]) => vec![0x06 | (idx & 3) << 3],
        ("PUSH", [memory @ Operand::Mem { .. }]) => modrm(0xff, 6, memory),
        ("PUSH", [Operand::Imm { value }]) => {
            let mut out = vec![0x68];
            word(&mut out, *value);
            out
        }
        ("POP", [Operand::Reg { idx, .. }]) => vec![0x58 | (idx & 7)],
        ("POP", [Operand::Sreg { idx }]) => vec![0x07 | (idx & 3) << 3],
        ("POP", [memory]) => modrm(0x8f, 0, memory),
        ("INC", [Operand::Reg { idx, size: 16 }]) => vec![0x40 | (idx & 7)],
        ("DEC", [Operand::Reg { idx, size: 16 }]) => vec![0x48 | (idx & 7)],
        ("INC", _) => group(0xfe | w, 0),
        ("DEC", _) => group(0xfe | w, 1),
        ("NOT", _) => group(0xf6 | w, 2),
        ("NEG", _) => group(0xf6 | w, 3),
        ("MUL", _) => group(0xf6 | w, 4),
        ("IMUL", _) => group(0xf6 | w, 5),
        ("DIV", _) => group(0xf6 | w, 6),
        ("IDIV", _) => group(0xf6 | w, 7),
        ("ROL" | "ROR" | "RCL" | "RCR" | "SHL" | "SAL" | "SHR" | "SAR", [destination, count]) => {
            let number = match op {
                "ROL" => 0,
                "ROR" => 1,
                "RCL" => 2,
                "RCR" => 3,
                "SHR" => 5,
                "SAR" => 7,
                _ => 4,
            };
            // The width is the destination's: `CL` as a count says nothing.
            let w = u8::from(is_wide(std::slice::from_ref(destination)));
            match count {
                Operand::Reg { .. } => modrm(0xd2 | w, number, destination),
                Operand::Imm { value: 1 } => modrm(0xd0 | w, number, destination),
                _ => {
                    let mut out = modrm(0xc0 | w, number, destination);
                    out.push(value_of(count).unwrap_or(0) as u8);
                    out
                }
            }
        }
        ("JMP", [memory @ Operand::Mem { .. }]) => modrm(0xff, 4, memory),
        ("RET" | "RETF", _) => {
            let far = if op == "RETF" { 8 } else { 0 };
            match ops.first().and_then(value_of) {
                Some(value) => {
                    let mut out = vec![0xc2 | far];
                    word(&mut out, value);
                    out
                }
                None => vec![0xc3 | far],
            }
        }
        ("INT", [Operand::Imm { value: 3 }]) => vec![0xcc],
        ("INT", [number]) => vec![0xcd, value_of(number).unwrap_or(0) as u8],
        ("AAM", _) => vec![0xd4, ops.first().and_then(value_of).unwrap_or(10) as u8],
        ("AAD", _) => vec![0xd5, ops.first().and_then(value_of).unwrap_or(10) as u8],
        ("IN", [_, Operand::Reg { .. }]) => vec![0xec | w],
        ("IN", [accumulator, port]) => {
            let w = u8::from(is_wide(std::slice::from_ref(accumulator)));
            vec![0xe4 | w, value_of(port).unwrap_or(0) as u8]
        }
        ("OUT", [Operand::Reg { .. }, accumulator]) => {
            vec![0xee | u8::from(is_wide(std::slice::from_ref(accumulator)))]
        }
        ("OUT", [port, accumulator]) => {
            let w = u8::from(is_wide(std::slice::from_ref(accumulator)));
            vec![0xe6 | w, value_of(port).unwrap_or(0) as u8]
        }
        _ => vec![NONE],
    }
}

#[cfg(test)]
mod tests {
    use crate::emulator::assembler::assemble;

    /// The code of a source line assembled at the start of a program.
    fn bytes(line: &str) -> Vec<u8> {
        let program = assemble(&format!(".data\nw dw 1\n.code\n{line}\n"));
        assert!(program.ok, "{line}: {:?}", program.errors);
        program.instructions[0].bytes.clone()
    }

    #[test]
    fn instructions_encode_as_on_the_8086() {
        let cases: &[(&str, &[u8])] = &[
            ("mov ax, 1234h", &[0xb8, 0x34, 0x12]),
            ("mov cl, 5", &[0xb1, 0x05]),
            ("mov bx, ax", &[0x89, 0xc3]),
            ("mov ds, ax", &[0x8e, 0xd8]),
            ("mov ax, [200h]", &[0xa1, 0x00, 0x02]),
            ("mov [bx+si], dl", &[0x88, 0x10]),
            ("mov es:[di], al", &[0x26, 0x88, 0x05]),
            ("mov [bp], ax", &[0x89, 0x46, 0x00]),
            ("mov word ptr [bx+300h], 7", &[0xc7, 0x87, 0x00, 0x03, 0x07, 0x00]),
            ("add ax, bx", &[0x01, 0xd8]),
            ("add ax, 1", &[0x05, 0x01, 0x00]),
            ("sub cl, 5", &[0x80, 0xe9, 0x05]),
            ("cmp bx, -1", &[0x83, 0xfb, 0xff]),
            ("and al, 0Fh", &[0x24, 0x0f]),
            ("inc si", &[0x46]),
            ("mul bl", &[0xf6, 0xe3]),
            ("shl dx, 1", &[0xd1, 0xe2]),
            ("shr ax, cl", &[0xd3, 0xe8]),
            ("push ds", &[0x1e]),
            ("int 21h", &[0xcd, 0x21]),
            ("rep movsb", &[0xf3, 0xa4]),
            ("ret", &[0xc3]),
            ("jmp $", &[0xeb, 0xfe]),
        ];
        for (line, expected) in cases {
            assert_eq!(&bytes(line), expected, "{line}");
        }
    }

    #[test]
    fn addresses_follow_the_bytes_and_far_branches_still_reach() {
        let far = "nop\n".repeat(200);
        let program = assemble(&format!(".code\nstart:\njz done\nloop done\n{far}done:\ncall start\n"));
        assert!(program.ok);
        let [jz, lp] = [&program.instructions[0], &program.instructions[1]];
        assert_eq!(jz.bytes, [0x75, 3, 0xe9, 207, 0]);
        assert_eq!(lp.bytes, [0xe2, 2, 0xeb, 3, 0xe9, 200, 0]);
        assert_eq!((jz.addr, lp.addr, jz.size), (0x100, 0x105, 5));
        let call = program.instructions.last().unwrap();
        assert_eq!(call.bytes, [0xe8, 0x29, 0xff]);
        assert_eq!(program.code_bytes, 5 + 7 + 200 + 3);
    }
}
