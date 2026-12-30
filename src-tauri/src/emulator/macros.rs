//! `name MACRO params … ENDM`, expanded before assembly.
//!
//! Every expanded line keeps the number of the line that invoked the macro, so
//! errors and the executing-line marker point at something the user wrote.

use std::collections::HashMap;

use super::assembler::{AsmError, MNEMONICS, split_top, strip_comment};

const MAX_DEPTH: usize = 32;
const MAX_LINES: usize = 20_000;

pub(crate) struct SourceLine {
    pub line: usize,
    pub text: String,
}

struct Macro {
    params: Vec<String>,
    locals: Vec<String>,
    body: Vec<String>,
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
fn collect(source: &str, errors: &mut Vec<AsmError>) -> (Vec<SourceLine>, HashMap<String, Macro>) {
    let mut rest = Vec::new();
    let mut macros = HashMap::new();
    let mut open: Option<(String, Macro, usize, usize)> = None;

    for (index, raw) in source.split('\n').enumerate() {
        let line = index + 1;
        let text = strip_comment(raw.trim_end_matches('\r')).trim();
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
            let definition = Macro { params: list(params), locals: Vec::new(), body: Vec::new() };
            open = Some((name, definition, line, 0));
            continue;
        }
        if first.eq_ignore_ascii_case("ENDM") {
            errors.push(AsmError { line, message: "ENDM without a MACRO".into() });
            continue;
        }
        rest.push(SourceLine { line, text: text.to_owned() });
    }

    if let Some((name, _, start, _)) = open {
        errors.push(AsmError { line: start, message: format!("macro '{name}' is missing its ENDM") });
    }
    (rest, macros)
}

struct Expander<'a> {
    macros: &'a HashMap<String, Macro>,
    out: Vec<SourceLine>,
    locals: usize,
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
        for expanded in body {
            self.expand(line, &expanded, depth + 1)?;
        }
        Ok(())
    }

    fn push(&mut self, line: usize, text: String) -> Result<(), String> {
        if self.out.len() >= MAX_LINES {
            return Err("macro expansion is too large".into());
        }
        self.out.push(SourceLine { line, text });
        Ok(())
    }
}

/// The source with every macro invocation replaced by its body.
pub(crate) fn expand(source: &str, errors: &mut Vec<AsmError>) -> Vec<SourceLine> {
    let (lines, macros) = collect(source, errors);
    if macros.is_empty() {
        return lines;
    }
    let mut expander = Expander { macros: &macros, out: Vec::new(), locals: 0 };
    for source_line in &lines {
        if let Err(message) = expander.expand(source_line.line, &source_line.text, 0) {
            errors.push(AsmError { line: source_line.line, message });
        }
    }
    expander.out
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
