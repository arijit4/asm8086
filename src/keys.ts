/**
 * Shortcuts as each system writes them. A combo is written once, with `Mod` for
 * Command on a Mac and Ctrl elsewhere, and `Ctrl` for the Control key itself.
 */
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

/** The Mac's modifier symbols, listed in the order it writes them. */
const MAC_SYMBOLS: Array<[name: string, symbol: string]> = [["Ctrl", "⌃"], ["Alt", "⌥"], ["Shift", "⇧"], ["Mod", "⌘"]];

/** Command+H hides the app and Control+Space changes the input source on a Mac. */
export const PAUSE_KEYS = isMac ? "Mod+." : "Ctrl+Space";

/** One entry for each key to press. */
export function keyParts(combo: string): string[] {
  const parts = combo.split("+");
  if (!isMac) return parts.map((part) => (part === "Mod" ? "Ctrl" : part));
  const key = parts[parts.length - 1];
  return [...MAC_SYMBOLS.filter(([name]) => parts.includes(name)).map(([, symbol]) => symbol), key];
}

export const keyLabel = (combo: string) => keyParts(combo).join(isMac ? "" : "+");

/** Whether the key that `Mod` stands for is held. */
export const holdsMod = (event: KeyboardEvent) => (isMac ? event.metaKey : event.ctrlKey || event.metaKey);
