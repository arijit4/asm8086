/**
 * Where the cursor belongs once a line has been reformatted. The formatter only
 * changes spacing, so the cursor stays with the same characters.
 */
export function mapColumn(before: string, after: string, column: number): number {
  const typed = before.slice(0, column).replace(/\s/g, "").length;
  // Touching a character on its left, the cursor stays just after it.
  const attached = column > 0 && !/\s/.test(before[column - 1]);
  let seen = 0;
  for (let i = 0; i < after.length; i += 1) {
    if (/\s/.test(after[i])) continue;
    // Otherwise it goes just ahead of the next one.
    if (!attached && seen === typed) return i;
    seen += 1;
    if (attached && seen === typed) return i + 1;
  }
  return after.length;
}
