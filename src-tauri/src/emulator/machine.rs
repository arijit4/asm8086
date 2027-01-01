use crate::emulator::alu::AluOp;
use serde::Serialize;
use std::time::{Duration, Instant};

use super::charset;
use super::{
    assembler::{AsmError, Program, assemble_with},
    macros::Loader,
    cpu::{BusAccess, CPU, CpuError, InputKind, IoBridge, NeedInput},
};

const HISTORY_LIMIT: usize = 4000;
const HISTORY_MAX_SPEED: u32 = 25_000;
const MAX_SCREEN_ROWS: usize = 2000;
/// Bytes the 8086 prefetches.
const QUEUE_BYTES: usize = 6;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Idle,
    Running,
    Paused,
    Waiting,
    Halted,
    Error,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Waiting {
    Char,
    Line,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScreenSnapshot {
    pub rows: Vec<String>,
    pub sys: Vec<bool>,
    pub row: usize,
    pub col: usize,
    pub rev: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DataLabelView {
    pub name: String,
    pub offset: usize,
    /// Bytes declared, and by which directive.
    pub size: usize,
    #[serde(rename = "type")]
    pub data_type: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct QueuedInstruction {
    pub op: String,
    pub bytes: usize,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub status: Status,
    pub regs: Vec<u16>,
    pub segs: Vec<u16>,
    pub flags: u16,
    pub ip_idx: isize,
    pub ip_addr: u16,
    pub exec_line: Option<usize>,
    pub current: String,
    pub cycles: u64,
    pub code_bytes: usize,
    pub data_bytes: usize,
    pub data_labels: Vec<DataLabelView>,
    /// Bytes written by the latest step or batch of instructions.
    pub writes: Vec<usize>,
    pub last_write: Option<usize>,
    pub data_seg: u16,
    /// Offset in SS just past the stack as the program declared it.
    pub stack_top: u32,
    pub alu: Option<AluOp>,
    pub bus: Option<BusAccess>,
    pub queue: Vec<u8>,
    pub screen_rev: u64,
    pub errors: Vec<AsmError>,
    pub dirty: bool,
    pub waiting: Option<Waiting>,
    pub message: String,
    pub can_step_back: bool,
    pub history_depth: usize,
    /// the assembled program reads or writes the console
    pub uses_console: bool,
    pub screen: ScreenSnapshot,
    pub trace_session: u64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceEntry {
    pub cycle: u64,
    pub line: Option<usize>,
    pub instruction: String,
    pub regs: Vec<u16>,
    pub segs: Vec<u16>,
    pub flags: u16,
    pub ip_addr: u16,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TraceBatch {
    pub session: u64,
    pub revision: u64,
    pub initial: TraceEntry,
    pub cursor: usize,
    pub total: usize,
    pub entries: Vec<TraceEntry>,
}

#[derive(Clone, Debug)]
struct Screen {
    rows: Vec<String>,
    sys: Vec<bool>,
    row: usize,
    col: usize,
    rev: u64,
}

impl Default for Screen {
    fn default() -> Self {
        Self {
            rows: vec![String::new()],
            sys: vec![false],
            row: 0,
            col: 0,
            rev: 0,
        }
    }
}

impl Screen {
    fn reset(&mut self) {
        self.rows = vec![String::new()];
        self.sys = vec![false];
        self.row = 0;
        self.col = 0;
        self.rev += 1;
    }

    fn ensure(&mut self) {
        while self.row >= self.rows.len() {
            self.rows.push(String::new());
            self.sys.push(false);
        }
        if self.rows.len() > MAX_SCREEN_ROWS {
            let cut = self.rows.len() - MAX_SCREEN_ROWS;
            self.rows.drain(0..cut);
            self.sys.drain(0..cut);
            self.row = self.row.saturating_sub(cut);
        }
    }

    fn put_char(&mut self, code: u8) {
        match code {
            13 => self.col = 0,
            10 => {
                self.row += 1;
                self.ensure();
            }
            8 => self.col = self.col.saturating_sub(1),
            9 => self.col = (self.col + 8) & !7,
            7 => {}
            value => {
                self.ensure();
                let line = &mut self.rows[self.row];
                let mut chars: Vec<char> = line.chars().collect();
                if self.col > chars.len() {
                    chars.resize(self.col, ' ');
                }
                let ch = charset::glyph(value);
                if self.col < chars.len() {
                    chars[self.col] = ch;
                } else {
                    chars.push(ch);
                }
                *line = chars.into_iter().collect();
                self.col += 1;
            }
        }
        self.rev += 1;
    }

    fn write_string(&mut self, value: &str) {
        for ch in value.chars() {
            self.put_char(ch as u32 as u8);
        }
    }

    fn system(&mut self, message: &str) {
        self.ensure();
        if !self.rows[self.row].is_empty() || self.col > 0 {
            self.row += 1;
            self.col = 0;
            self.ensure();
        }
        self.rows[self.row] = message.to_owned();
        self.sys[self.row] = true;
        self.row += 1;
        self.col = 0;
        self.ensure();
        self.rev += 1;
    }

    fn snapshot(&self) -> ScreenSnapshot {
        ScreenSnapshot {
            rows: self.rows.clone(),
            sys: self.sys.clone(),
            row: self.row,
            col: self.col,
            rev: self.rev,
        }
    }
}

struct MachineIo<'a> {
    screen: &'a mut Screen,
    input: &'a mut Vec<u8>,
}

impl IoBridge for MachineIo<'_> {
    fn write_char(&mut self, code: u8) {
        self.screen.put_char(code);
    }

    fn write_string(&mut self, value: &str) {
        self.screen.write_string(value);
    }

    fn input_available(&self) -> bool {
        !self.input.is_empty()
    }

    fn read_char(&mut self) -> u8 {
        if self.input.is_empty() {
            0
        } else {
            self.input.remove(0)
        }
    }

    fn peek_char(&self) -> i16 {
        self.input.first().copied().map(i16::from).unwrap_or(-1)
    }

    fn clear_input(&mut self) {
        self.input.clear();
    }

    fn set_cursor(&mut self, row: usize, col: usize) {
        self.screen.row = row.min(200);
        self.screen.col = col;
        self.screen.rev += 1;
    }

    fn get_cursor(&self) -> (usize, usize) {
        (self.screen.row, self.screen.col)
    }

    fn clear_screen(&mut self) {
        self.screen.reset();
    }

    fn system_message(&mut self, message: &str) {
        self.screen.system(message);
    }
}

#[derive(Clone)]
struct HistoryEntry {
    regs: [u16; 8],
    segs: [u16; 4],
    flags: u16,
    ip: usize,
    cycles: u64,
    halted: bool,
    line_ready: bool,
    alu: Option<AluOp>,
    bus: Option<BusAccess>,
    undo: Vec<usize>,
    input: Vec<u8>,
    screen: Option<Screen>,
}

pub struct Machine {
    cpu: CPU,
    screen: Screen,
    status: Status,
    program: Option<Program>,
    errors: Vec<AsmError>,
    source: String,
    assembled_source: String,
    /// reads the files the program includes
    includes: Option<Box<Loader>>,
    speed: u32,
    message: String,
    history: Vec<HistoryEntry>,
    trace_session: u64,
    trace_revision: u64,
    trace_initial: TraceEntry,
    trace_entries: Vec<TraceEntry>,
    input: Vec<u8>,
    waiting: Option<Waiting>,
    status_before_wait: Status,
    pending_input: Option<NeedInput>,
    line_buffer: Vec<u8>,
}

impl Default for Machine {
    fn default() -> Self {
        Self::new()
    }
}

impl Machine {
    pub fn new() -> Self {
        Self {
            cpu: CPU::new(),
            screen: Screen::default(),
            status: Status::Idle,
            program: None,
            errors: Vec::new(),
            source: String::new(),
            assembled_source: String::new(),
            includes: None,
            speed: 2000,
            message: "ready".to_owned(),
            history: Vec::new(),
            trace_session: 0,
            trace_revision: 0,
            trace_initial: TraceEntry {
                cycle: 0,
                line: None,
                instruction: "Initial state".to_owned(),
                regs: vec![0; 8],
                segs: vec![0; 4],
                flags: 2,
                ip_addr: 0x100,
            },
            trace_entries: Vec::new(),
            input: Vec::new(),
            waiting: None,
            status_before_wait: Status::Paused,
            pending_input: None,
            line_buffer: Vec::new(),
        }
    }

    pub fn set_includes(&mut self, includes: Option<Box<Loader>>) {
        self.includes = includes;
    }

    pub fn assemble(&mut self, source: &str) -> Snapshot {
        self.trace_session = self.trace_session.wrapping_add(1);
        self.trace_revision = 0;
        self.trace_entries.clear();
        self.trace_initial = self.trace_entry(None, "Initial state".to_owned());
        self.source = source.to_owned();
        self.status = Status::Idle;
        self.waiting = None;
        self.pending_input = None;
        self.input.clear();
        self.line_buffer.clear();
        self.history.clear();
        self.screen.reset();

        let program = assemble_with(source, self.includes.as_deref());
        self.errors = program.errors.clone();
        self.assembled_source = self.source.clone();
        if !program.ok {
            self.program = None;
            self.status = Status::Error;
            self.message = format!(
                "{} assembly error{}",
                self.errors.len(),
                if self.errors.len() == 1 { "" } else { "s" }
            );
            self.screen.system(&format!(
                "[asm8086] assembly failed with {} error(s) — see the editor panel",
                self.errors.len()
            ));
            return self.snapshot();
        }

        self.cpu.reset(&program);
        self.message = format!(
            "assembled — {} code bytes, {} data bytes",
            program.code_bytes,
            program.data_bytes()
        );
        self.screen.system(&format!(
            "[asm8086] assembled ok — code {}B / data {}B / stack {:X}H",
            program.code_bytes,
            program.data_bytes(),
            program.stack_size
        ));
        self.screen.system(&format!(
            "[asm8086] entry CS:{:X} — press Run or Step",
            program.instructions.get(program.entry_index).map_or(0x100, |ins| ins.addr)
        ));
        self.program = Some(program);
        self.trace_initial = self.trace_entry(None, "Initial state".to_owned());
        self.snapshot()
    }

    pub fn run(&mut self) -> Snapshot {
        if self.status == Status::Running {
            return self.snapshot();
        }
        if self.status == Status::Halted
            || self.status == Status::Error
            || self.program.is_none()
            || self.dirty()
        {
            let source = self.source.clone();
            self.assemble(&source);
            if self.status == Status::Error {
                return self.snapshot();
            }
        }
        if self.status == Status::Waiting {
            return self.snapshot();
        }
        self.status = Status::Running;
        self.message = "running".to_owned();
        self.snapshot()
    }

    pub fn pause(&mut self) -> Snapshot {
        if self.status == Status::Running {
            self.status = Status::Paused;
            self.message = format!("paused after {} instructions", self.cpu.cycles);
        }
        self.snapshot()
    }

    pub fn step(&mut self) -> Snapshot {
        if self.status == Status::Running || self.status == Status::Waiting {
            return self.snapshot();
        }
        if self.status == Status::Halted
            || self.status == Status::Error
            || self.program.is_none()
            || self.dirty()
        {
            let source = self.source.clone();
            self.assemble(&source);
            if self.status == Status::Error {
                return self.snapshot();
            }
        }
        self.cpu.writes.clear();
        self.exec_one(false);
        // A library helper is one step: carry on until back in the program, or
        // until it stops to wait for the keyboard.
        let deadline = Instant::now() + Duration::from_millis(200);
        while self.status == Status::Paused && self.in_library() && Instant::now() < deadline {
            self.exec_one(false);
        }
        self.snapshot()
    }

    pub fn step_back(&mut self) -> Snapshot {
        if self.status == Status::Running {
            self.status = Status::Paused;
        }
        if self.history.is_empty() {
            self.message = "nothing to step back to".to_owned();
            return self.snapshot();
        }
        self.cpu.writes.clear();
        // Back over a whole library helper, as `step` went over it.
        while self.undo_one() && self.in_library() {}
        self.snapshot()
    }

    /// Whether the next instruction belongs to a library helper.
    fn in_library(&self) -> bool {
        self.program
            .as_ref()
            .and_then(|program| program.instructions.get(self.cpu.ip))
            .is_some_and(|instruction| instruction.library)
    }

    /// Takes back the last instruction; `false` if there is none.
    fn undo_one(&mut self) -> bool {
        let Some(entry) = self.history.pop() else {
            return false;
        };
        for pair in entry.undo.chunks_exact(2).rev() {
            self.cpu.mem[pair[0] & 0xfffff] = pair[1] as u8;
            if self.cpu.writes.len() < 4096 {
                self.cpu.writes.push(pair[0]);
            }
            self.cpu.last_write = Some(pair[0]);
        }
        self.cpu.r = entry.regs;
        self.cpu.s = entry.segs;
        self.cpu.f = entry.flags;
        self.cpu.ip = entry.ip;
        self.cpu.cycles = entry.cycles;
        self.cpu.halted = entry.halted;
        self.cpu.line_ready = entry.line_ready;
        self.cpu.alu = entry.alu;
        self.cpu.bus.set(entry.bus);
        self.input = entry.input;
        if let Some(screen) = entry.screen {
            self.screen = screen;
            self.screen.rev += 1;
        }
        self.waiting = None;
        self.pending_input = None;
        self.status = Status::Paused;
        self.trace_entries
            .retain(|trace_entry| trace_entry.cycle <= self.cpu.cycles);
        self.trace_revision = self.trace_revision.wrapping_add(1);
        self.message = format!("stepped back — {} instructions executed", self.cpu.cycles);
        true
    }

    pub fn tick(&mut self, quota: usize) -> Snapshot {
        if self.status != Status::Running {
            return self.snapshot();
        }
        self.cpu.writes.clear();
        let deadline = Instant::now() + Duration::from_millis(11);
        // Library helpers are free: they run at full speed whatever is chosen.
        let mut left = quota.min(100_000);
        while left > 0 || self.in_library() {
            if !self.in_library() {
                left -= 1;
            }
            self.exec_one(true);
            if self.status != Status::Running || Instant::now() >= deadline {
                break;
            }
        }
        self.snapshot()
    }

    pub fn key(&mut self, code: u8) -> Snapshot {
        if self.waiting == Some(Waiting::Line) {
            if let Some(pending) = self.pending_input.clone() {
                let max = pending.max.max(1);
                if code == 13 {
                    let base = pending.seg_addr;
                    self.cpu.writes.clear();
                    self.cpu.wr8(base + 1, self.line_buffer.len() as u8);
                    for (index, value) in self.line_buffer.iter().copied().enumerate() {
                        self.cpu.wr8(base + 2 + index, value);
                    }
                    self.cpu.wr8(base + 2 + self.line_buffer.len(), 13);
                    self.cpu.line_ready = true;
                    self.screen.put_char(10);
                    self.finish_waiting();
                } else if code == 8 {
                    if self.line_buffer.pop().is_some() {
                        self.screen.put_char(8);
                        self.screen.put_char(32);
                        self.screen.put_char(8);
                    }
                } else if code >= 32 && self.line_buffer.len() < max.saturating_sub(1).max(1) {
                    self.line_buffer.push(code);
                    self.screen.put_char(code);
                }
            }
            return self.snapshot();
        }
        if self.waiting == Some(Waiting::Char) {
            self.input.push(code);
            if self.input.len() > 31 {
                self.input.remove(0);
            }
            self.finish_waiting();
            return self.snapshot();
        }
        if self.input.len() < 32 {
            self.input.push(code);
        }
        self.snapshot()
    }

    pub fn clear_screen(&mut self) -> Snapshot {
        self.screen.reset();
        self.snapshot()
    }

    pub fn set_speed(&mut self, speed: u32) {
        self.speed = speed;
        if speed > HISTORY_MAX_SPEED {
            self.history.clear();
        }
    }

    pub fn memory_read(&self, address: usize, length: usize) -> Vec<u8> {
        let count = length.min(4096);
        let base = address & 0xfffff;
        (0..count)
            .map(|offset| self.cpu.mem[(base + offset) & 0xfffff])
            .collect()
    }

    pub fn trace_since(&self, session: u64, revision: u64, cursor: usize) -> TraceBatch {
        let reset = session != self.trace_session
            || revision != self.trace_revision
            || cursor > self.trace_entries.len();
        let start = if reset { 0 } else { cursor };
        TraceBatch {
            session: self.trace_session,
            revision: self.trace_revision,
            initial: self.trace_initial.clone(),
            cursor: self.trace_entries.len(),
            total: self.trace_entries.len(),
            entries: self.trace_entries[start..].to_vec(),
        }
    }

    pub fn snapshot(&mut self) -> Snapshot {
        let instructions = self
            .program
            .as_ref()
            .map(|program| program.instructions.as_slice())
            .unwrap_or(&[]);
        let instruction_index = if instructions.is_empty() {
            -1
        } else {
            self.cpu.ip.min(instructions.len() - 1) as isize
        };
        let instruction =
            (instruction_index >= 0).then(|| &instructions[instruction_index as usize]);
        let (code_bytes, data_bytes, data_labels) = self
            .program
            .as_ref()
            .map(|program| {
                let mut labels: Vec<DataLabelView> = program
                    .data_labels
                    .iter()
                    .map(|(name, label)| DataLabelView {
                        name: name.to_uppercase(),
                        offset: label.offset,
                        size: label.size,
                        data_type: label.data_type.clone(),
                    })
                    .collect();
                labels.sort_by_key(|label| label.offset);
                (program.code_bytes, program.data_bytes(), labels)
            })
            .unwrap_or((0, 0, Vec::new()));

        Snapshot {
            status: self.status,
            regs: self.cpu.r.to_vec(),
            segs: self.cpu.s.to_vec(),
            flags: self.cpu.f,
            ip_idx: instruction_index,
            ip_addr: instruction.map(|ins| ins.addr).unwrap_or(0x100),
            exec_line: instruction.map(|ins| ins.line),
            current: instruction
                .map(|ins| ins.raw.clone())
                .unwrap_or_else(|| "—".to_owned()),
            cycles: self.cpu.cycles,
            code_bytes,
            data_bytes,
            data_labels,
            // Not drained: every window polls, and each needs to see them.
            writes: self.cpu.writes.clone(),
            last_write: self.cpu.last_write,
            data_seg: self.program.as_ref().map_or(super::assembler::DATA_SEG_VALUE as u16, Program::data_segment),
            stack_top: self
                .program
                .as_ref()
                .map_or(0x100, |program| if program.flat { 0x10000 } else { program.stack_size as u32 }),
            alu: self.cpu.alu.clone(),
            bus: self.cpu.bus.get(),
            queue: self.queue(),
            screen_rev: self.screen.rev,
            errors: self.errors.clone(),
            dirty: self.dirty(),
            waiting: self.waiting,
            message: self.message.clone(),
            can_step_back: !self.history.is_empty(),
            history_depth: self.history.len(),
            uses_console: self.program.as_ref().is_some_and(Program::uses_console),
            screen: self.screen.snapshot(),
            trace_session: self.trace_session,
        }
    }

    /// The bytes from CS:IP on, in address order as the 8086 prefetches them.
    fn queue(&self) -> Vec<u8> {
        let Some(program) = self.program.as_ref() else {
            return Vec::new();
        };
        program
            .instructions
            .iter()
            .skip(self.cpu.ip)
            .flat_map(|ins| ins.bytes.iter().copied())
            .take(QUEUE_BYTES)
            .collect()
    }

    fn trace_entry(&self, line: Option<usize>, instruction: String) -> TraceEntry {
        let ip_addr = self
            .program
            .as_ref()
            .and_then(|program| program.instructions.get(self.cpu.ip))
            .map(|instruction| instruction.addr)
            .unwrap_or(0x100);
        TraceEntry {
            cycle: self.cpu.cycles,
            line,
            instruction,
            regs: self.cpu.r.to_vec(),
            segs: self.cpu.s.to_vec(),
            flags: self.cpu.f,
            ip_addr,
        }
    }

    fn dirty(&self) -> bool {
        self.source != self.assembled_source
    }

    fn exec_one(&mut self, running: bool) {
        let executed = self
            .program
            .as_ref()
            .and_then(|program| program.instructions.get(self.cpu.ip))
            .map(|instruction| (instruction.line, instruction.raw.clone()));
        if self.speed <= HISTORY_MAX_SPEED {
            self.capture_history();
        } else {
            self.history.clear();
            self.cpu.recording = false;
        }

        let mut io = MachineIo {
            screen: &mut self.screen,
            input: &mut self.input,
        };
        match self.cpu.step(&mut io) {
            Ok(()) => {
                if let Some((line, instruction)) = executed {
                    self.trace_entries
                        .push(self.trace_entry(Some(line), instruction));
                }
                self.cpu.recording = false;
                if let Some(entry) = self.history.last_mut() {
                    entry.undo = std::mem::take(&mut self.cpu.undo_log);
                }
                if self.cpu.halted {
                    self.status = Status::Halted;
                    self.message = format!("halted after {} instructions", self.cpu.cycles);
                } else {
                    self.status = if running {
                        Status::Running
                    } else {
                        Status::Paused
                    };
                    self.message = if running {
                        "running".to_owned()
                    } else {
                        "paused — stepping".to_owned()
                    };
                }
            }
            Err(CpuError::NeedInput(need)) => {
                self.cpu.recording = false;
                self.history.pop();
                self.handle_need_input(need, running);
            }
            Err(CpuError::Fault(message)) => {
                self.cpu.recording = false;
                self.history.pop();
                self.status = Status::Error;
                self.message = message.clone();
                self.screen.system(&format!("[asm8086] fault: {message}"));
            }
        }
    }

    fn capture_history(&mut self) {
        let screen_touched = self
            .program
            .as_ref()
            .and_then(|program| program.instructions.get(self.cpu.ip))
            .map(|ins| matches!(ins.op.as_str(), "INT" | "HLT" | "OUT"))
            .unwrap_or(true);
        let entry = HistoryEntry {
            regs: self.cpu.r,
            segs: self.cpu.s,
            flags: self.cpu.f,
            ip: self.cpu.ip,
            cycles: self.cpu.cycles,
            halted: self.cpu.halted,
            line_ready: self.cpu.line_ready,
            alu: self.cpu.alu.clone(),
            bus: self.cpu.bus.get(),
            undo: Vec::new(),
            input: self.input.clone(),
            screen: screen_touched.then(|| self.screen.clone()),
        };
        self.cpu.undo_log.clear();
        self.cpu.recording = true;
        self.history.push(entry);
        if self.history.len() > HISTORY_LIMIT {
            self.history.remove(0);
        }
    }

    fn handle_need_input(&mut self, need: NeedInput, running: bool) {
        self.status_before_wait = if running {
            Status::Running
        } else {
            Status::Paused
        };
        self.waiting = Some(match need.kind {
            InputKind::Char => Waiting::Char,
            InputKind::Line => Waiting::Line,
        });
        self.message = match need.kind {
            InputKind::Line => {
                self.line_buffer.clear();
                format!("waiting for input line (AH=0Ah, max {})", need.max)
            }
            InputKind::Char if need.echo => "waiting for a key (input with echo)".to_owned(),
            InputKind::Char => "waiting for a key (no echo)".to_owned(),
        };
        self.pending_input = Some(need);
        self.status = Status::Waiting;
    }

    fn finish_waiting(&mut self) {
        let resume = self.status_before_wait;
        self.waiting = None;
        self.pending_input = None;
        self.status = resume;
        if resume == Status::Paused {
            self.exec_one(false);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alu_record_follows_execution_and_step_back() {
        let mut machine = Machine::new();
        let start = machine.assemble(
            ".code\nmov al, 200\nadd al, 100\nmov bl, 7\ndiv bl\ncmp al, 1\nshl al, 1\n",
        );
        assert!(start.alu.is_none());
        machine.step();
        let added = machine.step().alu.expect("ADD is recorded");
        assert_eq!(added.op, "ADD");
        assert_eq!(added.inputs.iter().map(|v| v.value).collect::<Vec<_>>(), [200, 100]);
        assert_eq!(added.outputs[0].value, 44);
        let places = serde_json::to_value(&added).unwrap();
        assert_eq!(places["inputs"][0]["place"], serde_json::json!({ "kind": "register", "name": "AL" }));
        assert_eq!(places["inputs"][1]["place"], serde_json::json!({ "kind": "immediate" }));
        assert_eq!(added.flags_after & 1, 1, "carry out");
        // MOV leaves the record alone.
        assert_eq!(machine.step().alu.unwrap().op, "ADD");
        let divided = machine.step().alu.unwrap();
        assert_eq!(divided.outputs.iter().map(|v| v.value).collect::<Vec<_>>(), [6, 2]);
        let compared = machine.step().alu.unwrap();
        assert_eq!((compared.op.as_str(), compared.outputs[0].value), ("CMP", 5));
        assert_eq!(machine.step().alu.unwrap().outputs[0].value, 12);
        assert_eq!(machine.step_back().alu.unwrap().op, "CMP");
    }

    #[test]
    fn machine_runs_program_and_reverses_a_step() {
        let mut machine = Machine::new();
        let assembled = machine.assemble(".CODE\nmain: MOV AX, 2\nADD AX, 3\nHLT");
        assert_eq!(assembled.status, Status::Idle);

        let first_step = machine.step();
        assert_eq!(first_step.regs[0], 2);
        let restored = machine.step_back();
        assert_eq!(restored.regs[0], 0);

        machine.run();
        let finished = machine.tick(8);
        assert_eq!(finished.status, Status::Halted);
        assert_eq!(finished.regs[0], 5);
    }

    #[test]
    fn machine_handles_dos_buffered_input() {
        let mut machine = Machine::new();
        let source = ".DATA\nbuf DB 4,0,5 DUP(?)\n.CODE\nmain: MOV AX,@DATA\nMOV DS,AX\nMOV DX,OFFSET buf\nMOV AH,0Ah\nINT 21h\nHLT";
        assert_eq!(machine.assemble(source).status, Status::Idle);

        machine.run();
        assert_eq!(machine.tick(32).status, Status::Waiting);
        machine.key(b'A');
        machine.key(b'B');
        assert_eq!(machine.key(13).status, Status::Running);

        let finished = machine.tick(8);
        assert_eq!(finished.status, Status::Halted);
        assert_eq!(machine.memory_read(0x8000, 5), [4, 2, b'A', b'B', 13]);
    }

    #[test]
    fn trace_starts_with_initial_state_and_tracks_steps_and_undo() {
        let mut machine = Machine::new();
        let assembled = machine.assemble(".CODE\nmain: MOV AX, 2\nADD AX, 3\nHLT");
        let initial_session = assembled.trace_session;
        let initial = machine.trace_since(initial_session, 0, 0);
        assert_eq!(initial.initial.instruction, "Initial state");
        assert_eq!(initial.initial.regs[0], 0);
        assert!(initial.entries.is_empty());

        machine.step();
        machine.step();
        let trace = machine.trace_since(initial_session, 0, 0);
        assert_eq!(trace.entries.len(), 2);
        assert_eq!(trace.entries[0].regs[0], 2);
        assert_eq!(trace.entries[1].regs[0], 5);
        assert_eq!(trace.entries[0].line, Some(2));

        machine.step_back();
        let rewound = machine.trace_since(initial_session, 0, 2);
        assert_eq!(rewound.entries.len(), 1);
        assert_eq!(rewound.entries[0].regs[0], 2);
        assert_ne!(rewound.revision, trace.revision);

        let assembled_again = machine.assemble(".CODE\nmain: MOV AX, 9\nHLT");
        let restarted = machine.trace_since(initial_session, rewound.revision, 1);
        assert_ne!(assembled_again.trace_session, initial_session);
        assert_eq!(restarted.initial.regs[0], 0);
        assert!(restarted.entries.is_empty());
    }

    #[test]
    fn trace_keeps_every_instruction_from_a_run_tick() {
        let mut machine = Machine::new();
        let assembled = machine.assemble(".CODE\nmain: MOV AX, 2\nADD AX, 3\nHLT");
        machine.run();
        let finished = machine.tick(8);
        let trace = machine.trace_since(assembled.trace_session, 0, 0);

        assert_eq!(finished.status, Status::Halted);
        assert_eq!(trace.entries.len(), 3);
        assert_eq!(
            trace
                .entries
                .iter()
                .map(|entry| entry.line)
                .collect::<Vec<_>>(),
            [Some(2), Some(3), Some(4)]
        );
    }
}

#[cfg(test)]
mod charset_tests {
    use super::*;

    #[test]
    fn extended_characters_print_as_dos_shows_them() {
        let source = r#".model small
.data
msg db 'é ñ ░▒▓ ╔═╗ ', 0E1h, 219, '$'
.code
main proc
    mov ax, @data
    mov ds, ax
    lea dx, msg
    mov ah, 9
    int 21h
    mov dl, 'ü'
    mov ah, 2
    int 21h
    mov dl, 3
    int 21h
    mov ah, 4ch
    int 21h
main endp
end main"#;
        let mut machine = Machine::default();
        assert!(machine.assemble(source).errors.is_empty());
        machine.run();
        let snapshot = machine.tick(100);
        assert!(snapshot.screen.rows.iter().any(|row| row == "é ñ ░▒▓ ╔═╗ ß█ü♥"), "{:?}", snapshot.screen.rows);
    }

    #[test]
    fn characters_outside_the_code_page_are_reported() {
        let errors = Machine::default().assemble(".data\nx db '€'\n").errors;
        assert!(errors[0].message.contains("code page 437"), "{}", errors[0].message);
    }
}

#[cfg(test)]
mod memory_tests {
    use super::*;

    #[test]
    fn every_snapshot_reports_what_the_last_step_wrote() {
        let mut machine = Machine::new();
        machine.assemble(".CODE\nMOV AX, 800H\nMOV DS, AX\nMOV BYTE PTR [5], 9\nNOP\n");
        machine.step();
        machine.step();
        machine.step();
        assert_eq!(machine.snapshot().writes, vec![0x8005]);
        assert_eq!(machine.snapshot().writes, vec![0x8005]);
        let after = machine.step();
        assert_eq!((after.writes, after.last_write), (vec![], Some(0x8005)));
    }
}

#[cfg(test)]
mod flat_tests {
    use super::*;

    fn run(source: &str) -> (Snapshot, Machine) {
        let mut machine = Machine::new();
        machine.assemble(source);
        machine.run();
        let snapshot = machine.tick(1000);
        (snapshot, machine)
    }

    #[test]
    fn variables_may_follow_the_code_that_uses_them() {
        let (snapshot, machine) = run("\
.ORG 100h
    mov dx, offset msg
    mov ah, 9
    int 21h
    mov count, 7
    call done
    ret
done: ret
msg db 'hi$'
count db 0
");
        assert_eq!(snapshot.errors, vec![]);
        assert_eq!(snapshot.status, Status::Halted);
        assert!(snapshot.screen.rows.iter().any(|row| row == "hi"), "{:?}", snapshot.screen.rows);
        assert_eq!(snapshot.segs, vec![0x700; 4]);
        assert_eq!(snapshot.data_seg, 0x700);
        assert_eq!(snapshot.data_bytes, 4);
        let count = snapshot.data_labels.iter().find(|l| l.name == "COUNT").unwrap().offset;
        // After the code, as in a .com file.
        assert_eq!(count, 0x100 + snapshot.code_bytes + 3);
        assert_eq!(machine.memory_read(0x7000 + count, 1), [7]);
    }

    #[test]
    fn org_is_accepted_beside_ordinary_segments() {
        let mut machine = Machine::new();
        let snapshot = machine.assemble(".MODEL SMALL\nORG 100h\n.DATA\nx DB 1\n.CODE\nORG 100h\nMOV AL, x\n");
        assert_eq!((snapshot.errors, snapshot.data_seg), (vec![], 0x800));
    }
}

#[cfg(test)]
mod bus_tests {
    use super::*;

    #[test]
    fn bus_and_queue_follow_stepping() {
        let mut machine = Machine::new();
        machine.assemble("org 100h\nmov ax, 1234h\nmov [200h], ax\nadd ax, [200h]\nnop\n");
        assert_eq!(machine.snapshot().queue, [0xb8, 0x34, 0x12, 0xa3, 0x00, 0x02]);
        assert!(machine.step().bus.is_none());

        let written = machine.step();
        let bus = written.bus.expect("a write");
        assert_eq!((bus.data, bus.bits, bus.write), (0x1234, 16, true));
        assert_eq!(bus.address as usize & 0xffff, (usize::from(written.segs[3]) * 16 + 0x200) & 0xffff);
        assert_eq!(written.queue, [0x03, 0x06, 0x00, 0x02, 0x90]);

        let read = machine.step().bus.expect("a read");
        assert_eq!((read.data, read.write), (0x1234, false));
        assert!(machine.step().bus.is_none());
        assert!(!machine.step_back().bus.expect("restored").write);
    }
}
