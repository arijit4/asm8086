/** One line about each instruction, shown beside its suggestion. Listed most used first. */
export const MNEMONIC_HELP: Record<string, string> = {
  MOV: "copy", INT: "call an interrupt", ADD: "add", SUB: "subtract", CMP: "compare",
  LEA: "load an address", JMP: "jump", INC: "add 1", DEC: "subtract 1", LOOP: "repeat CX times",
  PUSH: "put on the stack", POP: "take off the stack", CALL: "call a procedure", RET: "return",
  XOR: "exclusive or", AND: "bitwise and", OR: "bitwise or", NOT: "invert bits", TEST: "and, flags only",
  JE: "jump if equal", JNE: "jump if not equal", JZ: "jump if zero", JNZ: "jump if not zero",
  JG: "jump if greater", JGE: "jump if greater or equal", JL: "jump if less", JLE: "jump if less or equal",
  JA: "jump if above", JAE: "jump if above or equal", JB: "jump if below", JBE: "jump if below or equal",
  JC: "jump if carry", JNC: "jump if no carry", JCXZ: "jump if CX is 0", JS: "jump if negative",
  JNS: "jump if not negative", JO: "jump if overflow", JNO: "jump if no overflow",
  JP: "jump if parity", JNP: "jump if no parity", JPE: "jump if parity even", JPO: "jump if parity odd",
  JNA: "jump if not above", JNAE: "jump if below", JNB: "jump if not below", JNBE: "jump if above",
  JNG: "jump if not greater", JNGE: "jump if less", JNL: "jump if not less", JNLE: "jump if greater",
  MUL: "multiply", IMUL: "multiply, signed", DIV: "divide", IDIV: "divide, signed", NEG: "change sign",
  ADC: "add with carry", SBB: "subtract with borrow", XCHG: "swap",
  SHL: "shift left", SHR: "shift right", SAL: "shift left, signed", SAR: "shift right, signed",
  ROL: "rotate left", ROR: "rotate right", RCL: "rotate left through carry", RCR: "rotate right through carry",
  CBW: "AL to AX, signed", CWD: "AX to DX:AX, signed",
  LOOPE: "loop while equal", LOOPZ: "loop while zero", LOOPNE: "loop while not equal", LOOPNZ: "loop while not zero",
  PUSHF: "push the flags", POPF: "pop the flags", LAHF: "flags to AH", SAHF: "AH to flags",
  CLC: "clear carry", STC: "set carry", CMC: "flip carry", CLD: "count upwards", STD: "count downwards",
  CLI: "disable interrupts", STI: "enable interrupts", NOP: "do nothing", HLT: "halt",
  MOVSB: "copy a byte", MOVSW: "copy a word", LODSB: "load a byte", LODSW: "load a word",
  STOSB: "store a byte", STOSW: "store a word", SCASB: "search for a byte", SCASW: "search for a word",
  CMPSB: "compare bytes", CMPSW: "compare words",
  REP: "repeat CX times", REPE: "repeat while equal", REPZ: "repeat while zero",
  REPNE: "repeat while not equal", REPNZ: "repeat while not zero",
  XLAT: "table lookup", LDS: "load DS and offset", LES: "load ES and offset",
  RETF: "far return", IRET: "return from interrupt", IN: "read a port", OUT: "write a port",
  AAA: "adjust after add", AAS: "adjust after subtract", AAM: "adjust after multiply", AAD: "adjust before divide",
  DAA: "decimal adjust, add", DAS: "decimal adjust, subtract",
};

export const PREFIXES = new Set(["REP", "REPE", "REPZ", "REPNE", "REPNZ"]);
export const STRING_OPS = ["MOVSB", "MOVSW", "LODSB", "LODSW", "STOSB", "STOSW", "SCASB", "SCASW", "CMPSB", "CMPSW"];

/** The interrupts the emulator answers. */
export const INTERRUPTS: Array<[string, string]> = [
  ["21h", "DOS services"],
  ["10h", "screen"],
  ["16h", "keyboard"],
  ["20h", "end program"],
  ["3", "breakpoint"],
];

/** AH values, by the interrupt that reads them. */
export const DOS_FUNCTIONS: Record<string, Array<[string, string]>> = {
  "21H": [
    ["1", "read a key, echoed"], ["2", "print DL"], ["9", "print the $ string at DX"],
    ["0Ah", "read a line into DX"], ["4Ch", "end program"], ["6", "direct console I/O"],
    ["8", "read a key, no echo"], ["0Bh", "key waiting?"], ["0Ch", "clear input, then read"],
    ["2Ah", "date"], ["2Ch", "time"], ["25h", "set interrupt vector"], ["35h", "get interrupt vector"],
    ["30h", "DOS version"],
  ],
  "10H": [
    ["0Eh", "print AL"], ["2", "move the cursor"], ["3", "cursor position"], ["0", "set video mode"],
    ["6", "scroll up"], ["7", "scroll down"], ["0Ah", "write character"],
  ],
  "16H": [["0", "wait for a key"], ["1", "key waiting?"]],
};
