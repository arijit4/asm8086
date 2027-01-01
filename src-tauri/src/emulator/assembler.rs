//! A small, dependency-free Rust port of the MASM-style assembler used by the
//! emulator frontend.

use super::charset;
use super::encoder::encode;
use super::macros;
use super::segments::{self, Part};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};

pub const CODE_BASE: u16 = 0x0100;
pub const DATA_SEG_VALUE: i64 = 0x0800;
pub const CS_INIT: u16 = 0x0700;
pub const SS_INIT: u16 = 0x0900;
pub const ES_INIT: u16 = 0x0800;
pub const DS_INIT: u16 = 0x0000;
pub const IP_INIT: u16 = CODE_BASE as u16;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct EmulatorConstants {
    #[serde(rename = "CODE_BASE")]
    pub code_base: u16,
    #[serde(rename = "DATA_SEG_VALUE")]
    pub data_seg_value: i64,
    #[serde(rename = "CS_INIT")]
    pub cs_init: u16,
    #[serde(rename = "SS_INIT")]
    pub ss_init: u16,
    #[serde(rename = "ES_INIT")]
    pub es_init: u16,
    #[serde(rename = "DS_INIT")]
    pub ds_init: u16,
    #[serde(rename = "IP_INIT")]
    pub ip_init: u16,
}

pub const EMU: EmulatorConstants = EmulatorConstants {
    code_base: CODE_BASE,
    data_seg_value: DATA_SEG_VALUE,
    cs_init: CS_INIT,
    ss_init: SS_INIT,
    es_init: ES_INIT,
    ds_init: DS_INIT,
    ip_init: IP_INIT,
};

