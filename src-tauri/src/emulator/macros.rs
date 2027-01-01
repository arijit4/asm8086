//! `name MACRO params … ENDM`, expanded before assembly.
//!
//! `INCLUDE 'asm8086.inc'`, or `'emu8086.inc'` as older programs write it, brings in the macros of the library built into the
//! app (`emu8086.inc` beside this file). Any other name is a file of the user's
//! own, read through a [`Loader`] and spliced in where it was included.
//!
//! Every expanded line keeps the number of the line that invoked the macro, so
//! errors and the executing-line marker point at something the user wrote.

use std::collections::HashMap;

use super::assembler::{AsmError, MNEMONICS, parse_literal, split_top, strip_comment};
use super::charset;

const LIBRARY_NAMES: [&str; 2] = ["asm8086.inc", "emu8086.inc"];
const LIBRARY: &str = include_str!("emu8086.inc");

const MAX_DEPTH: usize = 32;
const MAX_LINES: usize = 20_000;

/// Reads an included file: its name as written, and the key of the file that
/// names it (`None` for the program itself). Gives back its key and its text.
pub type Loader = dyn Fn(&str, Option<&str>) -> Result<(String, String), String> + Send;

/// Lines of included files are numbered from here up, until the assembler
/// turns them back into something the user can find.
pub(crate) const INCLUDED: usize = 1 << 24;
const MAX_INCLUDE_DEPTH: usize = 8;

/// Where an included line really is.
pub(crate) struct Origin {
    /// the program's `INCLUDE` line that brought it in
    pub at: usize,
    pub file: String,
    pub line: usize,
}

#[derive(Default)]
struct Splice {
    lines: Vec<(usize, String)>,
    origins: Vec<Origin>,
    /// files already spliced in, which are not read twice
    seen: Vec<String>,
    /// files being read now
    open: Vec<String>,
    library: bool,
}

impl Splice {
    /// Adds `source`, following its `INCLUDE`s. `from` is the file it came from
    /// and the program line that included it.
    fn add(&mut self, source: &str, from: Option<(&str, &str, usize)>, loader: Option<&Loader>, errors: &mut Vec<AsmError>) {
        for (index, raw) in source.split('\n').enumerate() {
            let raw = raw.trim_end_matches('\r');
            let text = strip_comment(raw).trim();
            let (first, after) = head(text);
            // `END` in an included file would cut the program short.
            if from.is_some() && first.eq_ignore_ascii_case("END") {
                continue;
            }
            let number = match from {
                None => index + 1,
                Some((_, file, at)) => {
                    self.origins.push(Origin { at, file: file.to_owned(), line: index + 1 });
                    INCLUDED + self.origins.len() - 1
                }
            };
            if !first.eq_ignore_ascii_case("INCLUDE") {
                if self.lines.len() < MAX_LINES {
                    self.lines.push((number, raw.to_owned()));
                }
                continue;
            }
            let name = after.trim().trim_matches(['\'', '"', '<', '>']);
            if LIBRARY_NAMES.iter().any(|known| name.eq_ignore_ascii_case(known)) {
                self.library = true;
                continue;
            }
            let mut fail = |message: String| errors.push(AsmError { line: number, message });
            let Some(loader) = loader else {
                fail(format!(
                    "can't include '{name}': save this program first, so the file can be found beside it"
                ));
                continue;
            };
            let (key, text) = match loader(name, from.map(|(key, ..)| key)) {
                Ok(found) => found,
                Err(message) => {
                    fail(message);
                    continue;
                }
            };
            if self.open.contains(&key) || self.open.len() >= MAX_INCLUDE_DEPTH {
                fail(format!("'{name}' includes itself, or includes go too deep"));
            } else if !self.seen.contains(&key) {
                self.seen.push(key.clone());
                self.open.push(key.clone());
                let at = from.map_or(number, |(.., at)| at);
                self.add(&text, Some((&key, name, at)), Some(loader), errors);
                self.open.pop();
            }
        }
    }
}

pub(crate) struct SourceLine {
    pub line: usize,
    pub text: String,
    /// Comes from the built-in library, so it runs as one step with the line
    /// that uses it.
    pub library: bool,
}

