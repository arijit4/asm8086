//! The full segment syntax: `name SEGMENT` ... `name ENDS`, with `ASSUME`.
//! It is sorted here into the shape the assembler already reads.

use super::assembler::{AsmError, MNEMONICS};
use super::macros::SourceLine;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Part {
    /// Outside any segment.
    Loose,
    /// The data segment with this index.
    Data(usize),
    Code,
}

#[derive(Default)]
pub(crate) struct Segmented {
    /// Constants, then the data segments in order, then the code. Each data
    /// segment starts with an empty line, so that an empty one still exists.
    pub lines: Vec<(Part, SourceLine)>,
    /// Names, in lowercase.
    pub data: Vec<String>,
    pub code: Vec<String>,
    pub stack: Vec<String>,
    /// What the stack segments reserve.
    pub reserved: Vec<SourceLine>,
    /// One segment holds both code and variables, as in a `.com` file.
    pub flat: bool,
}

struct Segment {
    name: String,
    stack: bool,
    line: usize,
    body: Vec<SourceLine>,
}

fn words(text: &str) -> (&str, &str, &str) {
    let mut words = text.split_whitespace();
    let mut next = || words.next().unwrap_or("");
    (next(), next(), next())
}

fn is_instruction(text: &str) -> bool {
    let (first, second, _) = words(text);
    first.contains(':')
        || second.eq_ignore_ascii_case("PROC")
        || MNEMONICS.iter().any(|known| first.eq_ignore_ascii_case(known))
}

fn is_constant(text: &str) -> bool {
    let (_, second, _) = words(text);
    second.eq_ignore_ascii_case("EQU") || second.starts_with('=')
}

/// Titles and emu8086's output format say nothing about the program.
pub(crate) fn is_heading(text: &str) -> bool {
    let (first, second, _) = words(text);
    let is = |word: &str| first.eq_ignore_ascii_case(word);
    text.starts_with('#')
        || ((is("TITLE") || is("PAGE")) && !second.starts_with(':'))
        || (is("NAME") && second.starts_with(['"', '\'']))
}

fn copy(source: &SourceLine) -> SourceLine {
    SourceLine { line: source.line, text: source.text.clone(), library: source.library }
}

/// `None` if the program doesn't use `SEGMENT`.
pub(crate) fn split(lines: &[SourceLine], errors: &mut Vec<AsmError>) -> Option<Segmented> {
    if !lines.iter().any(|l| words(&l.text).1.eq_ignore_ascii_case("SEGMENT")) {
        return None;
    }
    let mut segments: Vec<Segment> = Vec::new();
    let mut open: Option<usize> = None;
    let (mut constants, mut assumes, mut loose) = (Vec::new(), Vec::new(), Vec::new());
    for source in lines {
        let (first, second, _) = words(&source.text);
        let mut fail = |message: String| errors.push(AsmError { line: source.line, message });
        if first.eq_ignore_ascii_case("END") {
            loose.push(copy(source));
            break;
        }
        if second.eq_ignore_ascii_case("SEGMENT") {
            if let Some(index) = open {
                fail(format!("'{first}' starts before '{}' has ENDS", segments[index].name));
            }
            let name = first.to_ascii_lowercase();
            let stack = name.contains("stack")
                || source.text.split_whitespace().skip(2).any(|word| word.trim_matches('\'').eq_ignore_ascii_case("STACK"));
            // A segment may be closed and opened again.
            open = Some(segments.iter().position(|s| s.name == name).unwrap_or_else(|| {
                segments.push(Segment { name, stack, line: source.line, body: Vec::new() });
                segments.len() - 1
            }));
            continue;
        }
        let (ends, named) = if first.eq_ignore_ascii_case("ENDS") {
            (true, second)
        } else {
            (second.eq_ignore_ascii_case("ENDS"), first)
        };
        if ends {
            match open.take() {
                None => fail("ENDS without a SEGMENT".into()),
                Some(index) if !named.is_empty() && !named.eq_ignore_ascii_case(&segments[index].name) => {
                    fail(format!("'{named} ENDS' closes the segment '{}'", segments[index].name));
                }
                Some(_) => {}
            }
            continue;
        }
        if first.eq_ignore_ascii_case("ASSUME") {
            // A stack segment may only be named by its ASSUME.
            for pair in source.text[first.len()..].split(',') {
                if let Some((register, name)) = pair.split_once(':')
                    && register.trim().eq_ignore_ascii_case("SS")
                    && let Some(segment) = segments.iter_mut().find(|s| s.name.eq_ignore_ascii_case(name.trim()))
                {
                    segment.stack = true;
                }
            }
            match open {
                Some(index) => segments[index].body.push(copy(source)),
                None => assumes.push(copy(source)),
            }
            continue;
        }
        if first.eq_ignore_ascii_case(".DATA") || first.eq_ignore_ascii_case(".CODE") {
            fail(format!("use either SEGMENT or {first}, not both"));
            continue;
        }
        match open {
            Some(index) => segments[index].body.push(copy(source)),
            None if source.text.is_empty() || first.starts_with('.') || is_heading(&source.text) => {}
            None if is_constant(&source.text) => constants.push(copy(source)),
            None if source.library || is_instruction(&source.text) => loose.push(copy(source)),
            None => fail(format!("this line is outside every segment: '{}'", source.text)),
        }
    }
    if let Some(index) = open {
        errors.push(AsmError {
            line: segments[index].line,
            message: format!("segment '{}' has no ENDS", segments[index].name),
        });
    }

    let mut found = Segmented::default();
    let mut data = Vec::new();
    let mut code = assumes;
    let others = segments.iter().filter(|s| !s.stack).count();
    for segment in segments {
        if segment.stack {
            found.stack.push(segment.name);
            found.reserved.extend(segment.body);
        } else if segment.body.iter().any(|l| is_instruction(&l.text)) {
            found.flat = others == 1;
            found.code.push(segment.name);
            for line in segment.body {
                if is_constant(&line.text) && !found.flat {
                    constants.push(line);
                } else {
                    code.push(line);
                }
            }
        } else {
            data.push(segment);
        }
    }
    found.lines.extend(constants.into_iter().map(|l| (Part::Loose, l)));
    for (index, segment) in data.into_iter().enumerate() {
        let start = SourceLine { line: segment.line, text: String::new(), library: false };
        found.lines.push((Part::Data(index), start));
        found.lines.extend(segment.body.into_iter().map(|l| (Part::Data(index), l)));
        found.data.push(segment.name);
    }
    found.lines.extend(code.into_iter().chain(loose).map(|l| (Part::Code, l)));
    Some(found)
}