pub const REG16: &[(&str, u8)] = &[
    ("AX", 0),
    ("CX", 1),
    ("DX", 2),
    ("BX", 3),
    ("SP", 4),
    ("BP", 5),
    ("SI", 6),
    ("DI", 7),
];
pub const REG8: &[(&str, u8)] = &[
    ("AL", 0),
    ("CL", 1),
    ("DL", 2),
    ("BL", 3),
    ("AH", 4),
    ("CH", 5),
    ("DH", 6),
    ("BH", 7),
];
pub const SEGIDX: &[(&str, u8)] = &[("ES", 0), ("CS", 1), ("SS", 2), ("DS", 3)];

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AsmError {
    pub line: usize,
    pub message: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct DataLabel {
    pub offset: usize,
    pub size: usize,
    #[serde(rename = "type")]
    pub data_type: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Operand {
    Reg {
        idx: u8,
        size: u8,
    },
    Sreg {
        idx: u8,
    },
    Imm {
        value: i64,
    },
    Mem {
        base: Option<u8>,
        index: Option<u8>,
        disp: u16,
        size: Option<u8>,
        seg: Option<u8>,
        #[serde(skip_serializing_if = "Option::is_none")]
        name: Option<String>,
    },
    Label {
        name: String,
        target: isize,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Instruction {
    pub op: String,
    pub rep: Option<String>,
    pub ops: Vec<Operand>,
    pub line: usize,
    pub addr: u16,
    pub size: u8,
    /// Its machine code, `size` bytes long.
    pub bytes: Vec<u8>,
    pub raw: String,
    /// Part of a built-in library helper.
    pub library: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Label {
    pub name: String,
    pub offset: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Program {
    pub ok: bool,
    pub errors: Vec<AsmError>,
    pub instructions: Vec<Instruction>,
    pub data: Vec<u8>,
    pub data_labels: BTreeMap<String, DataLabel>,
    pub code_labels: BTreeMap<String, usize>,
    pub label_list: Vec<Label>,
    pub stack_size: usize,
    pub entry_index: usize,
    pub code_bytes: usize,
    /// An `ORG` program without segments, run like a `.com` file.
    pub flat: bool,
}

impl Program {
    /// Whether it talks to the screen or keyboard, counting what macros and
    /// include files bring in.
    pub fn uses_console(&self) -> bool {
        self.instructions.iter().any(|ins| match ins.op.as_str() {
            "IN" | "OUT" => true,
            "INT" => matches!(ins.ops.first(), Some(Operand::Imm { value: 0x10 | 0x16 | 0x21 })),
            _ => false,
        })
    }

    /// Bytes of variables, not counting the space a flat program leaves before them.
    pub fn data_bytes(&self) -> usize {
        let before = if self.flat { CODE_BASE as usize + self.code_bytes } else { 0 };
        self.data.len().saturating_sub(before)
    }

    pub fn data_segment(&self) -> u16 {
        if self.flat { CS_INIT } else { DATA_SEG_VALUE as u16 }
    }
}

pub(crate) const MNEMONICS: &[&str] = &[
    "MOV", "XCHG", "LEA", "LDS", "LES", "XLAT", "PUSH", "POP", "PUSHF", "POPF", "LAHF", "SAHF",
    "ADD", "ADC", "SUB", "SBB", "INC", "DEC", "NEG", "NOT", "CMP", "TEST", "AND", "OR", "XOR",
    "MUL", "IMUL", "DIV", "IDIV", "CBW", "CWD", "SHL", "SAL", "SHR", "SAR", "ROL", "ROR", "RCL",
    "RCR", "JMP", "CALL", "RET", "RETF", "LOOP", "LOOPE", "LOOPZ", "LOOPNE", "LOOPNZ", "JCXZ",
    "JA", "JAE", "JB", "JBE", "JC", "JE", "JZ", "JG", "JGE", "JL", "JLE", "JNA", "JNAE", "JNB",
    "JNBE", "JNC", "JNE", "JNG", "JNGE", "JNL", "JNLE", "JNO", "JNP", "JNS", "JNZ", "JO", "JP",
    "JPE", "JPO", "JS", "INT", "IRET", "CLC", "STC", "CMC", "CLD", "STD", "CLI", "STI", "NOP",
    "HLT", "MOVSB", "MOVSW", "LODSB", "LODSW", "STOSB", "STOSW", "SCASB", "SCASW", "CMPSB",
    "CMPSW", "REP", "REPE", "REPZ", "REPNE", "REPNZ", "AAA", "AAS", "AAM", "AAD", "DAA", "DAS",
    "IN", "OUT",
];
const BRANCHES: &[&str] = &[
    "JMP", "CALL", "LOOP", "LOOPE", "LOOPZ", "LOOPNE", "LOOPNZ", "JCXZ", "JA", "JAE", "JB", "JBE",
    "JC", "JE", "JZ", "JG", "JGE", "JL", "JLE", "JNA", "JNAE", "JNB", "JNBE", "JNC", "JNE", "JNG",
    "JNGE", "JNL", "JNLE", "JNO", "JNP", "JNS", "JNZ", "JO", "JP", "JPE", "JPO", "JS",
];

type Result<T> = std::result::Result<T, String>;

fn unsupported(ch: char) -> String {
    format!("'{ch}' is not in the DOS character set (code page 437)")
}

pub(crate) fn strip_comment(line: &str) -> &str {
    let mut quote = None;
    let chars: Vec<char> = line.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if let Some(q) = quote {
            if c == q {
                if chars.get(i + 1) == Some(&q) {
                    i += 1;
                } else {
                    quote = None;
                }
            }
        } else if c == '\'' || c == '"' {
            quote = Some(c);
        } else if c == ';' {
            return &line[..line
                .char_indices()
                .nth(i)
                .map(|(n, _)| n)
                .unwrap_or(line.len())];
        }
        i += 1;
    }
    line
}

pub(crate) fn split_top(input: &str, sep: char) -> Vec<String> {
    let mut out = Vec::new();
    let (mut depth, mut quote) = (0i32, None);
    let mut start = 0;
    let chars: Vec<(usize, char)> = input.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        let (byte, c) = chars[i];
        if let Some(q) = quote {
            if c == q {
                if chars.get(i + 1).map(|x| x.1) == Some(q) {
                    i += 1;
                } else {
                    quote = None;
                }
            }
        } else if c == '\'' || c == '"' {
            quote = Some(c);
        } else if c == '[' || c == '(' {
            depth += 1;
        } else if c == ']' || c == ')' {
            depth -= 1;
        } else if c == sep && depth == 0 {
            out.push(input[start..byte].trim().to_string());
            start = byte + c.len_utf8();
        }
        i += 1;
    }
    out.push(input[start..].trim().to_string());
    out
}

pub fn parse_literal(token: &str) -> Option<i64> {
    let t = token.trim();
    if t.len() >= 2 {
        let first = t.chars().next()?;
        if (first == '\'' || first == '"') && t.chars().last() == Some(first) {
            let body = &t[first.len_utf8()..t.len() - first.len_utf8()];
            let unescaped = body.replace(&format!("{first}{first}"), &first.to_string());
            let mut chars = unescaped.chars();
            let ch = chars.next()?;
            return if chars.next().is_none() {
                charset::encode(ch).map(i64::from)
            } else {
                None
            };
        }
    }
    if let Some(digits) = t.strip_suffix(['h', 'H']) {
        if digits.starts_with('-') {
            let v = i64::from_str_radix(&digits[1..], 16).ok()?;
            return Some(-v);
        }
        if digits.chars().next()?.is_ascii_digit() && digits.chars().all(|c| c.is_ascii_hexdigit())
        {
            return i64::from_str_radix(digits, 16).ok();
        }
    }
    if let Some(digits) = t.strip_suffix(['b', 'B']) {
        if !digits.is_empty() && digits.chars().all(|c| c == '0' || c == '1') {
            return i64::from_str_radix(digits, 2).ok();
        }
    }
    if let Some(digits) = t.strip_suffix(['q', 'Q', 'o', 'O']) {
        if !digits.is_empty() && digits.chars().all(|c| ('0'..='7').contains(&c)) {
            return i64::from_str_radix(digits, 8).ok();
        }
    }
    t.parse::<i64>().ok()
}

#[derive(Default)]
struct ExprCtx {
    consts: HashMap<String, i64>,
    data_labels: BTreeMap<String, DataLabel>,
}

fn eval_expr(src: &str, ctx: &ExprCtx, line: usize) -> Result<i64> {
    struct Parser<'a> {
        src: &'a str,
        pos: usize,
        ctx: &'a ExprCtx,
        line: usize,
    }
    impl Parser<'_> {
        fn skip(&mut self) {
            while self
                .src
                .as_bytes()
                .get(self.pos)
                .is_some_and(u8::is_ascii_whitespace)
            {
                self.pos += 1;
            }
        }
        fn error(&self, text: impl Into<String>) -> String {
            format!("line {}: {}", self.line, text.into())
        }
        fn peek(&mut self) -> Option<char> {
            self.skip();
            self.src[self.pos..].chars().next()
        }
        fn primary(&mut self) -> Result<i64> {
            self.skip();
            let rest = &self.src[self.pos..];
            match rest.chars().next() {
                Some('(') => {
                    self.pos += 1;
                    let value = self.expr()?;
                    self.skip();
                    if self.src[self.pos..].starts_with(')') {
                        self.pos += 1;
                        Ok(value)
                    } else {
                        Err(self.error(format!("missing ')' in expression '{}'", self.src)))
                    }
                }
                Some('-') => {
                    self.pos += 1;
                    Ok(-self.primary()?)
                }
                Some('+') => {
                    self.pos += 1;
                    self.primary()
                }
                Some(q @ ('\'' | '"')) => {
                    self.pos += 1;
                    let tail = &self.src[self.pos..];
                    let Some(end) = tail.find(q) else {
                        return Err(self.error(format!("unterminated literal in '{}'", self.src)));
                    };
                    let body = &tail[..end];
                    self.pos += end + q.len_utf8();
                    let mut chars = body.chars();
                    let Some(ch) = chars.next() else {
                        return Err(self.error("'' is not a single character"));
                    };
                    if chars.next().is_some() {
                        return Err(self.error(format!("'{}' is not a single character", body)));
                    }
                    charset::encode(ch)
                        .map(i64::from)
                        .ok_or_else(|| self.error(unsupported(ch)))
                }
                Some(c) if c.is_ascii_alphanumeric() || "_.$@?".contains(c) => {
                    let start = self.pos;
                    while let Some(c) = self.src[self.pos..].chars().next() {
                        if c.is_ascii_alphanumeric() || "_.$@?".contains(c) {
                            self.pos += c.len_utf8();
                        } else {
                            break;
                        }
                    }
                    let token = &self.src[start..self.pos];
                    if let Some(value) = parse_literal(token) {
                        return Ok(value);
                    }
                    let name = token.to_ascii_lowercase();
                    if name == "@data" {
                        return Ok(DATA_SEG_VALUE);
                    }
                    if let Some(value) = self.ctx.consts.get(&name) {
                        return Ok(*value);
                    }
                    if let Some(label) = self.ctx.data_labels.get(&name) {
                        return Ok(label.offset as i64);
                    }
                    if token.as_bytes().first().is_some_and(u8::is_ascii_digit)
                        && token
                            .chars()
                            .last()
                            .is_some_and(|x| x.is_ascii_alphabetic())
                    {
                        return Err(self.error(format!(
                            "'{}' looks like hex — hex literals end with H (e.g. {}H)",
                            token,
                            token.to_ascii_uppercase()
                        )));
                    }
                    Err(self.error(format!("unknown symbol '{}'", token)))
                }
                _ => Err(self.error(format!("unexpected '{}' in expression", rest))),
            }
        }
        fn term(&mut self) -> Result<i64> {
            let mut value = self.primary()?;
            loop {
                match self.peek() {
                    Some('*') => {
                        self.pos += 1;
                        value = value.saturating_mul(self.primary()?);
                    }
                    Some('/') => {
                        self.pos += 1;
                        let divisor = self.primary()?;
                        if divisor == 0 {
                            return Err(self.error("division by zero in expression"));
                        }
                        value /= divisor;
                    }
                    _ => return Ok(value),
                }
            }
        }
        fn expr(&mut self) -> Result<i64> {
            let mut value = self.term()?;
            loop {
                match self.peek() {
                    Some('+') => {
                        self.pos += 1;
                        value = value.saturating_add(self.term()?);
                    }
                    Some('-') => {
                        self.pos += 1;
                        value = value.saturating_sub(self.term()?);
                    }
                    _ => return Ok(value),
                }
            }
        }
    }
    let mut parser = Parser {
        src,
        pos: 0,
        ctx,
        line,
    };
    let value = parser.expr()?;
    parser.skip();
    if parser.pos < src.len() {
        return Err(format!(
            "line {line}: trailing characters in expression '{src}'"
        ));
    }
    Ok(value)
}

fn identifier_start(c: char) -> bool {
    c.is_ascii_alphabetic() || "_.$?".contains(c)
}

fn identifier(s: &str) -> bool {
    let mut chars = s.chars();
    chars.next().is_some_and(identifier_start)
        && chars.all(|c| c.is_ascii_alphanumeric() || "_.$?".contains(c))
}

fn reg16(name: &str) -> Option<u8> {
    REG16.iter().find(|x| x.0 == name).map(|x| x.1)
}
fn reg8(name: &str) -> Option<u8> {
    REG8.iter().find(|x| x.0 == name).map(|x| x.1)
}
fn segidx(name: &str) -> Option<u8> {
    SEGIDX.iter().find(|x| x.0 == name).map(|x| x.1)
}

fn parse_mem(
    content: &str,
    name: Option<&str>,
    mut size: Option<u8>,
    seg: Option<u8>,
    ctx: &ExprCtx,
    line: usize,
) -> Result<Operand> {
    let mut base = None;
    let mut index = None;
    let mut disp: i64 = 0;
    let mut label_name = None;
    if let Some(name) = name {
        let Some(label) = ctx.data_labels.get(&name.to_ascii_lowercase()) else {
            return Err(format!("line {line}: unknown data label '{name}'"));
        };
        disp += label.offset as i64;
        label_name = Some(name.to_ascii_uppercase());
        if size.is_none() {
            size = Some(if label.data_type == "DB" { 8 } else { 16 });
        }
    }
    let compact: String = content.chars().filter(|c| !c.is_whitespace()).collect();
    if !compact.is_empty() {
        let mut terms = Vec::new();
        let mut start = 0;
        let mut paren = 0;
        for (i, c) in compact.char_indices() {
            if c == '(' {
                paren += 1;
            }
            if c == ')' {
                paren -= 1;
            }
            if c == '+' && paren == 0 {
                terms.push(&compact[start..i]);
                start = i + 1;
            } else if c == '-' && paren == 0 && i > start {
                terms.push(&compact[start..i]);
                start = i;
            }
        }
        terms.push(&compact[start..]);
        for term in terms.into_iter().filter(|x| !x.is_empty()) {
            let (negative, part) = if let Some(x) = term.strip_prefix('-') {
                (true, x)
            } else {
                (false, term)
            };
            let up = part.to_ascii_uppercase();
            if up == "BX" || up == "BP" {
                if negative {
                    return Err(format!("line {line}: cannot negate register {up}"));
                }
                if base.is_some() {
                    return Err(format!("line {line}: two base registers in [{content}]"));
                }
                base = Some(if up == "BX" { 3 } else { 5 });
            } else if up == "SI" || up == "DI" {
                if negative {
                    return Err(format!("line {line}: cannot negate register {up}"));
                }
                if index.is_some() {
                    return Err(format!("line {line}: two index registers in [{content}]"));
                }
                index = Some(if up == "SI" { 6 } else { 7 });
            } else if reg16(&up).is_some() || reg8(&up).is_some() {
                return Err(format!(
                    "line {line}: register {up} cannot be used in an address (use BX/BP/SI/DI)"
                ));
            } else {
                disp = disp.saturating_add(eval_expr(term, ctx, line)?);
            }
        }
    }
    Ok(Operand::Mem {
        base,
        index,
        disp: disp as u16,
        size,
        seg,
        name: label_name,
    })
}

fn parse_operand(input: &str, ctx: &ExprCtx, line: usize) -> Result<Operand> {
    let mut raw = input.trim().to_string();
    if raw.is_empty() {
        return Err(format!("line {line}: empty operand"));
    }
    let mut size = None;
    let mut seg = None;
    loop {
        let up = raw.to_ascii_uppercase();
        if up.starts_with("BYTE PTR ") || up.starts_with("WORD PTR ") {
            size = Some(if up.starts_with("BYTE") { 8 } else { 16 });
            raw = raw
                .split_once(char::is_whitespace)
                .unwrap()
                .1
                .trim()
                .to_string();
            raw = raw
                .split_once(char::is_whitespace)
                .unwrap()
                .1
                .trim()
                .to_string();
        } else if up.starts_with("DWORD PTR ") {
            raw = raw
                .split_once(char::is_whitespace)
                .unwrap()
                .1
                .trim()
                .to_string();
            raw = raw
                .split_once(char::is_whitespace)
                .unwrap()
                .1
                .trim()
                .to_string();
        } else if let Some((left, right)) = raw.split_once(':') {
            if let Some(idx) = segidx(&left.trim().to_ascii_uppercase()) {
                seg = Some(idx);
                raw = right.trim().to_string();
            } else {
                break;
            }
        } else if let Some((first, rest)) = raw.split_once(char::is_whitespace) {
            if ["NEAR", "FAR", "SHORT"].contains(&first.to_ascii_uppercase().as_str()) {
                raw = rest
                    .trim()
                    .strip_prefix("PTR ")
                    .or_else(|| rest.trim().strip_prefix("ptr "))
                    .unwrap_or(rest.trim())
                    .to_string();
            } else {
                break;
            }
        } else {
            break;
        }
    }
    let upper = raw.to_ascii_uppercase();
    if let Some(rest) = starts_word(&raw, "OFFSET") {
        return Ok(Operand::Imm {
            value: eval_expr(rest, ctx, line)? as u16 as i64,
        });
    }
    if let Some(idx) = reg16(&upper) {
        if seg.is_some() {
            return Err(format!("line {line}: segment override on register '{raw}'"));
        }
        if size.is_some() {
            return Err(format!("line {line}: PTR on register '{raw}'"));
        }
        return Ok(Operand::Reg { idx, size: 16 });
    }
    if let Some(idx) = reg8(&upper) {
        if seg.is_some() {
            return Err(format!("line {line}: segment override on register '{raw}'"));
        }
        if size.is_some() {
            return Err(format!("line {line}: PTR on register '{raw}'"));
        }
        return Ok(Operand::Reg { idx, size: 8 });
    }
    if let Some(idx) = segidx(&upper) {
        if seg.is_some() {
            return Err(format!(
                "line {line}: segment override on segment register '{raw}'"
            ));
        }
        return Ok(Operand::Sreg { idx });
    }
    if raw.ends_with(']') {
        if let Some(open) = raw.find('[') {
            let name = raw[..open].trim();
            let inner = &raw[open + 1..raw.len() - 1];
            if inner.contains(['[', ']']) {
                return Err(format!("line {line}: nested brackets in '{raw}'"));
            }
            return parse_mem(
                inner,
                if name.is_empty() { None } else { Some(name) },
                size,
                seg,
                ctx,
                line,
            );
        }
    }
    if let Some(label) = ctx.data_labels.get(&raw.to_ascii_lowercase()) {
        return Ok(Operand::Mem {
            base: None,
            index: None,
            disp: label.offset as u16,
            size: size.or(Some(if label.data_type == "DB" { 8 } else { 16 })),
            seg,
            name: Some(upper),
        });
    }
    match eval_expr(&raw, ctx, line) {
        Ok(value) => {
            if seg.is_some() {
                return Err(format!("line {line}: segment override on immediate"));
            }
            Ok(Operand::Imm { value })
        }
        Err(_error) if identifier(&raw) => Ok(Operand::Label {
            name: upper,
            target: -1,
        }),
        Err(error) => Err(error),
    }
}

fn parse_data_values(
    rest: &str,
    data_type: &str,
    ctx: &ExprCtx,
    data: &mut Vec<u8>,
    line: usize,
) -> Result<()> {
    let unit = match data_type {
        "DB" => 1usize,
        "DW" => 2,
        _ => 4,
    };
    let parts = split_top(rest, ',');
    if parts.len() == 1 && parts[0].is_empty() {
        return Err(format!("line {line}: {data_type} needs at least one value"));
    }
    fn emit(
        part: &str,
        unit: usize,
        ctx: &ExprCtx,
        data: &mut Vec<u8>,
        line: usize,
        depth: usize,
    ) -> Result<()> {
        if depth > 64 {
            return Err(format!("line {line}: DUP nesting is too deep"));
        }
        let p = part.trim();
        // `$` is where this value is about to go.
        let here;
        let ctx = if p.contains('$') {
            let mut consts = ctx.consts.clone();
            consts.insert("$".to_owned(), data.len() as i64);
            here = ExprCtx {
                consts,
                data_labels: ctx.data_labels.clone(),
            };
            &here
        } else {
            ctx
        };
        if p == "?" || p.is_empty() {
            data.resize(data.len() + unit, 0);
            return Ok(());
        }
        if let Some(pos) = find_dup(p) {
            let count = eval_expr(p[..pos].trim(), ctx, line)?;
            if count < 0 || count > 8192 {
                return Err(format!("line {line}: invalid DUP count {count}"));
            }
            let inside = p[pos + 3..].trim();
            let values = inside
                .strip_prefix('(')
                .and_then(|x| x.strip_suffix(')'))
                .ok_or_else(|| format!("line {line}: malformed DUP expression"))?;
            let inner = split_top(values, ',');
            for _ in 0..count {
                for value in &inner {
                    emit(value, unit, ctx, data, line, depth + 1)?;
                }
            }
            return Ok(());
        }
        if let Some((body, _)) = quoted_body(p) {
            let text = body.replace("''", "'").replace("\"\"", "\"");
            for ch in text.chars() {
                let byte = charset::encode(ch)
                    .ok_or_else(|| format!("line {line}: {}", unsupported(ch)))?;
                data.push(byte);
            }
            while unit > 1 && data.len() % unit != 0 {
                data.push(0);
            }
            return Ok(());
        }
        let value = eval_expr(p, ctx, line)? as u64;
        for byte in 0..unit {
            data.push((value >> (byte * 8)) as u8);
        }
        Ok(())
    }
    for part in parts {
        emit(&part, unit, ctx, data, line, 0)?;
    }
    Ok(())
}

fn find_dup(input: &str) -> Option<usize> {
    let upper = input.to_ascii_uppercase();
    upper.find("DUP").filter(|&p| {
        input[..p].chars().last().is_some_and(char::is_whitespace)
            && input[p + 3..]
                .chars()
                .next()
                .is_some_and(|c| c.is_whitespace() || c == '(')
    })
}

fn quoted_body(input: &str) -> Option<(&str, char)> {
    let q = input.chars().next()?;
    if (q != '\'' && q != '"') || input.chars().last() != Some(q) {
        return None;
    }
    Some((&input[q.len_utf8()..input.len() - q.len_utf8()], q))
}

fn extract_identifier_prefix(s: &str) -> Option<(&str, &str)> {
    let s = s.trim_start();
    let mut iter = s.char_indices();
    let (_, first) = iter.next()?;
    if !identifier_start(first) {
        return None;
    }
    for (i, c) in iter {
        if !(c.is_ascii_alphanumeric() || "_.$?".contains(c)) {
            return Some((&s[..i], s[i..].trim_start()));
        }
    }
    Some((s, ""))
}

fn starts_word<'a>(s: &'a str, word: &str) -> Option<&'a str> {
    if s.len() >= word.len()
        && s[..word.len()].eq_ignore_ascii_case(word)
        && s[word.len()..]
            .chars()
            .next()
            .is_none_or(char::is_whitespace)
    {
        Some(s[word.len()..].trim())
    } else {
        None
    }
}

