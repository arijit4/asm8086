/** Code page 437, the character set of DOS. Mirrors src-tauri/src/emulator/charset.rs. */
const LOW =
  "\u0000☺☻♥♦♣♠•◘○◙♂♀♪♫☼" +
  "►◄↕‼¶§▬↨↑↓→←∟↔▲▼";
const HIGH =
  "ÇüéâäàåçêëèïîìÄÅ" +
  "ÉæÆôöòûùÿÖÜ¢£¥₧ƒ" +
  "áíóúñÑªº¿⌐¬½¼¡«»" +
  "░▒▓│┤╡╢╖╕╣║╗╝╜╛┐" +
  "└┴┬├─┼╞╟╚╔╩╦╠═╬╧" +
  "╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀" +
  "αßΓπΣσµτΦΘΩδ∞φε∩" +
  "≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";

const printableAscii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join("");
const TABLE = LOW + printableAscii + "⌂" + HIGH;

/** The character a byte is displayed as. */
export const cp437Char = (byte: number): string => TABLE[byte & 0xff];

/** The byte for a character, or `null` if the code page doesn't have it. */
export function cp437Byte(char: string): number | null {
  if (char.length !== 1) return null;
  if (char.charCodeAt(0) < 128) return char.charCodeAt(0);
  const index = TABLE.indexOf(char);
  return index > 0 ? index : null;
}

/** Reads a legacy DOS text file; ASCII and control bytes are kept as they are. */
export const decodeCp437 = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => (b < 128 ? String.fromCharCode(b) : TABLE[b])).join("");

/** `null` if some character has no byte. */
export function encodeCp437(text: string): Uint8Array<ArrayBuffer> | null {
  const bytes: number[] = [];
  for (const char of text) {
    const byte = cp437Byte(char);
    if (byte === null || (char.charCodeAt(0) >= 128 && byte < 128)) return null;
    bytes.push(byte);
  }
  return new Uint8Array(bytes);
}
