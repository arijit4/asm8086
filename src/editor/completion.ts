/**
 * What to suggest while typing. It works out where the cursor is (which
 * section, which instruction, which operand) and offers only what assembles
 * there: 8-bit registers next to AL, labels after a jump, variables after
 * OFFSET. It stays out of numbers, strings, comments and the middle of words.
 */
import { DOS_FUNCTIONS, INTERRUPTS, MNEMONIC_HELP, PREFIXES, STRING_OPS } from "./help";
import { analyse, stripped, type Source, type Symbol, type SymbolKind } from "./symbols";

export type SuggestionKind = "keyword" | "function" | "variable" | "constant" | "property";

export interface Suggestion {
  label: string;
  type: SuggestionKind;
  detail?: string;
}

export interface Suggestions {
  /** how many characters before the cursor get replaced */
  length: number;
  options: Suggestion[];
}

export interface Request {
  lines: readonly string[];
  /** index of the line with the cursor */
  line: number;
  /** cursor position within that line */
  column: number;
  /** asked for with Ctrl+Space, rather than by typing */
  explicit?: boolean;
}

type Size = 8 | 16 | undefined;

const R16 = ["AX", "BX", "CX", "DX", "SI", "DI", "BP", "SP"];
const R8 = ["AL", "AH", "BL", "BH", "CL", "CH", "DL", "DH"];
const SEGMENTS = ["DS", "ES", "SS", "CS"];
const TWO_OPERANDS = new Set(["MOV", "XCHG", "ADD", "ADC", "SUB", "SBB", "CMP", "TEST", "AND", "OR", "XOR"]);
const ONE_OPERAND = new Set(["INC", "DEC", "NEG", "NOT", "MUL", "IMUL", "DIV", "IDIV"]);
const SHIFTS = new Set(["SHL", "SAL", "SHR", "SAR", "ROL", "ROR", "RCL", "RCR"]);
const JUMPS = /^(J[A-Z]+|CALL|LOOP[A-Z]*)$/;
const DATA_TYPES = new Set(["DB", "DW", "DD"]);
const WORD = /[A-Za-z0-9_.$@?]*$/;

const keyword = (label: string, detail?: string): Suggestion => ({ label, type: "keyword", detail });

const registers = (size: Size): Suggestion[] =>
  (size === 8 ? R8 : size === 16 ? R16 : [...R16, ...R8]).map((label) => ({
    label,
    type: "property",
    detail: R8.includes(label) ? "8-bit register" : "16-bit register",
  }));

const segments = (withCode: boolean): Suggestion[] =>
  SEGMENTS.filter((name) => withCode || name !== "CS").map((label) => ({ label, type: "property", detail: "segment register" }));

const SYMBOL_TYPE: Record<SymbolKind, SuggestionKind> = {
  byte: "variable", word: "variable", dword: "variable", constant: "constant",
  label: "function", proc: "function", macro: "function", parameter: "variable",
};

/** Names from the source keep the case they were declared in. */
const own = new WeakSet<Suggestion>();
const named = (symbols: Symbol[]): Suggestion[] =>
  symbols.map((symbol) => {
    const suggestion = { label: symbol.name, type: SYMBOL_TYPE[symbol.kind], detail: symbol.detail };
    own.add(suggestion);
    return suggestion;
  });

/** The operands of a line, split at commas that aren't inside brackets. */
function operandsOf(text: string) {
  const parts = [""];
  let depth = 0;
  for (const char of text) {
    if (char === "[" || char === "(") depth += 1;
    if (char === "]" || char === ")") depth -= 1;
    if (char === "," && depth <= 0) parts.push("");
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim());
}

