/**
 * Replacement text in regex mode. CodeMirror understands `$1` and `$&`; this
 * also takes `\1` and `$0`, as other editors do.
 */
import { SearchQuery } from "@codemirror/search";

/** `match` is the regular expression's result: the whole match, then each group. */
export function expandReplacement(template: string, match: ArrayLike<string | undefined>): string {
  return template.replace(/\\([nrt\\]|\d)|\$(\$|&|\d+)/g, (found, escape: string, reference: string) => {
    if (escape !== undefined) {
      if (escape === "n") return "\n";
      if (escape === "r") return "\r";
      if (escape === "t") return "\t";
      if (escape === "\\") return "\\";
      const group = Number(escape);
      return group < match.length ? (match[group] ?? "") : found;
    }
    if (reference === "$") return "$";
    if (reference === "&" || reference === "0") return match[0] ?? "";
    // `$12` is group 1 followed by "2" when there is no twelfth group.
    for (let length = reference.length; length > 0; length -= 1) {
      const group = Number(reference.slice(0, length));
      if (group > 0 && group < match.length) return (match[group] ?? "") + reference.slice(length);
    }
    return found;
  });
}

interface RegExpQuery {
  spec: { replace: string };
  getReplacement: (result: { match: RegExpMatchArray }) => string;
}

/** The search panel builds its own queries, so the rule is changed for all of them. */
export function installRegexReplace() {
  // `create` isn't in the typings; without it the library's own rules stay.
  const query = new SearchQuery({ search: "x", regexp: true }) as unknown as { create?: () => RegExpQuery };
  if (!query.create) return;
  const prototype = Object.getPrototypeOf(query.create()) as RegExpQuery;
  prototype.getReplacement = function (this: RegExpQuery, result) {
    return expandReplacement(this.spec.replace, result.match);
  };
}
