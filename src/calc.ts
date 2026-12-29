/** Integer expression evaluator behind the calculator, using assembler-style numbers. */
import { cp437Byte } from "./cp437";

export type Width = 8 | 16 | 32;

// Loosest binding first.
const LEVELS = [["|", "or"], ["^", "xor"], ["&", "and"], ["<<", ">>", "shl", "shr"], ["+", "-"], ["*", "/", "%", "mod"]];

function literal(word: string): bigint | null {
  if (/^[0-9][0-9a-f]*h$/i.test(word)) return BigInt(`0x${word.slice(0, -1)}`);
  if (/^0x[0-9a-f]+$/i.test(word) || /^0b[01]+$/i.test(word)) return BigInt(word);
  if (/^[01]+b$/i.test(word)) return BigInt(`0b${word.slice(0, -1)}`);
  if (/^[0-7]+[oq]$/i.test(word)) return BigInt(`0o${word.slice(0, -1)}`);
  if (/^[0-9]+d?$/i.test(word)) return BigInt(word.replace(/d$/i, ""));
  return null;
}

/** 'A' is 41h, 'AB' is 4142h, as in an assembler. */
function characters(text: string): bigint {
  let value = 0n;
  for (const char of text) {
    const byte = cp437Byte(char);
    if (byte === null) throw new Error(`'${char}' is not a DOS character`);
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

/**
 * Returns the result's bit pattern. Every step wraps to `width`; `signed`
 * decides how division and remainder read their operands.
 */
export function evaluate(source: string, width: Width, signed: boolean): bigint {
  const tokens = source.match(/'[^']*'|"[^"]*"|[0-9a-z_]+|<<|>>|\S/gi) ?? [];
  let at = 0;
  const peek = () => tokens[at]?.toLowerCase();
  const wrap = (value: bigint) => BigInt.asUintN(width, value);
  const read = (value: bigint) => (signed ? BigInt.asIntN(width, value) : value);

  const apply = (operator: string, a: bigint, b: bigint): bigint => {
    switch (operator) {
      case "|": case "or": return a | b;
      case "^": case "xor": return a ^ b;
      case "&": case "and": return a & b;
      case "<<": case "shl": return b >= BigInt(width) ? 0n : a << b;
      case ">>": case "shr": return a >> b;
      case "+": return a + b;
      case "-": return a - b;
      case "*": return a * b;
      default:
        if (b === 0n) throw new Error("Division by zero");
        return operator === "/" ? read(a) / read(b) : read(a) % read(b);
    }
  };

  const unary = (): bigint => {
    const token = tokens[at++];
    if (token === undefined) throw new Error("Unfinished expression");
    const word = token.toLowerCase();
    if (word === "-") return wrap(-unary());
    if (word === "+") return unary();
    if (word === "~" || word === "not") return wrap(~unary());
    if (word === "(") {
      const value = binary(0);
      if (tokens[at++] !== ")") throw new Error("Missing )");
      return value;
    }
    if (/^(['"]).+\1$/.test(token)) return wrap(characters(token.slice(1, -1)));
    const number = literal(token);
    if (number === null) throw new Error(`Unexpected '${token}'`);
    return wrap(number);
  };

  const binary = (level: number): bigint => {
    if (level === LEVELS.length) return unary();
    let value = binary(level + 1);
    while (LEVELS[level].includes(peek() ?? "")) {
      const operator = peek()!;
      at += 1;
      value = wrap(apply(operator, value, binary(level + 1)));
    }
    return value;
  };

  const result = binary(0);
  if (at < tokens.length) throw new Error(`Unexpected '${tokens[at]}'`);
  return result;
}