struct Macro {
    params: Vec<String>,
    locals: Vec<String>,
    body: Vec<String>,
    library: bool,
}

fn is_name_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || "_.$?@".contains(c)
}

/** Splits `name rest` at the first character that can't be part of a name. */
fn head(text: &str) -> (&str, &str) {
    let end = text.find(|c| !is_name_char(c)).unwrap_or(text.len());
    (&text[..end], text[end..].trim_start())
}

fn list(text: &str) -> Vec<String> {
    if text.trim().is_empty() {
        Vec::new()
    } else {
        split_top(text, ',')
    }
}

/// Replaces whole names found in `values` (keys are lower case). `&` glues a
/// parameter to its neighbours and works inside quotes too.
fn substitute(line: &str, values: &HashMap<String, String>) -> String {
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut quote = None;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if is_name_char(c) && (i == 0 || !is_name_char(chars[i - 1])) {
            let mut end = i;
            while end < chars.len() && is_name_char(chars[end]) {
                end += 1;
            }
            let word: String = chars[i..end].iter().collect();
            let before = i > 0 && chars[i - 1] == '&';
            let after = chars.get(end) == Some(&'&');
            match values.get(&word.to_ascii_lowercase()) {
                Some(value) if quote.is_none() || before || after => {
                    if before {
                        out.pop();
                    }
                    out.push_str(value);
                    i = end + usize::from(after);
                }
                _ => {
                    out.push_str(&word);
                    i = end;
                }
            }
            continue;
        }
        match quote {
            Some(q) if c == q => quote = None,
            None if c == '\'' || c == '"' => quote = Some(c),
            _ => {}
        }
        out.push(c);
        i += 1;
    }
    out
}

/// Takes the definitions out of the source.
fn collect(source: &[(usize, String)], errors: &mut Vec<AsmError>) -> (Vec<SourceLine>, HashMap<String, Macro>) {
    let mut rest = Vec::new();
    let mut macros = HashMap::new();
    let mut open: Option<(String, Macro, usize, usize)> = None;

    for (line, raw) in source {
        let line = *line;
        let text = strip_comment(raw).trim();
        let (first, after) = head(text);
        let (second, params) = head(after);

        if let Some((name, mut definition, start, depth)) = open.take() {
            if first.eq_ignore_ascii_case("ENDM") {
                if depth == 0 {
                    macros.insert(name, definition);
                    continue;
                }
                definition.body.push(text.to_owned());
                open = Some((name, definition, start, depth - 1));
                continue;
            }
            let nested = usize::from(second.eq_ignore_ascii_case("MACRO"));
            if first.eq_ignore_ascii_case("LOCAL") {
                definition.locals.extend(list(after));
            } else if !text.is_empty() {
                definition.body.push(text.to_owned());
            }
            open = Some((name, definition, start, depth + nested));
            continue;
        }

        if second.eq_ignore_ascii_case("MACRO") && !first.is_empty() {
            let name = first.to_ascii_lowercase();
            if MNEMONICS.contains(&first.to_ascii_uppercase().as_str()) {
                errors.push(AsmError { line, message: format!("'{first}' is an instruction, not a macro name") });
            } else if macros.contains_key(&name) {
                errors.push(AsmError { line, message: format!("duplicate macro '{first}'") });
            }
            let definition = Macro { params: list(params), locals: Vec::new(), body: Vec::new(), library: false };
            open = Some((name, definition, line, 0));
            continue;
        }
        if first.eq_ignore_ascii_case("ENDM") {
            errors.push(AsmError { line, message: "ENDM without a MACRO".into() });
            continue;
        }
        rest.push(SourceLine { line, text: text.to_owned(), library: false });
    }

    if let Some((name, _, start, _)) = open {
        errors.push(AsmError { line: start, message: format!("macro '{name}' is missing its ENDM") });
    }
    (rest, macros)
}

