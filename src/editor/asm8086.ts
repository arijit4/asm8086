import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import type { Extension } from "@codemirror/state";

const MNEMONICS = new Set([
  "MOV", "XCHG", "LEA", "LDS", "LES", "XLAT", "PUSH", "POP", "PUSHF", "POPF", "LAHF", "SAHF",
  "ADD", "ADC", "SUB", "SBB", "INC", "DEC", "NEG", "NOT", "CMP", "TEST",
  "AND", "OR", "XOR", "MUL", "IMUL", "DIV", "IDIV", "CBW", "CWD",
  "SHL", "SAL", "SHR", "SAR", "ROL", "ROR", "RCL", "RCR",
  "JMP", "CALL", "RET", "RETF", "LOOP", "LOOPE", "LOOPZ", "LOOPNE", "LOOPNZ", "JCXZ",
  "JA", "JAE", "JB", "JBE", "JC", "JE", "JZ", "JG", "JGE", "JL", "JLE", "JNA",
  "JNAE", "JNB", "JNBE", "JNC", "JNE", "JNG", "JNGE", "JNL", "JNLE", "JNO", "JNP",
  "JNS", "JNZ", "JO", "JP", "JPE", "JPO", "JS",
  "INT", "IRET", "CLC", "STC", "CMC", "CLD", "STD", "CLI", "STI", "NOP", "HLT",
  "MOVSB", "MOVSW", "LODSB", "LODSW", "STOSB", "STOSW", "SCASB", "SCASW", "CMPSB", "CMPSW",
  "REP", "REPE", "REPZ", "REPNE", "REPNZ",
  "AAA", "AAS", "AAM", "AAD", "DAA", "DAS", "IN", "OUT",
]);
const REGS = new Set(["AX", "CX", "DX", "BX", "SP", "BP", "SI", "DI", "AL", "CL", "DL", "BL", "AH", "CH", "DH", "BH", "ES", "CS", "SS", "DS"]);

const DIRECTIVES = new Set([
  "DB", "DW", "DD", "DQ", "DT", "PROC", "ENDP", "END", "ENDS", "EQU", "DUP",
  "ORG", "SEG", "ASSUME", "LABEL", "MACRO", "ENDM", "EVEN", "ALIGN",
  "INCLUDE", "PUBLIC", "EXTRN", "GROUP", "SEGMENT", "LOCAL",
]);

const TYPE_OPS = new Set(["BYTE", "WORD", "DWORD", "PTR", "OFFSET", "NEAR", "FAR", "SHORT", "TYPE", "LENGTH", "SIZE"]);

interface AsmState {
  labeled: boolean;
}

const BLOCK_OPENERS = new Set(["PROC", "SEGMENT", "MACRO"]);
const BLOCK_CLOSERS = new Set(["ENDP", "ENDS", "ENDM"]);
const SECTION_DIRECTIVES = new Set([".DATA", ".CODE", ".CONST", ".STACK"]);

export const ASM_COMPLETION_WORDS = [
  ...new Set([...MNEMONICS, ...REGS, ...DIRECTIVES, ...TYPE_OPS, ...SECTION_DIRECTIVES]),
];

function splitComment(line: string): [string, string] {
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === ";") {
      return [line.slice(0, i), line.slice(i)];
    }
  }
  return [line, ""];
}

function normalizeCode(code: string): string {
  let result = "";
  let quote: "'" | '"' | null = null;
  let pendingSpace = false;

  for (const char of code.trim()) {
    if (quote) {
      result += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      if (pendingSpace && result) result += " ";
      pendingSpace = false;
      quote = char;
      result += char;
    } else if (/\s/.test(char)) {
      pendingSpace = true;
    } else if (char === ",") {
      result = result.trimEnd();
      result += ",";
      pendingSpace = true;
    } else {
      if (pendingSpace && result) result += " ";
      pendingSpace = false;
      result += char;
    }
  }

  return result.trim();
}

const LABEL = /^([A-Za-z_.$?@][\w.$?@]*):(?!:)\s*(.*)$/;
const DATA_DEFINITION = /^([A-Za-z_.$?@][\w.$?@]*) (D[BWDQT]\b.*)$/i;
const INDENT = "    ";
/** Longer lines don't drag the trailing-comment column of their block out. */
const MAX_COMMENT_COLUMN = 40;

interface FormattedLine {
  indent: string;
  code: string;
  comment: string;
  closesBlock: boolean;
}