export function suggest({ lines, line, column, explicit = false }: Request): Suggestions | null {
  const text = lines[line] ?? "";
  const before = text.slice(0, column);
  const code = stripped(before);
  if (code === null) return null; // inside a string or a comment
  // Editing the middle of a word: replacing only its start would mangle it.
  if (!explicit && /^[A-Za-z0-9_$@?]/.test(text.slice(column))) return null;

  const word = before.match(WORD)![0];
  const source = analyse(lines, line);

  // The statement ahead of the word, without any label.
  let ahead = code.slice(0, code.length - word.length).replace(/^\s*[A-Za-z_?$][\w$@?]*\s*:/, "").trimStart();
  let prefixed = false;
  for (let match; (match = ahead.match(/^([A-Za-z]+)\s+/)) && PREFIXES.has(match[1].toUpperCase()); ) {
    prefixed = true;
    ahead = ahead.slice(match[0].length);
  }
  const first = ahead.match(/^[^\s,[]+/)?.[0] ?? "";
  const rest = ahead.slice(first.length).trimStart();
  const op = first.toUpperCase();

  // `100h` is a number, not the start of anything; interrupt numbers are the exception.
  if (/^\d/.test(word) && !explicit && op !== "INT") return null;
  if (!word && !explicit && !(op === "INT" && /\s$/.test(code) && !rest)) return null;

  let options: Suggestion[];
  if (!first) options = statementStart(word, source, prefixed);
  else if (op in MNEMONIC_HELP) options = operand(op, operandsOf(rest), word, source, lines, line, explicit);
  else options = directive(op, rest, source);

  return finish(word, options, explicit, source.lowercase);
}

/** The first word of a line. */
function statementStart(word: string, source: Source, prefixed: boolean): Suggestion[] {
  if (word.startsWith(".")) {
    return [".MODEL", ".STACK", ".DATA", ".CODE"].map((name) => keyword(name, "section"));
  }
  if (word.startsWith("@")) return [];
  if (prefixed) return STRING_OPS.map((name) => keyword(name, MNEMONIC_HELP[name]));
  // In .DATA a line starts with a name of the user's own.
  if (source.section === "data") return [];

  const instructions = Object.entries(MNEMONIC_HELP).map(([name, help]) => keyword(name, help));
  const closing = source.openProc
    ? [{ label: `${source.openProc} ENDP`, type: "keyword" as const, detail: "end of procedure" }]
    : [];
  if (source.openSegment) {
    closing.push({ label: `${source.openSegment} ENDS`, type: "keyword" as const, detail: "end of segment" });
  }
  closing.forEach((suggestion) => own.add(suggestion));
  return [
    ...instructions,
    ...named(source.symbols.filter((s) => s.kind === "macro")),
    ...(source.inMacro ? [keyword("ENDM", "end of macro"), keyword("LOCAL", "labels private to the macro")] : []),
    keyword("END", "end of program"),
    ...(source.openSegment ? [keyword("ASSUME", "which segment each register holds")] : []),
    ...closing,
  ];
}

/** What follows an instruction. */
function operand(
  op: string,
  operands: string[],
  word: string,
  source: Source,
  lines: readonly string[],
  line: number,
  explicit: boolean
): Suggestion[] {
  const index = operands.length - 1;
  const current = operands[index].toUpperCase();
  const find = (...kinds: SymbolKind[]) => source.symbols.filter((s) => kinds.includes(s.kind));
  const variables = (size: Size) =>
    named(size === 8 ? find("byte") : size === 16 ? find("word") : find("byte", "word", "dword"));
  const constants = () => named(find("constant"));
  const parameters = () => named(find("parameter"));
  const data = [keyword("@DATA", "segment of the variables")];

  if (word.startsWith("@")) return data;
  if (word.startsWith(".")) return [];

  if (JUMPS.test(op)) {
    if (index > 0) return [];
    // Nearest first: a jump usually goes somewhere close by.
    const near = (a: Symbol, b: Symbol) => Math.abs(a.line - line) - Math.abs(b.line - line);
    const labels = find("label", "parameter").sort(near);
    const procs = find("proc").sort(near);
    const targets = named(op === "CALL" ? [...procs, ...labels] : [...labels, ...procs]);
    return current ? targets : [...targets, keyword("SHORT"), keyword("NEAR"), keyword("FAR")];
  }

  if (op === "INT") {
    return index === 0 && !current ? INTERRUPTS.map(([label, detail]) => ({ label, detail, type: "constant" })) : [];
  }

  // Inside [ ]: only BX and BP can be the base, SI and DI the index.
  const open = current.lastIndexOf("[");
  if (open > current.lastIndexOf("]")) {
    const inside = current.slice(open);
    const names = [
      ...(/\bB[XP]\b/.test(inside) ? [] : ["BX", "BP"]),
      ...(/\b[SD]I\b/.test(inside) ? [] : ["SI", "DI"]),
    ];
    return [
      ...names.map((label): Suggestion => ({ label, type: "property", detail: "address register" })),
      ...variables(undefined),
      ...constants(),
    ];
  }

  if (/\b(BYTE|WORD|DWORD)$/.test(current)) return [keyword("PTR")];
  if (/\b(OFFSET|PTR)$/.test(current) || current.endsWith(":")) return variables(undefined);
  if (/[+\-*/(]$/.test(current)) return [...constants(), ...variables(undefined)];
  // The operand already has a word in it: nothing else goes after it.
  if (current && !/^(SHORT|NEAR|FAR)$/.test(current)) return [];

  const destination = describe(operands[0], source);
  const pointers = [keyword("BYTE PTR", "8-bit memory"), keyword("WORD PTR", "16-bit memory")];
  const offset = keyword("OFFSET", "address of a variable");

  if (TWO_OPERANDS.has(op)) {
    if (index === 0) {
      return [...parameters(), ...registers(undefined), ...(op === "MOV" ? segments(false) : []), ...variables(undefined), ...pointers];
    }
    if (index > 1) return [];
    if (destination.kind === "segment") return [...parameters(), ...registers(16), ...variables(16)];
    const size = destination.size;
    const memory = destination.kind === "memory";
    // Only one of the two can be in memory.
    const values = memory ? [] : variables(size);
    if (op === "XCHG") return [...parameters(), ...registers(size), ...values];
    const list = [
      ...parameters(),
      ...registers(size),
      ...(op === "MOV" && size !== 8 ? segments(true) : []),
      ...values,
      ...constants(),
      ...(size === 8 ? [] : [offset]),
      ...(op === "MOV" && size !== 8 && !memory ? data : []),
      ...(memory ? [] : pointers),
    ];
    if (op === "MOV" && operands[0].toUpperCase() === "AH" && explicit) {
      list.unshift(...functionsFor(lines, line).map(([label, detail]): Suggestion => ({ label, detail, type: "constant" })));
    }
    return list;
  }

  if (ONE_OPERAND.has(op)) return index ? [] : [...parameters(), ...registers(undefined), ...variables(undefined), ...pointers];
  if (op === "PUSH" || op === "POP") {
    if (index) return [];
    return [...parameters(), ...registers(16), ...segments(op === "PUSH"), ...variables(16), ...(op === "PUSH" ? constants() : [])];
  }
  if (SHIFTS.has(op)) {
    if (index === 0) return [...parameters(), ...registers(undefined), ...variables(undefined), ...pointers];
    return index === 1 ? [{ label: "CL", type: "property", detail: "shift count" }, ...parameters(), ...constants()] : [];
  }
  if (op === "LEA" || op === "LDS" || op === "LES") {
    return index === 0 ? registers(16) : index === 1 ? [...parameters(), ...variables(undefined)] : [];
  }
  if (op === "IN" || op === "OUT") {
    const accumulator = [keyword("AL"), keyword("AX")];
    const port = [keyword("DX", "port number"), ...constants()];
    return index > 1 ? [] : (op === "IN") === (index === 0) ? accumulator : port;
  }
  return []; // instructions that take nothing
}

/** What follows a directive, a macro's name, or a name being defined. */
function directive(first: string, rest: string, source: Source): Suggestion[] {
  const find = (...kinds: SymbolKind[]) => named(source.symbols.filter((s) => kinds.includes(s.kind)));
  const words = rest.split(/\s+/);
  const second = words[0].toUpperCase();

  if (first === ".MODEL") return rest ? [] : ["SMALL", "TINY", "MEDIUM", "COMPACT", "LARGE"].map((m) => keyword(m, "memory model"));
  if (first === "END") return rest ? [] : find("proc", "label");
  if (first.startsWith(".") || first === "ORG" || first === "LOCAL" || first === "ENDM") return [];

  const values = (type: string) => [
    ...find("constant"),
    ...(type === "DB" ? [] : [keyword("OFFSET", "address of a variable"), ...find("byte", "word", "dword")]),
  ];
  // `DB 10 DUP(?)`: DUP follows a count.
  const dup = (value: string) => (/(^|,)\s*[\w$]+\s+$/.test(value) ? [keyword("DUP", "repeat a value")] : []);
  if (DATA_TYPES.has(first)) return [...dup(rest), ...values(first)];

  if (source.symbols.some((s) => s.kind === "macro" && s.name.toUpperCase() === first)) {
    return [...registers(undefined), ...find("byte", "word", "constant")];
  }

  // `first` is a name; this is what it is.
  if (!rest) {
    const data = [keyword("DB", "byte"), keyword("DW", "word"), keyword("DD", "double word"), keyword("EQU", "constant")];
    const closing = source.openProc?.toUpperCase() === first ? [keyword("ENDP", "end of procedure")] : [];
    const blocks = [keyword("PROC", "procedure"), keyword("MACRO", "macro"), keyword("SEGMENT", "segment")];
    if (source.openSegment?.toUpperCase() === first) closing.push(keyword("ENDS", "end of segment"));
    if (source.section === "data") return data;
    if (source.flat) return [...closing, ...data, ...blocks];
    return [...closing, ...blocks, ...data];
  }
  if (second === "PROC") return words.length > 1 && words[1] ? [] : [keyword("NEAR"), keyword("FAR")];
  const value = rest.slice(second.length).trimStart();
  if (DATA_TYPES.has(second)) return [...dup(value), ...values(second)];
  if (second === "EQU") return values("DW");
  return [];
}

/** What the first operand is, to know what may sit beside it. */
function describe(operand: string, source: Source): { kind: "register" | "segment" | "memory" | "other"; size: Size } {
  const upper = operand.toUpperCase();
  if (R8.includes(upper)) return { kind: "register", size: 8 };
  if (R16.includes(upper)) return { kind: "register", size: 16 };
  if (SEGMENTS.includes(upper)) return { kind: "segment", size: 16 };
  const name = upper.match(/^(?:[CDES]S:)?([A-Z_?$][\w$@?]*)/)?.[1];
  const variable = source.symbols.find(
    (s) => s.name.toUpperCase() === name && (s.kind === "byte" || s.kind === "word" || s.kind === "dword")
  );
  const stated = upper.startsWith("BYTE") ? 8 : upper.startsWith("WORD") ? 16 : undefined;
  if (stated || variable || upper.includes("[")) {
    return { kind: "memory", size: stated ?? (variable?.kind === "byte" ? 8 : variable?.kind === "word" ? 16 : undefined) };
  }
  return { kind: "other", size: undefined };
}

/** The function numbers of whichever interrupt comes next. */
function functionsFor(lines: readonly string[], line: number) {
  for (let i = line + 1; i < lines.length; i += 1) {
    const match = lines[i].match(/^\s*(?:[\w$@?]+:\s*)?INT\s+([0-9A-F]+H?)/i);
    if (match) return DOS_FUNCTIONS[match[1].toUpperCase()] ?? [];
  }
  return DOS_FUNCTIONS["21H"];
}

/** Narrows to what starts with the typed word, written the way the user writes. */
function finish(word: string, options: Suggestion[], explicit: boolean, lowercaseFile: boolean): Suggestions | null {
  const typed = word.toLowerCase();
  const letter = word.match(/[a-z]/i)?.[0];
  const lower = letter ? letter === letter.toLowerCase() : lowercaseFile;
  const seen = new Set<string>();
  const matching: Suggestion[] = [];
  for (const option of options) {
    const key = option.label.toLowerCase();
    if (!key.startsWith(typed) || seen.has(key)) continue;
    seen.add(key);
    // Keywords follow the user's case; names keep their own, and so do numbers.
    if (own.has(option)) {
      const closing = option.label.match(/^(.*) (ENDP)$/);
      matching.push(closing && lower ? { ...option, label: `${closing[1]} endp` } : option);
    } else {
      matching.push(lower && !/^\d/.test(option.label) ? { ...option, label: key } : option);
    }
  }

  // What is already typed in full comes first, so Tab can't turn it into something else.
  const exact = matching.findIndex((option) => option.label.toLowerCase() === typed);
  if (exact >= 0) matching.unshift(...matching.splice(exact, 1));
  // A finished word needs no list. Two letters may still be on the way (in, int).
  if (!explicit && exact >= 0 && (matching.length === 1 || typed.length > 2)) return null;
  return matching.length ? { length: word.length, options: matching } : null;
}