fn first_words(text: &str) -> (&str, &str) {
    let mut words = text.split_whitespace();
    (words.next().unwrap_or(""), words.next().unwrap_or(""))
}

fn is_org(text: &str) -> bool {
    let first = first_words(text).0;
    first.eq_ignore_ascii_case("ORG") || first.eq_ignore_ascii_case(".ORG")
}

/// A variable or constant, which a flat program may write anywhere.
fn is_definition(text: &str) -> bool {
    let code = match text.split_once(':') {
        Some((label, rest)) if identifier(label.trim()) => rest,
        _ => text,
    };
    let (first, second) = first_words(code);
    let is = |word: &str, list: &[&str]| list.iter().any(|item| word.eq_ignore_ascii_case(item));
    is(first, &["DB", "DW", "DD"]) || is(second, &["DB", "DW", "DD", "EQU"]) || second.starts_with('=')
}

/// Lines for a flat program: every definition first, so code can name variables
/// written after it. `None` if the source isn't one: it needs `ORG` and no
/// `.DATA`, unless `one_segment` already says so.
fn flatten(lines: &[macros::SourceLine], one_segment: bool) -> Option<(Vec<macros::SourceLine>, usize)> {
    let has_data = lines.iter().any(|l| first_words(&l.text).0.eq_ignore_ascii_case(".DATA"));
    if !one_segment && (has_data || !lines.iter().any(|l| is_org(&l.text))) {
        return None;
    }
    let (mut data, mut code) = (Vec::new(), Vec::new());
    for l in lines {
        let first = first_words(&l.text).0;
        if first.eq_ignore_ascii_case("END") {
            break;
        }
        if is_org(&l.text) || first.starts_with('.') {
            continue;
        }
        let copy = macros::SourceLine { line: l.line, text: l.text.clone(), library: l.library };
        if is_definition(&l.text) {
            // `msg: db 1` names a variable, the same as `msg db 1`.
            let text = match copy.text.split_once(':') {
                Some((label, rest)) if identifier(label.trim()) => format!("{} {}", label.trim(), rest.trim()),
                _ => copy.text,
            };
            data.push(macros::SourceLine { line: l.line, text, library: l.library });
        } else {
            code.push(copy);
        }
    }
    let definitions = data.len();
    data.append(&mut code);
    Some((data, definitions))
}