/** `label:` followed by an instruction gets one space; `ES:[DI]` is left alone. */
function splitLabel(code: string): string {
  const match = code.match(LABEL);
  if (!match || REGS.has(match[1].toUpperCase())) return code;
  return match[2] ? `${match[1]}: ${match[2]}` : `${match[1]}:`;
}

/** Runs of lines separated by blank lines. */
function blocks(lines: FormattedLine[]): FormattedLine[][] {
  const result: FormattedLine[][] = [[]];
  for (const line of lines) {
    if (!line.code && !line.comment) result.push([]);
    else result[result.length - 1].push(line);
  }
  return result;
}

/** Lines up the `DB`/`DW` column of neighbouring data definitions. */
function alignData(block: FormattedLine[]) {
  const definitions = block.flatMap((line) => {
    const match = line.code.match(DATA_DEFINITION);
    return match ? [{ line, name: match[1], rest: match[2] }] : [];
  });
  const width = Math.max(0, ...definitions.map((d) => d.name.length));
  for (const d of definitions) d.line.code = `${d.name.padEnd(width)} ${d.rest}`;
}

/**
 * Applies a predictable MASM-style layout. Only whitespace changes: instruction
 * text, quoted strings and comments are left as written.
 *
 * - directives and PROC/ENDP lines sit at their block's level
 * - everything inside a section or block is indented one step further,
 *   except labels, which stay one step out
 * - a PROC without an ENDP ends where the next one starts
 * - a comment on its own line follows the code below it
 * - trailing comments share one column per blank-line-separated block
 */
export function formatAssembly(source: string): string {
  /** Open PROC/SEGMENT/MACRO blocks, innermost last. */
  const open: Array<{ kind: string; name: string }> = [];
  let inSection = false;
  const sourceLines = source.split("\n");
  const terminated = new Set(
    sourceLines.flatMap((line) => {
      const match = splitComment(line)[0].match(/^\s*([^\s:]+)\s+ENDP\b/i);
      return match ? [match[1].toUpperCase()] : [];
    })
  );

  const lines = sourceLines.map((line): FormattedLine => {
    const [rawCode, rawComment] = splitComment(line);
    const code = splitLabel(normalizeCode(rawCode));
    const comment = rawComment.trim();
    if (!code) return { indent: "", code, comment, closesBlock: false };

    const words = code.split(" ");
    const first = words[0].toUpperCase();
    const second = words[1]?.toUpperCase() ?? "";
    const closesBlock = BLOCK_CLOSERS.has(first) || BLOCK_CLOSERS.has(second);
    const opener = BLOCK_OPENERS.has(second) ? second : BLOCK_OPENERS.has(first) ? first : null;
    const isDirective = first.startsWith(".") || first === "END";

    if (closesBlock) open.pop();
    if (isDirective || opener === "PROC") {
      // Close procedures that never say where they end.
      while (open.length) {
        const top = open[open.length - 1];
        if (top.kind !== "PROC" || terminated.has(top.name)) break;
        open.pop();
      }
    }

    const body = open.length || (inSection ? 1 : 0);
    let level = body;
    if (isDirective) level = 0;
    else if (closesBlock || opener) level = open.length;
    else if (LABEL.test(code)) level = Math.max(0, body - 1);

    if (SECTION_DIRECTIVES.has(first)) inSection = true;
    if (opener) open.push({ kind: opener, name: first });

    return { indent: INDENT.repeat(level), code, comment, closesBlock };
  });

  // A comment on its own line takes the indentation of the code it describes.
  let next: FormattedLine | undefined;
  let previousIndent = "";
  const indents = lines.map((line) => (line.code ? (previousIndent = line.indent) : previousIndent));
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (line.code) next = line;
    else if (line.comment) line.indent = !next || next.closesBlock ? indents[i] : next.indent;
  }

  for (const block of blocks(lines)) {
    alignData(block);
    const widths = block
      .filter((line) => line.code && line.comment)
      .map((line) => line.indent.length + line.code.length)
      .filter((width) => width <= MAX_COMMENT_COLUMN);
    const column = Math.max(0, ...widths);
    for (const line of block) {
      if (line.code && line.comment) line.code = line.code.padEnd(column - line.indent.length);
    }
  }

  return lines
    .map(({ indent, code, comment }) => {
      if (!code) return comment ? indent + comment : "";
      return `${indent}${code}${comment ? ` ${comment}` : ""}`;
    })
    .join("\n");
}

