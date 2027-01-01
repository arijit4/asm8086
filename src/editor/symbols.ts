/** What a source file defines, and where the cursor's line sits in it. */

export type SymbolKind = "byte" | "word" | "dword" | "constant" | "label" | "proc" | "macro" | "parameter";

export interface Symbol {
  name: string;
  kind: SymbolKind;
  /** index of the line that defines it */
  line: number;
  detail: string;
}

export interface Source {
  symbols: Symbol[];
  /** what the cursor's line is in; "top" before any section directive */
  section: "top" | "data" | "code";
  /** an `ORG` program without segments, where data and code mix */
  flat: boolean;
  openProc: string | null;
  /** the segment not yet closed by ENDS */
  openSegment: string | null;
  inMacro: boolean;
  /** the file writes its instructions in lower case */
  lowercase: boolean;
}

/** `text` with string contents blanked, or `null` if it ends in a string or comment. */
export function stripped(text: string): string | null {
  let quote = "";
  let out = "";
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = "";
      out += quote ? "_" : char;
    } else if (char === ";") {
      return null;
    } else {
      if (char === "'" || char === '"') quote = char;
      out += char;
    }
  }
  return quote ? null : out;
}

/** A line without its comment. */
function codeOf(line: string) {
  let quote = "";
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === "'" || char === '"') quote = char;
    else if (char === ";") return line.slice(0, i);
  }
  return line;
}

const NAME = "[A-Za-z_?$][\\w$@?]*";
const LABEL = new RegExp(`^\\s*(${NAME})\\s*:(.*)$`);
const DATA = new RegExp(`^\\s*(${NAME})\\s+(DB|DW|DD)\\b\\s*(.*)$`, "i");
const CONSTANT = new RegExp(`^\\s*(${NAME})(?:\\s+EQU\\b|\\s*=)\\s*(.*)$`, "i");
const BLOCK = new RegExp(`^\\s*(${NAME})\\s+(PROC|ENDP|MACRO)\\b\\s*(.*)$`, "i");

const SEGMENT = new RegExp(`^\\s*(${NAME})\\s+SEGMENT\\b`, "i");

const DATA_KIND = { DB: "byte", DW: "word", DD: "dword" } as const;

