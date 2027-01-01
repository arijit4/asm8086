import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ChevronsDownUp, FileCode2, Folder, FolderInput, FolderOpen, PanelLeftClose, PanelLeftOpen, RefreshCw } from "lucide-react";
import { copyText, showContextMenu } from "../contextMenu";
import type { FolderTree, TreeNode } from "../files";
import { cn } from "../utils";
import Splitter from "./Splitter";
import { Button, IconButton } from "./ui";
import { keyLabel } from "../keys";

const WIDTH_KEY = "emu8086.tree-width";
const DEFAULT_WIDTH = 220;
/** Room for the header and the "Open folder…" button, each on one line. */
const MIN_WIDTH = 200;
const clamp = (width: number) => Math.min(480, Math.max(MIN_WIDTH, width));

/** The folders leading to `path`, outermost first; `null` if it isn't listed. */
function foldersAbove(nodes: TreeNode[], path: string): string[] | null {
  for (const node of nodes) {
    if (node.path === path) return [];
    const inside = node.children && foldersAbove(node.children, path);
    if (inside) return [node.path, ...inside];
  }
  return null;
}

/** One vertical line per enclosing folder. */
const Guides = ({ depth }: { depth: number }) => (
  <span aria-hidden className="flex self-stretch">
    {Array.from({ length: depth }, (_, level) => (
      <span key={level} className="ml-[6px] w-[6px] border-l border-line" />
    ))}
  </span>
);

/**
 * Shows or hides the tree. One button in one place: at the start of the tab bar
 * while the tree is hidden, at the start of its header while it is shown.
 */
export function TreeToggle({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  const Icon = shown ? PanelLeftClose : PanelLeftOpen;
  return (
    <IconButton
      data-tree-toggle
      label={`${shown ? "Hide" : "Show"} file tree (${keyLabel("Mod+B")})`}
      aria-expanded={shown}
      onClick={() => {
        onToggle();
        // The keyboard follows the button to its other home.
        requestAnimationFrame(() => document.querySelector<HTMLElement>("[data-tree-toggle]")?.focus());
      }}
    >
      <Icon size={14} />
    </IconButton>
  );
}

interface Props {
  folder: FolderTree | null;
  /** path of the file in front */
  activePath?: string;
  /** `preview` for a single click, which only looks at the file */
  onOpenFile: (path: string, preview: boolean) => void;
  onOpenFolder: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

export default function FileTree({ folder, activePath, onOpenFile, onOpenFolder, onRefresh, onClose }: Props) {
  const [width, setWidth] = useState(() => clamp(Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH));
  // Folders start closed, as in other editors.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const dragStart = useRef(width);

  const resize = (next: number) => {
    setWidth(clamp(next));
    localStorage.setItem(WIDTH_KEY, String(clamp(next)));
  };

  // Show where the file in front lives.
  useEffect(() => {
    const above = folder && activePath ? foldersAbove(folder.tree, activePath) : null;
    if (folder && above) setExpanded((current) => new Set([...current, folder.path, ...above]));
  }, [activePath, folder?.path]);

  // A newly opened folder shows what is in it.
  useEffect(() => {
    if (folder) setExpanded((current) => new Set([...current, folder.path]));
  }, [folder?.path]);

  const toggle = (path: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const rows = (nodes: TreeNode[], depth: number) =>
    nodes.map((node) => {
      const isFolder = node.children !== undefined;
      const open = isFolder && expanded.has(node.path);
      const Chevron = open ? ChevronDown : ChevronRight;
      const Icon = isFolder ? (open ? FolderOpen : Folder) : FileCode2;
      return (
        <li key={node.path}>
          <button
            type="button"
            onClick={() => (isFolder ? toggle(node.path) : onOpenFile(node.path, true))}
            onDoubleClick={() => !isFolder && onOpenFile(node.path, false)}
            onContextMenu={(event) =>
              showContextMenu(event, [
                node.children
                  ? { text: open ? "Collapse" : "Expand", action: () => toggle(node.path) }
                  : { text: "Open", action: () => onOpenFile(node.path, false) },
                "separator",
                { text: "Copy path", action: () => copyText(node.path) },
                { text: "Copy name", action: () => copyText(node.name) },
              ])
            }
            aria-expanded={node.children ? open : undefined}
            aria-current={node.path === activePath ? "true" : undefined}
            title={node.path}
            className={cn(
              "flex h-6 w-full items-center gap-1 pl-2 pr-2 text-left text-xs hover:bg-hover",
              node.path === activePath ? "bg-hover text-fg" : "text-muted"
            )}
          >
            <Guides depth={depth} />
            {isFolder ? <Chevron size={12} className="shrink-0" /> : <span className="w-3 shrink-0" />}
            <Icon size={13} className={cn("shrink-0", isFolder && "text-accent")} />
            <span className="truncate">{node.name}</span>
          </button>
          {open && <ul>{rows(node.children!, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <>
      <aside
        onContextMenu={(event) => {
          if (event.defaultPrevented) return;
          showContextMenu(event, [
            { text: "Open folder…", action: onOpenFolder },
            { text: "Refresh", enabled: !!folder, action: onRefresh },
            "separator",
            { text: "Hide file tree", accelerator: "CmdOrCtrl+B", action: onClose },
          ]);
        }}
        aria-label="File tree" style={{ width }} className="flex min-h-0 shrink-0 flex-col bg-surface">
        <header className="flex h-[33px] shrink-0 items-center gap-0.5 border-b border-line px-1">
          <div data-tour="tree" className="flex shrink-0">
            <TreeToggle shown onToggle={onClose} />
          </div>
          <span className="min-w-0 flex-1 truncate pl-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Explorer
          </span>
          {folder && (
            <>
              <IconButton label="Collapse all folders" onClick={() => setExpanded(new Set([folder.path]))}>
                <ChevronsDownUp size={12} />
              </IconButton>
              <IconButton label="Refresh" onClick={onRefresh}>
                <RefreshCw size={12} />
              </IconButton>
              <IconButton label="Open another folder" onClick={onOpenFolder}>
                <FolderInput size={13} />
              </IconButton>
            </>
          )}
        </header>
        {!folder ? (
          <div className="p-3">
            <Button variant="outline" className="whitespace-nowrap" onClick={onOpenFolder}>
              <FolderInput size={13} /> Open folder…
            </Button>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            <ul>{rows([{ name: folder.name, path: folder.path, children: folder.tree }], 0)}</ul>
            {!folder.tree.length && <p className="px-3 py-2 text-xs text-muted">No .asm or .inc files here.</p>}
          </div>
        )}
      </aside>
      <div className="relative w-px shrink-0 bg-line">
        <Splitter
          dir="h"
          className="absolute inset-y-0 -left-[3px] !w-[7px]"
          onStart={() => (dragStart.current = width)}
          onDrag={(delta) => resize(dragStart.current + delta)}
          onReset={() => resize(DEFAULT_WIDTH)}
        />
      </div>
    </>
  );
}