export const asm8086 = StreamLanguage.define<AsmState>({
  name: "asm8086",
  startState: () => ({ labeled: false }),
  token(stream, state) {
    if (stream.sol()) state.labeled = false;
    if (stream.eatSpace()) return null;

    if (stream.peek() === ";") {
      stream.skipToEnd();
      return "comment";
    }

    const ch = stream.peek();
    if (ch === "'" || ch === '"') {
      const q = stream.next();
      while (!stream.eol()) {
        const c = stream.next();
        if (c === q) {
          if (stream.peek() === q) stream.next(); // '' escape
          else break;
        }
      }
      return "string";
    }

    if ("[],()+-*".includes(ch ?? "")) {
      stream.next();
      return "punctuation";
    }

    if (!state.labeled) {
      const lm = stream.match(/^[A-Za-z_.$?][\w.$?]*\s*:/, true);
      if (lm) {
        state.labeled = true;
        return "labelName";
      }
    }

    // numeric literal: starts with a digit (decimal / hexH / binB / octO)
    if (ch && /\d/.test(ch)) {
      stream.match(/^[0-9][\w.]*/, true, true);
      return "number";
    }

    // word: directive, mnemonic, register, identifier
    if (ch && /[@A-Za-z_.$?]/.test(ch)) {
      const m = stream.match(/^[@A-Za-z_.$?][\w.$@?]*/, true);
      if (!m) {
        stream.next();
        return null;
      }
      const raw = stream.current();
      const w = raw.toUpperCase();
      if (raw.startsWith(".")) return "keyword";
      if (raw.startsWith("@")) return "keyword"; // @DATA etc
      if (MNEMONICS.has(w)) return "atom";
      if (REGS.has(w)) return "typeName";
      if (DIRECTIVES.has(w)) return "keyword";
      if (TYPE_OPS.has(w)) return "operator";
      return null;
    }

    stream.next();
    return null;
  },
  languageData: {
    commentTokens: { line: ";" },
  },
});

export interface AssemblyHighlightPart {
  text: string;
  className: string;
}

const traceHighlighter = tagHighlighter([
  { tag: tags.comment, class: "trace-asm-comment" },
  { tag: tags.string, class: "trace-asm-string" },
  { tag: tags.number, class: "trace-asm-number" },
  { tag: tags.keyword, class: "trace-asm-keyword" },
  { tag: tags.atom, class: "trace-asm-mnemonic" },
  { tag: tags.typeName, class: "trace-asm-register" },
  { tag: tags.labelName, class: "trace-asm-label" },
  { tag: tags.operator, class: "trace-asm-operator" },
  { tag: tags.punctuation, class: "trace-asm-punctuation" },
]);
const assemblyLineCache = new Map<string, AssemblyHighlightPart[]>();

export function highlightAssemblyLine(line: string): AssemblyHighlightPart[] {
  const cached = assemblyLineCache.get(line);
  if (cached) return cached;

  const parts: AssemblyHighlightPart[] = [];
  let position = 0;
  highlightTree(asm8086.parser.parse(line), traceHighlighter, (from, to, className) => {
    if (from > position) parts.push({ text: line.slice(position, from), className: "" });
    parts.push({ text: line.slice(from, to), className });
    position = to;
  });
  if (position < line.length) parts.push({ text: line.slice(position), className: "" });

  if (assemblyLineCache.size >= 512) assemblyLineCache.clear();
  assemblyLineCache.set(line, parts);
  return parts;
}

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: "var(--syn-comment)", fontStyle: "italic" },
  { tag: tags.string, color: "var(--syn-string)" },
  { tag: tags.number, color: "var(--syn-number)" },
  { tag: tags.keyword, color: "var(--syn-keyword)", fontWeight: "500" },
  { tag: tags.atom, color: "var(--syn-mnemonic)", fontWeight: "500" },
  { tag: tags.typeName, color: "var(--syn-register)" },
  { tag: tags.labelName, color: "var(--syn-label)" },
  { tag: tags.operator, color: "var(--syn-operator)" },
  { tag: tags.punctuation, color: "var(--syn-punctuation)" },
  { tag: tags.invalid, color: "var(--app-danger)" },
]);

export function asmLanguage(): Extension {
  return [asm8086, syntaxHighlighting(highlight)];
}
