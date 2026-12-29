/**
 * What to suggest while typing. Deliberately quiet: only words that start with
 * what was typed, only the kind that fits that position in the line, and nothing
 * inside numbers, strings or comments.
 */
import { DIRECTIVES, MNEMONICS, REGS, SECTION_DIRECTIVES, TYPE_OPS } from "./asm8086";

export type SuggestionKind = "keyword" | "variable";

export interface Suggestions {
  /** how many characters before the cursor get replaced */
  length: number;
  options: Array<{ label: string; type: SuggestionKind }>;
}

const DOT_DIRECTIVES = [".MODEL", ...SECTION_DIRECTIVES];
const PREFIXES = new Set(["REP", "REPE", "REPZ", "REPNE", "REPNZ"]);
/** Written after a name: `msg DB`, `main PROC`, `count EQU`. */
const AFTER_NAME = ["DB", "DW", "DD", "EQU", "PROC", "ENDP"];
const JUMPS = /^(J[A-Z]+|CALL|LOOP[A-Z]*)$/;
const STRING_OPS = /^(MOVS|LODS|STOS|SCAS|CMPS)[BW]$/;
const WORD = /[\w.$@?]*$/;

/** Names the source defines: labels, procedures, variables and constants. */
function symbols(lines: Iterable<string>) {
  const names = new Set<string>();
  for (const line of lines) {
    const code = line.split(";")[0];
    const match =
      code.match(/^\s*([A-Za-z_?$][\w$@?]*):/) ??
      code.match(/^\s*([A-Za-z_?$][\w$@?]*)\s+(?:DB|DW|DD|EQU|PROC|LABEL)\b/i);
    if (match && !MNEMONICS.has(match[1].toUpperCase())) names.add(match[1]);
  }
  return names;
}

/** True when the end of `text` is inside quotes or after a `;`. */
function inStringOrComment(text: string) {
  let quote = "";
  for (const char of text) {
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === "'" || char === '"') quote = char;
    else if (char === ";") return true;
  }
  return quote !== "";
}

export function suggest(before: string, lines: Iterable<string>, explicit = false): Suggestions | null {
  if (inStringOrComment(before)) return null;
  const word = before.match(WORD)![0];
  // `100h`, `0Ah`, `1010b` are numbers, not the start of a mnemonic.
  if (/^\d/.test(word)) return null;
  if (!explicit && word.length < (word.startsWith(".") || word.startsWith("@") ? 1 : 2)) return null;

  // The words ahead of this one on the line, without any leading label.
  const ahead = before.slice(0, before.length - word.length).replace(/^\s*[\w$@?]+:/, "");
  const tokens = ahead.split(/[\s,[\]()+\-*]+/).filter(Boolean).map((token) => token.toUpperCase());
  const repeated = PREFIXES.has(tokens[0]);
  while (PREFIXES.has(tokens[0])) tokens.shift();
  const [first, second] = tokens;

  let keywords: string[] = [];
  let names: Iterable<string> = [];
  if (word.startsWith(".")) {
    if (!first) keywords = DOT_DIRECTIVES;
  } else if (word.startsWith("@")) {
    keywords = ["@DATA"];
  } else if (!first) {
    keywords = repeated ? [...MNEMONICS].filter((name) => STRING_OPS.test(name)) : [...MNEMONICS, "END"];
  } else if (MNEMONICS.has(first)) {
    if (first === "INT") return null;
    names = symbols(lines);
    keywords = JUMPS.test(first) ? ["SHORT", "NEAR", "FAR"] : [...REGS, ...TYPE_OPS];
  } else if (first === "END" || DIRECTIVES.has(first) || first.startsWith(".")) {
    if (first === "END") names = symbols(lines);
  } else if (!second) {
    keywords = AFTER_NAME;
  } else {
    // Inside a definition: `buffer DB 10 DUP(?)`, `size EQU OFFSET msg`.
    names = symbols(lines);
    keywords = ["DUP", "OFFSET"];
  }

  const typed = word.toLowerCase();
  const lower = word !== "" && word === typed;
  const candidates = [
    ...keywords.map((label) => ({ label: lower ? label.toLowerCase() : label, type: "keyword" as const })),
    ...[...names].map((label) => ({ label, type: "variable" as const })),
  ];
  // A finished word needs no suggestion, even if longer ones share its start.
  if (!explicit && candidates.some((option) => option.label.toLowerCase() === typed)) return null;

  const options = candidates
    .filter((option) => option.label.toLowerCase().startsWith(typed))
    .sort((a, b) => a.label.length - b.label.length || a.label.localeCompare(b.label));
  return options.length ? { length: word.length, options } : null;
}