/// The values of a string or a single value, as `MOV AL` operands.
fn characters(item: &str) -> Result<Vec<String>, String> {
    let item = item.trim();
    let quote = item.chars().next().filter(|c| *c == '\'' || *c == '"');
    let Some(quote) = quote.filter(|q| item.len() > 1 && item.ends_with(*q)) else {
        return Ok(vec![item.to_owned()]);
    };
    item[1..item.len() - 1]
        .replace(&format!("{quote}{quote}"), &quote.to_string())
        .chars()
        .map(|ch| match charset::encode(ch) {
            Some(code) => Ok(code.to_string()),
            None => Err(format!("'{ch}' is not a DOS character")),
        })
        .collect()
}

/// `CALL PTHIS` prints the `DB` string written after it. Code can't hold data
/// here, so the pair becomes instructions that print the same text.
fn rewrite_pthis(lines: Vec<SourceLine>, errors: &mut Vec<AsmError>) -> Vec<SourceLine> {
    let mut out: Vec<SourceLine> = Vec::new();
    let mut lines = lines.into_iter().peekable();
    while let Some(source) = lines.next() {
        let (label, code) = match source.text.split_once(':') {
            Some((label, code)) if label.trim().chars().all(is_name_char) => (Some(label.trim()), code.trim()),
            _ => (None, source.text.as_str()),
        };
        let words: Vec<&str> = code.split_whitespace().collect();
        if !matches!(words[..], [call, name] if call.eq_ignore_ascii_case("CALL") && name.eq_ignore_ascii_case("PTHIS")) {
            out.push(source);
            continue;
        }
        let line = source.line;
        let push = |out: &mut Vec<SourceLine>, line: usize, text: String| out.push(SourceLine { line, text, library: true });
        if let Some(label) = label {
            push(&mut out, line, format!("{label}:"));
        }
        push(&mut out, line, "PUSH AX".into());
        push(&mut out, line, "MOV AH, 0Eh".into());
        let mut ended = false;
        while !ended {
            let Some(next) = lines.next_if(|l| l.text.is_empty() || head(&l.text).0.eq_ignore_ascii_case("DB")) else {
                errors.push(AsmError { line, message: "CALL PTHIS needs a DB string ending in 0 after it".into() });
                break;
            };
            if next.text.is_empty() {
                continue;
            }
            for item in split_top(head(&next.text).1, ',') {
                if parse_literal(item.trim()) == Some(0) {
                    ended = true;
                    break;
                }
                push(&mut out, next.line, format!("??TEXT {item}"));
            }
        }
        push(&mut out, line, "POP AX".into());
    }
    out
}

struct Expander<'a> {
    macros: &'a HashMap<String, Macro>,
    out: Vec<SourceLine>,
    locals: usize,
    /// inside something the library defines
    library: bool,
}

impl Expander<'_> {
    fn expand(&mut self, line: usize, text: &str, depth: usize) -> Result<(), String> {
        let mut code = text.trim();
        // A label may share the line with the invocation.
        let (first, rest) = head(code);
        if let Some(after) = rest.strip_prefix(':')
            && !first.is_empty()
        {
            let (next, _) = head(after.trim_start());
            if self.macros.contains_key(&next.to_ascii_lowercase()) {
                self.push(line, format!("{first}:"))?;
                code = after.trim_start();
            }
        }

        let (name, arguments) = head(code);
        if name == "??TEXT" {
            for value in characters(arguments)? {
                self.push(line, format!("MOV AL, {value}"))?;
                self.push(line, "INT 10h".into())?;
            }
            return Ok(());
        }
        let Some(found) = self.macros.get(&name.to_ascii_lowercase()) else {
            return self.push(line, code.to_owned());
        };
        if depth >= MAX_DEPTH {
            return Err(format!("macro '{name}' keeps expanding itself"));
        }
        let arguments = list(arguments);
        if arguments.len() > found.params.len() {
            return Err(format!(
                "macro '{name}' takes {} argument(s), not {}",
                found.params.len(),
                arguments.len()
            ));
        }

        let mut values = HashMap::new();
        for (index, param) in found.params.iter().enumerate() {
            let argument = arguments.get(index).map(String::as_str).unwrap_or("");
            let argument = argument
                .strip_prefix('<')
                .and_then(|a| a.strip_suffix('>'))
                .unwrap_or(argument);
            values.insert(param.to_ascii_lowercase(), argument.to_owned());
        }
        for local in &found.locals {
            self.locals += 1;
            values.insert(local.to_ascii_lowercase(), format!("??{:04}", self.locals));
        }

        let body: Vec<String> = found.body.iter().map(|l| substitute(l, &values)).collect();
        let outside = self.library;
        self.library |= found.library;
        let expanded = body.iter().try_for_each(|text| self.expand(line, text, depth + 1));
        self.library = outside;
        expanded
    }

    fn push(&mut self, line: usize, text: String) -> Result<(), String> {
        if self.out.len() >= MAX_LINES {
            return Err("macro expansion is too large".into());
        }
        self.out.push(SourceLine { line, text, library: self.library });
        Ok(())
    }
}

