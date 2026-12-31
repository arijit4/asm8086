/** Ctrl+P: type part of a name to reach any open, recent or folder file. */
import { useEffect, useRef, useState } from "react";
import { FileCode2 } from "lucide-react";
import { recentFiles, type FolderTree, type RecentFile, type TreeNode } from "../files";
import { docName, type Workspace } from "../useWorkspace";
import { cn } from "../utils";

const SHOWN = 50;

interface Entry {
  key: string;
  name: string;
  /** where it is */
  detail: string;
  group: "open" | "recent" | "folder";
  open: () => void;
}

const LABELS = { open: "open", recent: "recently opened", folder: "in folder" };

const filesIn = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap((node) => (node.children ? filesIn(node.children) : [node]));

const parent = (path: string) => path.replace(/[\\/][^\\/]*$/, "");

/** Whether every letter of `query` appears in `text`, in order. */
function inOrder(query: string, text: string) {
  let at = 0;
  for (const letter of text) if (letter === query[at]) at += 1;
  return at === query.length;
}

/** Lower is better; `null` for no match. */
function score(query: string, entry: Entry): number | null {
  const name = entry.name.toLowerCase();
  if (name.startsWith(query)) return 0;
  if (name.includes(query)) return 1;
  if (inOrder(query, name)) return 2;
  return inOrder(query, `${entry.detail}/${name}`.toLowerCase().replace(/\\/g, "/")) ? 3 : null;
}

export default function QuickOpen({ workspace: ws, folder, onClose }: { workspace: Workspace; folder: FolderTree | null; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState(0);
  const [recent, setRecent] = useState<RecentFile[]>([]);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    recentFiles().then(setRecent, (error: unknown) => console.warn("Unable to list recent files.", error));
  }, []);

  const seen = new Set<string>();
  const entries: Entry[] = [];
  const add = (entry: Entry) => {
    if (seen.has(entry.key)) return;
    seen.add(entry.key);
    entries.push(entry);
  };
  // Last used first, so Ctrl+P then Enter goes back to where you were.
  for (const doc of ws.byLastUse()) {
    add({
      key: doc.file?.path ?? `doc:${doc.id}`,
      name: docName(doc),
      detail: doc.file?.path ? parent(doc.file.path) : "",
      group: "open",
      open: () => {
        ws.pin(doc.id);
        ws.activate(doc.id);
      },
    });
  }
  const byPath = (path: string, name: string, group: Entry["group"]) =>
    add({ key: path, name, detail: parent(path), group, open: () => void ws.openPath(path) });
  for (const file of recent) byPath(file.path, file.name, "recent");
  if (folder) for (const file of filesIn(folder.tree)) byPath(file.path, file.name, "folder");

  const wanted = query.trim().toLowerCase().replace(/\\/g, "/");
  const matches = !wanted
    ? entries.slice(0, SHOWN)
    : entries
        .map((entry) => ({ entry, rank: score(wanted, entry) }))
        .filter((found): found is { entry: Entry; rank: number } => found.rank !== null)
        .sort((a, b) => a.rank - b.rank)
        .slice(0, SHOWN)
        .map((found) => found.entry);
  const at = Math.min(picked, Math.max(0, matches.length - 1));

  useEffect(() => {
    listRef.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const choose = (entry: Entry | undefined) => {
    if (!entry) return;
    onClose();
    entry.open();
  };

  return (
    <div className="fixed inset-0 z-[200]" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-label="Go to file"
        className="mx-auto mt-12 flex max-h-[60vh] w-[min(34rem,calc(100%-2rem))] flex-col overflow-hidden rounded-lg border border-line bg-surface shadow-2xl shadow-black/30"
      >
        <input
          autoFocus
          value={query}
          placeholder="Go to file…"
          aria-label="Go to file"
          spellCheck={false}
          onChange={(event) => {
            setQuery(event.target.value);
            setPicked(0);
          }}
          onBlur={(event) => event.target.focus()}
          onKeyDown={(event) => {
            const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
            if (step && matches.length) setPicked((at + step + matches.length) % matches.length);
            else if (event.key === "Enter") choose(matches[at]);
            else if (event.key === "Escape") onClose();
            else if (event.key !== "Tab") return;
            event.preventDefault();
            event.stopPropagation();
          }}
          className="shrink-0 border-b border-line bg-transparent px-3 py-2.5 text-xs outline-none placeholder:text-faint"
        />
        <ul ref={listRef} role="listbox" className="min-h-0 overflow-y-auto p-1">
          {matches.map((entry, index) => (
            <li
              key={entry.key}
              role="option"
              aria-selected={index === at}
              title={entry.detail ? `${entry.detail}\\${entry.name}` : entry.name}
              onPointerMove={() => index !== at && setPicked(index)}
              // Before the input loses the keyboard.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(entry)}
              className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs", index === at && "bg-hover")}
            >
              <FileCode2 size={13} className="shrink-0 text-muted" />
              <span className="shrink-0">{entry.name}</span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-faint">{entry.detail}</span>
              <span className="shrink-0 text-[10px] text-muted">{LABELS[entry.group]}</span>
            </li>
          ))}
          {!matches.length && <li className="px-2 py-1.5 text-xs text-muted">No matching files.</li>}
        </ul>
      </div>
    </div>
  );
}