/// Gives every instruction its machine code and address, and returns the size of
/// the whole. A branch's size depends on how far it goes, so this repeats until
/// none has to grow.
fn lay_out(instructions: &mut [Instruction]) -> usize {
    loop {
        let mut next = CODE_BASE;
        let mut addresses: Vec<u16> = instructions
            .iter_mut()
            .map(|ins| {
                ins.addr = next;
                next = next.wrapping_add(ins.size.into());
                ins.addr
            })
            .collect();
        // A label may sit after the last instruction.
        addresses.push(next);
        let mut grew = false;
        for ins in instructions.iter_mut() {
            let target = match ins.ops.first() {
                Some(Operand::Label { target, .. }) if BRANCHES.contains(&ins.op.as_str()) => {
                    addresses.get(*target as usize).copied()
                }
                _ => None,
            };
            ins.bytes = encode(ins, ins.addr, target);
            grew |= ins.bytes.len() > ins.size.into();
            ins.size = ins.size.max(ins.bytes.len() as u8);
        }
        if !grew {
            return usize::from(next.wrapping_sub(CODE_BASE));
        }
    }
}

pub fn assemble(source: &str) -> Program {
    assemble_with(source, None)
}

/// `loader` reads the files the program includes.
pub fn assemble_with(source: &str, loader: Option<&macros::Loader>) -> Program {
    // Variables of a flat program sit after its code, whose size isn't known
    // until it has been assembled once.
    let program = assemble_at(source, CODE_BASE as usize, loader);
    if program.flat && program.ok {
        assemble_at(source, CODE_BASE as usize + program.code_bytes, loader)
    } else {
        program
    }
}