/// The source with every include and macro invocation replaced by what it
/// stands for, and where the included lines came from.
pub(crate) fn expand(source: &str, loader: Option<&Loader>, errors: &mut Vec<AsmError>) -> (Vec<SourceLine>, Vec<Origin>) {
    let mut splice = Splice::default();
    splice.add(source, None, loader, errors);
    let (mut lines, mut macros) = collect(&splice.lines, errors);
    if splice.library {
        // The program's own macros win over the library's.
        let mut library = Splice::default();
        library.add(LIBRARY, None, None, errors);
        for (name, mut definition) in collect(&library.lines, errors).1 {
            definition.library = true;
            macros.entry(name).or_insert(definition);
        }
        lines = rewrite_pthis(lines, errors);
    }
    if macros.is_empty() {
        return (lines, splice.origins);
    }
    let mut expander = Expander { macros: &macros, out: Vec::new(), locals: 0, library: false };
    for source_line in &lines {
        expander.library = source_line.library;
        if let Err(message) = expander.expand(source_line.line, &source_line.text, 0) {
            errors.push(AsmError { line: source_line.line, message });
        }
    }
    (expander.out, splice.origins)
}

#[cfg(test)]
mod tests {
    use crate::emulator::assembler::assemble;
    use crate::emulator::machine::Machine;

    const PROGRAM: &str = "\
.MODEL SMALL
PRINT MACRO ch
    MOV DL, ch
    MOV AH, 2
    INT 21H
ENDM
TWICE MACRO c
    LOCAL again
    MOV CX, 2
again:
    PRINT c
    LOOP again
ENDM
STORE MACRO n, value
    MOV var&n, value
ENDM
.DATA
var1 DB 0
.CODE
main:
    MOV AX, @DATA
    MOV DS, AX
    TWICE 'A'
    start: TWICE 'B'
    STORE 1, 7
    PRINT <';'>
    HLT
END main
";

    #[test]
    fn macros_nest_take_arguments_and_keep_labels_apart() {
        let mut machine = Machine::new();
        machine.assemble(PROGRAM);
        machine.run();
        let snapshot = machine.tick(1000);
        assert_eq!(snapshot.errors, vec![]);
        assert!(snapshot.screen.rows.iter().any(|row| row == "AABB;"), "{:?}", snapshot.screen.rows);
        assert_eq!(machine.memory_read(0x8000, 1), [7]);
    }

    #[test]
    fn expanded_instructions_point_at_the_invoking_line() {
        let program = assemble(PROGRAM);
        let call = PROGRAM.lines().position(|l| l.contains("TWICE 'A'")).unwrap() + 1;
        assert_eq!(program.instructions.iter().filter(|i| i.line == call).count(), 5);
    }

    /// Runs a program, typing `keys` whenever it waits, and returns what it printed.
    fn run(source: &str, keys: &str) -> Vec<String> {
        let mut machine = Machine::new();
        let assembled = machine.assemble(source);
        assert_eq!(assembled.errors, vec![]);
        machine.run();
        let mut keys = keys.bytes();
        for _ in 0..1000 {
            let snapshot = machine.tick(100_000);
            match format!("{:?}", snapshot.status).as_str() {
                "Running" => {}
                "Waiting" => {
                    machine.key(keys.next().expect("the program wants more input"));
                }
                _ => {
                    assert_eq!(snapshot.errors, vec![]);
                    let rows = snapshot.screen.rows.iter().zip(&snapshot.screen.sys);
                    return rows.filter(|(row, sys)| !**sys && !row.is_empty()).map(|(row, _)| row.trim_end().to_owned()).collect();
                }
            }
        }
        panic!("the program did not finish");
    }