const LIBRARY_INCLUDE = /^\s*include\s+["'<]?(?:asm|emu)8086\.inc\b/i;
/** What `INCLUDE 'asm8086.inc'` (or `'emu8086.inc'`) brings: macros, and procedures asked for with `DEFINE_`. */
const LIBRARY_MACROS = ["PRINT", "PRINTN", "PUTC", "GOTOXY", "CURSOROFF", "CURSORON"];
const LIBRARY_PROCS = ["PRINT_STRING", "PTHIS", "GET_STRING", "CLEAR_SCREEN", "SCAN_NUM", "PRINT_NUM", "PRINT_NUM_UNS"];

const short = (text: string) => (text.length > 24 ? `${text.slice(0, 23)}…` : text);

/** Reads the whole file, leaving out the line being typed. */
export function analyse(lines: readonly string[], cursor: number): Source {
  const symbols: Symbol[] = [];
  const known = new Set<string>();
  const add = (name: string, kind: SymbolKind, line: number, detail: string) => {
    if (known.has(name.toUpperCase())) return;
    known.add(name.toUpperCase());
    symbols.push({ name, kind, line, detail });
  };

  let section: Source["section"] = "top";
  let atCursor: Source["section"] = "top";
  let openProc: string | null = null;
  let openSegment: string | null = null;
  let segmentAtCursor: string | null = null;
  let procAtCursor: string | null = null;
  let macro: { from: number; names: Array<{ name: string; line: number; detail: string }> } | null = null;
  let parameters: Array<{ name: string; line: number; detail: string }> = [];
  let inMacro = false;
  let org = false;
  let hasData = false;
  let lower = 0;
  let upper = 0;

  for (let index = 0; index < lines.length; index += 1) {
    if (index === cursor) {
      atCursor = section;
      procAtCursor = openProc;
      segmentAtCursor = openSegment;
      inMacro = macro !== null;
    }
    let code = codeOf(lines[index]);
    const directive = code.trim().split(/\s+/)[0].toUpperCase();
    if (directive === ".DATA" || directive === ".CONST") {
      section = "data";
      hasData = true;
    } else if (directive === ".CODE") section = "code";
    else if (/^\s*(\S+\s+)?ENDS\b/i.test(code)) openSegment = null;
    else if (directive === "ORG" || directive === ".ORG") org = true;
    else if (directive === "ENDM" && macro) {
      if (cursor > macro.from && cursor < index) parameters = macro.names;
      macro = null;
    } else if (directive === "LOCAL" && macro) {
      for (const name of code.trim().slice(5).split(",")) {
        if (name.trim()) macro.names.push({ name: name.trim(), line: index, detail: "local label" });
      }
    }

    const written = code.match(/^\s*(?:[\w$@?]+:\s*)?(mov|add|sub|cmp|int|lea|jmp)\b/i)?.[1];
    if (written && index !== cursor) {
      if (written === written.toLowerCase()) lower += 1;
      else upper += 1;
    }
    if (index === cursor) continue;

    const label = code.match(LABEL);
    if (label) {
      // `msg: db 1` names a variable, not a place in the code.
      const variable = label[2].match(/^\s*(DB|DW|DD)\b\s*(.*)$/i);
      if (variable) {
        const type = variable[1].toUpperCase() as keyof typeof DATA_KIND;
        add(label[1], DATA_KIND[type], index, `${type} ${short(variable[2])}`);
        continue;
      }
      if (!macro) add(label[1], "label", index, `label, line ${index + 1}`);
      code = label[2];
    }

    let match: RegExpMatchArray | null;
    if ((match = code.match(SEGMENT))) {
      add(match[1], "constant", index, "segment");
      openSegment = match[1];
    } else if ((match = code.match(DATA))) {
      const type = match[2].toUpperCase() as keyof typeof DATA_KIND;
      add(match[1], DATA_KIND[type], index, `${type} ${short(match[3].trim())}`);
    } else if ((match = code.match(CONSTANT))) {
      add(match[1], "constant", index, `= ${short(match[2].trim())}`);
    } else if ((match = code.match(BLOCK))) {
      const [, name, kind, rest] = match;
      if (kind.toUpperCase() === "PROC") {
        add(name, "proc", index, `procedure, line ${index + 1}`);
        openProc = name;
      } else if (kind.toUpperCase() === "ENDP") {
        openProc = null;
      } else {
        add(name, "macro", index, short(`macro ${rest.trim()}`.trim()));
        macro = {
          from: index,
          names: rest.split(",").map((p) => p.trim()).filter(Boolean).map((p) => ({ name: p, line: index, detail: `parameter of ${name}` })),
        };
      }
    }
  }
  if (cursor >= lines.length) {
    atCursor = section;
    procAtCursor = openProc;
    segmentAtCursor = openSegment;
  }
  // After the file's own names, so that those win.
  if (lines.some((text) => LIBRARY_INCLUDE.test(text))) {
    for (const name of LIBRARY_MACROS) add(name, "macro", -1, "built-in library");
    for (const name of LIBRARY_PROCS) {
      add(`DEFINE_${name}`, "macro", -1, "built-in library");
      const wanted = new RegExp(`^\\s*DEFINE_${name}\\s*(;|$)`, "i");
      const at = lines.findIndex((text) => wanted.test(text));
      if (at >= 0) add(name, "proc", at, "built-in library");
    }
  }

  // A macro still being written has no ENDM yet.
  if (macro && cursor > macro.from) parameters = macro.names;
  for (const p of parameters) add(p.name, "parameter", p.line, p.detail);

  const flat = org && !hasData;
  return {
    symbols,
    section: flat ? "top" : atCursor,
    flat,
    openProc: procAtCursor,
    openSegment: segmentAtCursor,
    inMacro,
    lowercase: lower > upper,
  };
}