fn assemble_at(source: &str, flat_data: usize, loader: Option<&macros::Loader>) -> Program {
    let mut errors = Vec::new();
    let mut instructions: Vec<Instruction> = Vec::new();
    let mut data = Vec::new();
    let mut data_labels = BTreeMap::new();
    let mut code_labels = BTreeMap::new();
    let mut consts = HashMap::new();
    let mut stack_size = 0x100usize;
    let mut section = "none";
    let mut ended = false;
    let (mut lines, origins) = macros::expand(source, loader, &mut errors);
    let mut definitions = 0;
    // `END label` says where the program starts.
    let start = lines.iter().find_map(|l| {
        let (first, second) = first_words(&l.text);
        (first.eq_ignore_ascii_case("END") && !second.is_empty())
            .then(|| (l.line, second.to_ascii_lowercase()))
    });
    let segments = segments::split(&lines, &mut errors);
    let full = segments.is_some();
    let mut parts = Vec::new();
    // The data segments already assembled, and where each one begins.
    let mut image: Vec<u8> = Vec::new();
    let mut bases: Vec<usize> = Vec::new();
    let mut data_names = Vec::new();
    // The data segment of each variable, and of each segment register.
    let mut homes: HashMap<String, usize> = HashMap::new();
    let mut assumed: [Option<String>; 4] = Default::default();
    let mut one_segment = false;
    if let Some(found) = segments {
        for name in &found.code {
            consts.insert(name.clone(), i64::from(CS_INIT));
        }
        for name in &found.stack {
            consts.insert(name.clone(), i64::from(SS_INIT));
        }
        let mut reserved = Vec::new();
        for line in &found.reserved {
            let (first, second) = first_words(&line.text);
            let is = |word: &str| ["DB", "DW", "DD"].iter().any(|kind| word.eq_ignore_ascii_case(kind));
            let (kind, named) = if is(first) { (first, false) } else { (second, true) };
            if !is(kind) {
                continue;
            }
            let mut rest = line.text.trim_start();
            for _ in 0..=usize::from(named) {
                rest = rest.split_once(char::is_whitespace).map_or("", |split| split.1).trim_start();
            }
            let ctx = ExprCtx { consts: consts.clone(), ..Default::default() };
            if let Err(error) = parse_data_values(rest, &kind.to_ascii_uppercase(), &ctx, &mut reserved, line.line) {
                let prefix = format!("line {}: ", line.line);
                errors.push(AsmError {
                    line: line.line,
                    message: error.strip_prefix(&prefix).unwrap_or(&error).to_string(),
                });
            }
        }
        if !reserved.is_empty() {
            stack_size = reserved.len().min(0xff00) & !1;
        }
        one_segment = found.flat;
        if one_segment {
            lines = found.lines.into_iter().map(|(_, line)| line).collect();
        } else {
            (parts, lines) = found.lines.into_iter().unzip();
            data_names = found.data;
        }
    }
    let flat = match flatten(&lines, one_segment) {
        Some((reordered, count)) => {
            lines = reordered;
            definitions = count;
            data.resize(flat_data.min(0xfff0), 0);
            true
        }
        None => false,
    };
    // The far procedure the program starts in, and the one being read.
    let entry = start.as_ref().map_or("main", |(_, name)| name.as_str()).to_owned();
    let mut far_entry = false;
    for (position, source_line) in lines.into_iter().enumerate() {
        if ended {
            break;
        }
        if flat {
            section = if position < definitions { "data" } else { "code" };
        }
        match parts.get(position) {
            Some(Part::Data(index)) => {
                section = "data";
                if *index == bases.len() {
                    // Each segment starts on a paragraph, and counts from 0.
                    image.append(&mut data);
                    image.resize(image.len().next_multiple_of(16), 0);
                    bases.push(image.len());
                    consts.insert(data_names[*index].clone(), DATA_SEG_VALUE + (image.len() / 16) as i64);
                }
            }
            Some(Part::Code) => section = "code",
            Some(Part::Loose) => section = "none",
            None => {}
        }
        let line_no = source_line.line;
        let library = source_line.library;
        let mut text = source_line.text;
        if text.is_empty() {
            continue;
        }
        let outcome: Result<()> = (|| {
            if let Some(rest) = starts_word(&text, "ASSUME") {
                for pair in split_top(rest, ',') {
                    let register = pair.split_once(':').and_then(|(register, name)| {
                        Some((segidx(&register.trim().to_ascii_uppercase())?, name.trim()))
                    });
                    let Some((register, name)) = register else {
                        return Err(format!("line {line_no}: ASSUME is written like DS:data"));
                    };
                    assumed[register as usize] = Some(name.to_ascii_lowercase());
                }
                return Ok(());
            }
            if segments::is_heading(&text) {
                return Ok(());
            }
            if text.starts_with('.') && is_org(&text) {
                text.remove(0);
            }
            if text.starts_with('.') {
                if let Some((directive, arg)) = extract_identifier_prefix(&text[1..]) {
                    let dir = directive.to_ascii_uppercase();
                    match dir.as_str() {
                        "MODEL" => {}
                        "STACK" if !arg.is_empty() => {
                            let value = parse_literal(arg).map(Ok).unwrap_or_else(|| {
                                eval_expr(
                                    arg,
                                    &ExprCtx {
                                        consts: consts.clone(),
                                        data_labels: data_labels.clone(),
                                    },
                                    line_no,
                                )
                            })?;
                            if value <= 0 || value > 0xff00 {
                                errors.push(AsmError {
                                    line: line_no,
                                    message: format!("invalid stack size '{arg}'"),
                                });
                            } else {
                                stack_size = (value as usize) & !1;
                            }
                        }
                        "DATA" | "DATA?" | "CONST" | "FARDATA" => section = "data",
                        "CODE" => section = "code",
                        "LIST" | "NOLIST" | "RADIX" | "8086" | "186" | "286" | "386" | "486"
                        | "STARTUP" | "EXIT" => {}
                        _ => errors.push(AsmError {
                            line: line_no,
                            message: format!("unsupported directive '.{directive}'"),
                        }),
                    }
                }
                return Ok(());
            }
            if let Some((name, after)) = extract_identifier_prefix(&text) {
                if let Some(rest) = after.strip_prefix(':') {
                    let low = name.to_ascii_lowercase();
                    if code_labels.contains_key(&low) || data_labels.contains_key(&low) {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!("duplicate label '{name}'"),
                        });
                    } else if section == "code" {
                        code_labels.insert(low, instructions.len());
                    } else {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!("label '{name}' outside .CODE section"),
                        });
                    }
                    text = rest.trim().to_string();
                    if text.is_empty() {
                        return Ok(());
                    }
                }
            }
            // In data, `$` is the next free offset: `len EQU $ - msg`.
            let ctx = || {
                let mut consts = consts.clone();
                if section == "data" {
                    consts.insert("$".to_owned(), data.len() as i64);
                }
                ExprCtx {
                    consts,
                    data_labels: data_labels.clone(),
                }
            };
            if let Some((name, rest)) = extract_identifier_prefix(&text) {
                if let Some(expr) = starts_word(rest, "EQU") {
                    if expr.is_empty() {
                        return Err(format!("line {line_no}: EQU needs an expression"));
                    }
                    let low = name.to_ascii_lowercase();
                    if consts.contains_key(&low) {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!("duplicate constant '{name}'"),
                        });
                    } else {
                        consts.insert(low, eval_expr(expr, &ctx(), line_no)?);
                    }
                    return Ok(());
                }
                if let Some(expr) = rest.strip_prefix('=').map(str::trim) {
                    if !expr.starts_with('=') && !expr.is_empty() {
                        consts.insert(name.to_ascii_lowercase(), eval_expr(expr, &ctx(), line_no)?);
                        return Ok(());
                    }
                }
            }
            if let Some((name, rest)) = extract_identifier_prefix(&text) {
                if let Some(kind) = starts_word(rest, "PROC") {
                    if name.eq_ignore_ascii_case(&entry) {
                        far_entry = kind.eq_ignore_ascii_case("FAR");
                    }
                    if section != "code" {
                        errors.push(AsmError {
                            line: line_no,
                            message: "PROC outside .CODE section".into(),
                        });
                    }
                    code_labels
                        .entry(name.to_ascii_lowercase())
                        .or_insert(instructions.len());
                    return Ok(());
                }
                if rest.eq_ignore_ascii_case("ENDP") {
                    far_entry &= !name.eq_ignore_ascii_case(&entry);
                    return Ok(());
                }
            }
            if text.eq_ignore_ascii_case("ENDP") {
                return Ok(());
            }
            if text.eq_ignore_ascii_case("END") || starts_word(&text, "END").is_some() {
                ended = true;
                return Ok(());
            }
            if let Some(arg) = starts_word(&text, "ORG") {
                // Outside .DATA it only says where the code would load.
                if section == "data" {
                    let value = eval_expr(arg, &ctx(), line_no)?;
                    if value < 0 || value > 0xfff0 {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!("invalid ORG offset {value}"),
                        });
                    } else {
                        data.resize(data.len().max(value as usize), 0);
                    }
                }
                return Ok(());
            }
            if section == "data" {
                let (label, data_type, rest) =
                    if let Some((first, after)) = extract_identifier_prefix(&text) {
                        if let Some((typ, values)) = extract_identifier_prefix(after) {
                            let ty = typ.to_ascii_uppercase();
                            if ["DB", "DW", "DD"].contains(&ty.as_str()) {
                                (Some(first.to_string()), ty, values)
                            } else {
                                (None, String::new(), "")
                            }
                        } else {
                            (None, String::new(), "")
                        }
                    } else {
                        (None, String::new(), "")
                    };
                let (label, data_type, rest) = if !data_type.is_empty() {
                    (label, data_type, rest)
                } else if let Some((typ, values)) = extract_identifier_prefix(&text) {
                    let ty = typ.to_ascii_uppercase();
                    if ["DB", "DW", "DD"].contains(&ty.as_str()) {
                        (None, ty, values)
                    } else {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!(
                                "expected a data definition (DB/DW/DD) inside .DATA — '{text}'"
                            ),
                        });
                        return Ok(());
                    }
                } else {
                    errors.push(AsmError {
                        line: line_no,
                        message: format!(
                            "expected a data definition (DB/DW/DD) inside .DATA — '{text}'"
                        ),
                    });
                    return Ok(());
                };
                let start = data.len();
                parse_data_values(rest, &data_type, &ctx(), &mut data, line_no)?;
                if let Some(label) = label {
                    let low = label.to_ascii_lowercase();
                    if data_labels.contains_key(&low) || consts.contains_key(&low) {
                        errors.push(AsmError {
                            line: line_no,
                            message: format!("duplicate data label '{label}'"),
                        });
                    } else {
                        if let Some(index) = bases.len().checked_sub(1) {
                            homes.insert(low.clone(), index);
                        }
                        data_labels.insert(
                            low,
                            DataLabel {
                                offset: start,
                                size: data.len() - start,
                                data_type,
                            },
                        );
                    }
                }
                return Ok(());
            }
            if section == "code" {
                let (first, rest) = extract_identifier_prefix(&text)
                    .ok_or_else(|| format!("line {line_no}: unknown instruction"))?;
                let mut op = first.to_ascii_uppercase();
                let mut rest = rest.to_string();
                let mut rep = None;
                if ["REP", "REPE", "REPZ", "REPNE", "REPNZ"].contains(&op.as_str()) {
                    rep = Some(
                        if op.starts_with("REPN") {
                            "REPNE"
                        } else if op == "REP" {
                            "REP"
                        } else {
                            "REPE"
                        }
                        .to_string(),
                    );
                    let (next, remain) = extract_identifier_prefix(&rest).ok_or_else(|| {
                        format!("line {line_no}: {op} needs a string instruction (e.g. {op} MOVSB)")
                    })?;
                    op = next.to_ascii_uppercase();
                    rest = remain.to_string();
                }
                if !MNEMONICS.contains(&op.as_str()) {
                    errors.push(AsmError {
                        line: line_no,
                        message: match op.as_str() {
                            "PRINT" | "PRINTN" | "PUTC" | "GOTOXY" | "CURSOROFF" | "CURSORON" => {
                                format!("unknown instruction '{op}': add include 'asm8086.inc' at the top")
                            }
                            _ if op.starts_with("DEFINE_") => {
                                format!("unknown instruction '{op}': add include 'asm8086.inc' at the top")
                            }
                            _ => format!("unknown instruction '{op}'"),
                        },
                    });
                    return Ok(());
                }
                let mut ops = Vec::new();
                if !rest.trim().is_empty() {
                    for part in split_top(&rest, ',') {
                        ops.push(parse_operand(&part, &ctx(), line_no)?);
                    }
                }
                // `ASSUME ES:extra` reaches its variables through ES.
                for operand in &mut ops {
                    if let Operand::Mem { seg: seg @ None, name: Some(name), .. } = operand
                        && let Some(&home) = homes.get(&name.to_ascii_lowercase())
                    {
                        let holds = |register: usize| assumed[register].as_deref() == Some(data_names[home].as_str());
                        if !holds(3) {
                            *seg = [0u8, 1, 2].into_iter().find(|&register| holds(register as usize));
                        }
                    }
                }
                // DOS programs leave by returning from a far procedure.
                if far_entry && op == "RET" {
                    op = "RETF".into();
                }
                let jumps_here = |operand: &Operand| matches!(operand, Operand::Label { name, .. } if name == "$");
                if (op != "JMP" || ops.len() != 1) && ops.iter().any(jumps_here) {
                    return Err(format!("line {line_no}: in code, $ only works as JMP $"));
                }
                instructions.push(Instruction {
                    op,
                    rep,
                    ops,
                    line: line_no,
                    addr: 0,
                    size: 0,
                    bytes: Vec::new(),
                    raw: text.clone(),
                    library,
                });
                return Ok(());
            }
            errors.push(AsmError {
                line: line_no,
                message: format!("statement outside .DATA / .CODE section — '{text}'"),
            });
            Ok(())
        })();
        if let Err(error) = outcome {
            let message = error
                .strip_prefix(&format!("line {line_no}: "))
                .unwrap_or(&error)
                .to_string();
            errors.push(AsmError {
                line: line_no,
                message,
            });
        }
    }

    // From here on, variables are placed from the start of the first segment.
    for (name, home) in &homes {
        if let Some(label) = data_labels.get_mut(name) {
            label.offset += bases[*home];
        }
    }
    if !bases.is_empty() {
        image.append(&mut data);
        data = image;
    }
    if full
        && let Some((line, name)) = &start
        && !code_labels.contains_key(name)
    {
        errors.push(AsmError {
            line: *line,
            message: format!("END names '{name}', which is not a label in the code"),
        });
    }

    if errors.is_empty() {
        for (index, ins) in instructions.iter_mut().enumerate() {
            if !BRANCHES.contains(&ins.op.as_str()) || ins.op == "RET" || ins.op == "RETF" {
                continue;
            }
            let Some(op0) = ins.ops.first_mut() else {
                errors.push(AsmError {
                    line: ins.line,
                    message: format!("{} needs a target label", ins.op),
                });
                continue;
            };
            match op0 {
                // `JMP $` stays where it is.
                Operand::Label { name, target } if name == "$" => *target = index as isize,
                Operand::Label { name, target } => {
                    if let Some(value) = code_labels.get(&name.to_ascii_lowercase()) {
                        *target = *value as isize;
                    } else {
                        errors.push(AsmError {
                            line: ins.line,
                            message: match name.as_str() {
                                "PRINT_STRING" | "PTHIS" | "GET_STRING" | "CLEAR_SCREEN" | "SCAN_NUM"
                                | "PRINT_NUM" | "PRINT_NUM_UNS" => format!(
                                    "unknown label '{name}': it needs include 'asm8086.inc' and DEFINE_{name} before END"
                                ),
                                _ => format!("unknown label '{name}'"),
                            },
                        });
                    }
                }
                Operand::Mem { .. } if ins.op == "JMP" => {}
                _ => errors.push(AsmError {
                    line: ins.line,
                    message: format!("{} target must be a label", ins.op),
                }),
            }
        }
    }
    let code_bytes = lay_out(&mut instructions);
    // Lines of included files are reported at the program's INCLUDE line.
    for error in &mut errors {
        if let Some(origin) = error.line.checked_sub(macros::INCLUDED).and_then(|i| origins.get(i)) {
            error.message = format!("{} line {}: {}", origin.file, origin.line, error.message);
            error.line = origin.at;
        }
    }
    for ins in &mut instructions {
        if let Some(origin) = ins.line.checked_sub(macros::INCLUDED).and_then(|i| origins.get(i)) {
            ins.line = origin.at;
        }
    }
    let mut label_list: Vec<Label> = data_labels
        .iter()
        .map(|(name, label)| Label {
            name: name.to_ascii_uppercase(),
            offset: label.offset,
        })
        .collect();
    label_list.sort_by_key(|label| label.offset);
    // A flat program starts at the top, wherever its labels are, unless `END`
    // names one.
    let entry_index = match &start {
        Some((_, name)) if code_labels.contains_key(name) => code_labels[name],
        _ if flat => 0,
        _ => code_labels.get("main").copied().unwrap_or(0),
    };
    Program {
        ok: errors.is_empty(),
        errors,
        instructions,
        data,
        data_labels,
        code_labels,
        label_list,
        stack_size,
        entry_index,
        code_bytes,
        flat,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_segments_place_their_variables() {
        let program = assemble(
            "#make_EXE#\nTITLE demo\nname \"demo\"\ndata segment\nmsg db 'Hi$'\nends\nextra segment\nother db 7\ncopy db 3 dup(?)\nextra ends\nstack segment\ndw 128 dup(0)\nends\ncode segment\nassume cs:code, ds:data, es:extra\nhelp: ret\nstart: mov ax, data\nmov bx, extra\nmov cx, stack\nlea di, copy\nmov al, other\nmov ah, msg\nends\nend start",
        );
        assert!(program.ok, "{:?}", program.errors);
        assert!(!program.flat);
        assert_eq!((program.stack_size, program.entry_index), (256, 1));
        // The second segment starts on the next paragraph and counts from 0.
        assert_eq!((program.data[16], program.data_labels["other"].offset), (7, 16));
        let imm = |at: usize| match program.instructions[at].ops[1] {
            Operand::Imm { value } => value,
            _ => panic!("not a number"),
        };
        assert_eq!((imm(1), imm(2), imm(3)), (0x800, 0x801, 0x900));
        assert!(matches!(program.instructions[4].ops[1], Operand::Mem { disp: 1, seg: Some(0), .. }));
        assert!(matches!(program.instructions[5].ops[1], Operand::Mem { disp: 0, seg: Some(0), .. }));
        assert!(matches!(program.instructions[6].ops[1], Operand::Mem { disp: 0, seg: None, .. }));
    }

    #[test]
    fn one_segment_is_a_com_program_and_a_far_main_returns_far() {
        let com = assemble(
            "code segment\nassume cs:code, ds:code\norg 100h\nstart: jmp go\nmsg db 'x'\ngo: mov dl, msg\nret\ncode ends\nend start",
        );
        assert!(com.ok && com.flat, "{:?}", com.errors);
        let far = assemble(
            "cs1 segment\nassume cs:cs1, ds:ds1\nmain proc far\npush ds\nmov ax, 0\npush ax\ncall sub1\nret\nmain endp\nsub1 proc near\nret\nsub1 endp\ncs1 ends\nds1 segment\nn dw 5\nds1 ends\nend main",
        );
        assert!(far.ok, "{:?}", far.errors);
        let ops: Vec<&str> = far.instructions.iter().map(|ins| ins.op.as_str()).collect();
        assert_eq!(ops, ["PUSH", "MOV", "PUSH", "CALL", "RETF", "RET"]);
    }

    #[test]
    fn segment_mistakes_are_reported_on_their_lines() {
        for (source, line, message) in [
            ("a segment\nx db 1\nb ends\nend", 3, "closes the segment 'a'"),
            ("code segment\nmov ax, 1\nend", 1, "has no ENDS"),
            ("code segment\nmov ax, 1\nends\nends\nend", 4, "ENDS without a SEGMENT"),
            ("code segment\nmov ax, 1\nends\nend begin", 4, "not a label"),
            ("x db 1\ncode segment\nret\nends\nend", 1, "outside every segment"),
        ] {
            let program = assemble(source);
            assert!(!program.ok, "{source}");
            assert_eq!(program.errors[0].line, line, "{source}");
            assert!(program.errors[0].message.contains(message), "{:?}", program.errors);
        }
    }

    #[test]
    fn dollar_is_the_current_data_offset() {
        let program = assemble(
            ".DATA\nmsg DB 'Hello'\nlen EQU $ - msg\nn DB $ - msg\nhere DW $, $\ncopy DB len DUP(?)\nsize = $ - msg\n.CODE\nmain: MOV CX, len\nMOV DX, size\nJMP $\nEND main",
        );
        assert!(program.ok, "{:?}", program.errors);
        // len = 5; `n` sits at 5 and each word of `here` holds its own offset.
        assert_eq!(&program.data[5..10], &[5, 6, 0, 8, 0]);
        assert_eq!(program.data.len(), 15);
        assert!(matches!(program.instructions[0].ops[1], Operand::Imm { value: 5 }));
        assert!(matches!(program.instructions[1].ops[1], Operand::Imm { value: 15 }));
        assert!(matches!(program.instructions[2].ops[0], Operand::Label { target: 2, .. }));
    }

    #[test]
    fn dollar_works_without_segments_and_is_refused_elsewhere_in_code() {
        let flat = assemble("ORG 100h\nMOV CX, len\nRET\nmsg DB 'abc'\nlen EQU $ - msg");
        assert!(flat.ok, "{:?}", flat.errors);
        assert!(matches!(flat.instructions[0].ops[1], Operand::Imm { value: 3 }));
        for source in [".CODE\nMOV AX, $", ".CODE\nJNZ $", ".CODE\nMOV AX, $ + 2"] {
            assert!(!assemble(source).ok, "{source}");
        }
    }

    #[test]
    fn assembles_sections_data_operands_and_forward_branch() {
        let program = assemble(
            ".MODEL SMALL\n.STACK 100h\n.DATA\nmsg DB 'Hi',0\nnums DW 2 DUP(1234h, ?)\n.CODE\nmain:\n  MOV AX, nums\n  REP MOVSB\n  JNZ done\ndone: HLT\nEND main",
        );
        assert!(program.ok, "{:?}", program.errors);
        assert_eq!(
            program.data,
            [b'H', b'i', 0, 0x34, 0x12, 0, 0, 0x34, 0x12, 0, 0]
        );
        assert_eq!(program.data_labels["nums"].offset, 3);
        assert_eq!(
            program.instructions[2].ops[0],
            Operand::Label {
                name: "DONE".into(),
                target: 3
            }
        );
        assert_eq!(program.entry_index, 0);
        assert!(program.code_bytes > 0);
    }

    #[test]
    fn assembles_expressions_org_and_duplicate_initializers() {
        let program = assemble(
            ".DATA\nORG 2\nN EQU 2+3*4\nx DB N DUP(1), 'z'\n.CODE\nmain: MOV AL, x[SI+2]\nEND",
        );
        assert!(program.ok, "{:?}", program.errors);
        assert_eq!(&program.data[..2], &[0, 0]);
        assert_eq!(program.data.len(), 17);
        assert_eq!(program.data_labels["x"].size, 15);
    }

    #[test]
    fn reports_line_numbered_errors_and_unknown_targets() {
        let program = assemble(".DATA\nx DB MISSING\n.CODE\nJMP nowhere");
        assert!(!program.ok);
        assert_eq!(program.errors[0].line, 2);
        assert!(
            program.errors[0]
                .message
                .contains("unknown symbol 'MISSING'")
        );
        let branch = assemble(".CODE\nJMP nowhere");
        assert!(!branch.ok);
        assert_eq!(branch.errors[0].line, 2);
        assert_eq!(branch.errors[0].message, "unknown label 'NOWHERE'");
    }

    #[test]
    fn parses_supported_literal_bases_and_character_literals() {
        assert_eq!(parse_literal("12"), Some(12));
        assert_eq!(parse_literal("0ffh"), Some(255));
        assert_eq!(parse_literal("101b"), Some(5));
        assert_eq!(parse_literal("17q"), Some(15));
        assert_eq!(parse_literal("'A'"), Some(65));
    }
}