    #[test]
    fn the_library_works_in_a_com_program() {
        let source = "include 'emu8086.inc'
ORG 100h
PRINT 'Number: '
CALL SCAN_NUM
PRINTN ''
MOV AX, CX
CALL print_num
PUTC ' '
NEG AX
CALL print_num
PRINTN ' done, really'
RET
DEFINE_SCAN_NUM
DEFINE_PRINT_NUM
DEFINE_PRINT_NUM_UNS
END";
        // A letter is ignored, and backspace takes back the 9.
        assert_eq!(run(source, "-x129\x083\r"), ["Number: -123", "-123 123 done, really"]);
        assert_eq!(run(source, "40000\r")[1], "-25536 25536 done, really");
        assert_eq!(run(source, "999999\r")[0], "Number: 9999");
    }

    #[test]
    fn the_library_strings_work_in_a_segmented_program() {
        let source = "INCLUDE \"emu8086.inc\"
.MODEL SMALL
.DATA
hello DB 'Hello ', 0
name  DB 6 DUP(?)
.CODE
main PROC
    MOV AX, @DATA
    MOV DS, AX
    CALL CLEAR_SCREEN
    LEA DI, name
    MOV DX, 6
    CALL GET_STRING
    PUTC 13
    PUTC 10
    LEA SI, hello
    CALL PRINT_STRING
    LEA SI, name
    CALL PRINT_STRING
    GOTOXY 2, 3
    CALL PTHIS
    DB 'at ', 'row 3', 33, 0
    MOV AH, 4Ch
    INT 21h
main ENDP
DEFINE_GET_STRING
DEFINE_PRINT_STRING
DEFINE_CLEAR_SCREEN
DEFINE_PTHIS
END main";
        // Only five characters fit beside the zero.
        assert_eq!(run(source, "Samanthx\x08\r"), ["Sama", "Hello Sama", "  at row 3!"]);
    }

    #[test]
    fn a_library_helper_is_one_step_from_the_programs_point_of_view() {
        let mut machine = Machine::new();
        machine.assemble("include 'emu8086.inc'\nORG 100h\nPRINT 'Hello'\nMOV BX, 1\nRET");
        let after = machine.step();
        assert!(after.screen.rows.iter().any(|row| row == "Hello"), "{:?}", after.screen.rows);
        assert_eq!(after.exec_line, Some(4));
        let back = machine.step_back();
        assert_eq!(back.exec_line, Some(3));
        assert!(back.screen.rows.iter().all(|row| row != "Hello"));

        // At one instruction a tick, the whole of PRINT still runs in the first.
        machine.run();
        let ran = machine.tick(1);
        assert!(ran.screen.rows.iter().any(|row| row == "Hello"), "{:?}", ran.screen.rows);
    }

    #[test]
    fn include_mistakes_say_what_to_do() {
        let first = |source: &str| assemble(source).errors[0].message.clone();
        assert!(first("include 'mine.inc'\nORG 100h\nRET").contains("save this program first"));
        assert!(first("ORG 100h\nPRINT 'x'\nRET").contains("include 'asm8086.inc'"));
        for name in ["asm8086.inc", "emu8086.inc", "ASM8086.INC"] {
            let program = assemble(&format!("include '{name}'\nORG 100h\nPRINT 'x'\nRET"));
            assert!(program.ok, "{name}: {:?}", program.errors);
        }
        assert!(first("include 'emu8086.inc'\nORG 100h\nCALL SCAN_NUM\nRET").contains("DEFINE_SCAN_NUM"));
    }

    #[test]
    fn mistakes_are_reported() {
        let messages = |source: &str| -> Vec<String> {
            assemble(source).errors.into_iter().map(|e| e.message).collect()
        };
        assert!(messages("A MACRO\nA\nENDM\n.CODE\nA\n")[0].contains("expanding itself"));
        assert!(messages("A MACRO x\nENDM\n.CODE\nA 1, 2\n")[0].contains("takes 1"));
        assert!(messages("A MACRO\nMOV AX, 1\n")[0].contains("missing its ENDM"));
    }
}
