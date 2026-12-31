import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Columns2, Plus, Rows2, X } from "lucide-react";
import { copyText, showContextMenu } from "../contextMenu";
import { computeLayout, type Divider, type Rect } from "../layout";
import { docName, isDirty, MAX_PANES, type DropZone, type Workspace } from "../useWorkspace";
import { cn } from "../utils";
import Splitter from "./Splitter";
import { IconButton } from "./ui";

/** Private drag type, so CodeMirror doesn't take a dropped tab for text. */
const TAB_TYPE = "application/x-asm8086-tab";
/** tab bar height including its border */
const TABS = 33;
const DIVIDER = 7;

const percent = (fraction: number) => `${fraction * 100}%`;

/** The outer quarter of each side splits; the middle moves the tab into the pane. */
function zoneAt(event: React.DragEvent): DropZone {
  const box = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width;
  const y = (event.clientY - box.top) / box.height;
  const edges: [DropZone, number][] = [
    ["left", x],
    ["right", 1 - x],
    ["top", y],
    ["bottom", 1 - y],
  ];
  const [zone, distance] = edges.reduce((a, b) => (b[1] < a[1] ? b : a));
  return distance < 0.25 ? zone : "center";
}

const PREVIEW: Record<DropZone, string> = {
  center: "inset-0",
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  top: "inset-x-0 top-0 h-1/2",
  bottom: "inset-x-0 bottom-0 h-1/2",
};

/**
 * Tab bars, editors and dividers are all positioned within one box, and editors
 * are keyed by document, so changing the layout or moving a tab never remounts
 * one: cursor and undo history survive.
 */
export default function EditorArea({
  workspace: ws,
  renderEditor,
  leading,
}: {
  /** shown before the tabs of the top-left pane */
  leading?: ReactNode;
  workspace: Workspace;
  renderEditor: (docId: number) => ReactNode;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const dragStart = useRef<number[]>([]);
  const layout = computeLayout(ws.layout);
  // An editor is built the first time its tab is shown, so opening a big folder
  // stays quick; after that it stays, keeping its undo history.
  const shown = useRef(new Set<number>());
  for (const pane of ws.panes) shown.current.add(pane.active);
  useEffect(() => {
    boxRef.current
      ?.querySelectorAll('[role="tab"][aria-selected="true"]')
      .forEach((tab) => tab.scrollIntoView({ block: "nearest", inline: "nearest" }));
  }, [ws.activeId]);
  /** The tab being dragged, and what it is over. */
  const [dragged, setDragged] = useState<number | null>(null);
  const [target, setTarget] = useState<{ pane: number; zone: DropZone } | null>(null);
  const endDrag = () => {
    setDragged(null);
    setTarget(null);
  };
  const zoneFor = (event: React.DragEvent, pane: number): DropZone =>
    dragged !== null && ws.canSplitWith(dragged, pane) ? zoneAt(event) : "center";

  const paneStyle = (rect: Rect, part: "tabs" | "editor"): CSSProperties => ({
    left: percent(rect.x),
    width: percent(rect.w),
    top: part === "tabs" ? percent(rect.y) : `calc(${percent(rect.y)} + ${TABS}px)`,
    height: part === "tabs" ? TABS : `calc(${percent(rect.h)} - ${TABS}px)`,
  });

  const dividerStyle = ({ split, area, offset }: Divider): CSSProperties =>
    split.direction === "row"
      ? {
          left: `calc(${percent(area.x + offset * area.w)} - ${DIVIDER / 2}px)`,
          width: DIVIDER,
          top: percent(area.y),
          height: percent(area.h),
        }
      : {
          top: `calc(${percent(area.y + offset * area.h)} - ${DIVIDER / 2}px)`,
          height: DIVIDER,
          left: percent(area.x),
          width: percent(area.w),
        };

  const resize = ({ split, index, area }: Divider, delta: number) => {
    const box = boxRef.current;
    if (!box) return;
    const sizes = [...dragStart.current];
    const total = sizes.reduce((a, b) => a + b, 0);
    const length = split.direction === "row" ? box.clientWidth * area.w : box.clientHeight * area.h;
    const pair = sizes[index - 1] + sizes[index];
    const least = pair * 0.15;
    const next = Math.min(pair - least, Math.max(least, sizes[index - 1] + (delta / length) * total));
    sizes[index - 1] = next;
    sizes[index] = pair - next;
    ws.resize(split.id, sizes);
  };

  const drop = (event: React.DragEvent, pane: number, before: number | null) => {
    const id = event.dataTransfer.getData(TAB_TYPE);
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    endDrag();
    ws.moveTab(Number(id), pane, before);
  };
  const allowDrop = (event: React.DragEvent) => {
    if (event.dataTransfer.types.includes(TAB_TYPE)) event.preventDefault();
  };

  return (
    <div ref={boxRef} className="relative h-full min-h-0 min-w-0 overflow-hidden">
      {ws.panes.map((pane, index) => (
          <div
            key={pane.id}
            style={paneStyle(layout.panes.get(pane.id)!, "tabs")}
            className="absolute flex min-w-0 items-stretch border-b border-line bg-surface"
          >
            {layout.panes.get(pane.id)!.x === 0 && layout.panes.get(pane.id)!.y === 0 && leading && (
              <div data-tour="tree" className="flex shrink-0 items-center border-r border-line px-1">{leading}</div>
            )}
            <div
              role="tablist"
              data-tour="tabs"
              onWheel={(event) => (event.currentTarget.scrollLeft += event.deltaY)}
              className="flex min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]"
              onDragOver={allowDrop}
              onDrop={(event) => drop(event, index, null)}
              onDoubleClick={(event) => {
                if (event.target !== event.currentTarget) return;
                ws.focusPane(index);
                ws.newFile();
              }}
            >
              {pane.tabs.map((id) => {
                const doc = ws.docs.find((d) => d.id === id)!;
                const selected = pane.active === id;
                const name = docName(doc);
                return (
                  <div
                    key={id}
                    draggable
                    onDragStart={(event) => {
                      event.dataTransfer.setData(TAB_TYPE, String(id));
                      setDragged(id);
                    }}
                    onDragEnd={endDrag}
                    onDragOver={allowDrop}
                    onContextMenu={(event) => {
                      const others = pane.tabs.filter((tab) => tab !== id);
                      const path = doc.file?.path;
                      showContextMenu(event, [
                        { text: "Close", accelerator: "CmdOrCtrl+W", action: () => ws.close(id) },
                        {
                          text: "Close others",
                          enabled: others.length > 0,
                          action: async () => {
                            for (const other of others) await ws.close(other);
                          },
                        },
                        "separator",
                        { text: "Save", accelerator: "CmdOrCtrl+S", action: () => ws.save(id) },
                        { text: "Save as…", accelerator: "CmdOrCtrl+Shift+S", action: () => ws.saveAs(id) },
                        "separator",
                        ...(["row", "column"] as const).map((direction) => ({
                          text: direction === "row" ? "Split right" : "Split down",
                          enabled: ws.panes.length < MAX_PANES,
                          action: () => {
                            ws.activate(id);
                            ws.split(direction);
                          },
                        })),
                        "separator",
                        { text: "Copy path", enabled: !!path, action: () => copyText(path!) },
                      ]);
                    }}
                    onDoubleClick={() => ws.pin(id)}
                    onDrop={(event) => drop(event, index, id)}
                    onAuxClick={(event) => {
                      if (event.button === 1) void ws.close(id);
                    }}
                    title={doc.file?.path ?? name}
                    className={cn(
                      "group flex h-8 max-w-48 shrink-0 items-center gap-1 border-r border-line pr-1 text-xs",
                      selected ? "bg-bg text-fg" : "text-muted hover:bg-hover",
                      selected && index === ws.focused && "shadow-[inset_0_2px_0_var(--app-accent)]"
                    )}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => ws.activate(id)}
                      className={cn("h-full min-w-0 truncate pl-3 pr-1", doc.preview && "italic")}
                    >
                      {name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void ws.close(id)}
                      aria-label={`Close ${name}`}
                      title={isDirty(doc) ? "Unsaved changes. Close" : "Close"}
                      className="relative grid h-5 w-5 shrink-0 place-items-center rounded hover:bg-hover"
                    >
                      {isDirty(doc) && <span className="h-1.5 w-1.5 rounded-full bg-warn group-hover:hidden" />}
                      <X
                        size={12}
                        className={cn(
                          isDirty(doc) ? "hidden group-hover:block" : !selected && "opacity-0 group-hover:opacity-100"
                        )}
                      />
                    </button>
                  </div>
                );
              })}
              <IconButton
                label="New file"
                className="my-0.5 ml-1"
                onClick={() => {
                  ws.focusPane(index);
                  ws.newFile();
                }}
              >
                <Plus size={13} />
              </IconButton>
            </div>
            <div data-tour="tabs" className="flex shrink-0 items-center px-1">
              {(["row", "column"] as const).map((direction) => (
                <IconButton
                  key={direction}
                  label={direction === "row" ? "Split right" : "Split down"}
                  disabled={ws.panes.length >= MAX_PANES}
                  onClick={() => {
                    ws.focusPane(index);
                    ws.split(direction);
                  }}
                >
                  {direction === "row" ? <Columns2 size={13} /> : <Rows2 size={13} />}
                </IconButton>
              ))}
            </div>
          </div>
      ))}

      {layout.dividers.map((divider) => {
        const row = divider.split.direction === "row";
        return (
          <div key={`${divider.split.id}-${divider.index}`} className="absolute z-10" style={dividerStyle(divider)}>
            <span className={cn("absolute bg-line", row ? "inset-y-0 left-[3px] w-px" : "inset-x-0 top-[3px] h-px")} />
            <Splitter
              dir={row ? "h" : "v"}
              className={cn("absolute inset-0", row ? "w-full" : "h-full")}
              onStart={() => (dragStart.current = divider.split.sizes)}
              onDrag={(delta) => resize(divider, delta)}
              onReset={() => ws.resize(divider.split.id, divider.split.sizes.map(() => 1))}
            />
          </div>
        );
      })}

      {ws.docs.map((doc) => {
        const index = ws.panes.findIndex((pane) => pane.tabs.includes(doc.id));
        if (index < 0 || !shown.current.has(doc.id)) return null;
        return (
          <div
            key={doc.id}
            style={paneStyle(layout.panes.get(ws.panes[index].id)!, "editor")}
            data-doc={doc.id}
            data-tour="editor"
            className={cn("absolute overflow-hidden", ws.panes[index].active !== doc.id && "hidden")}
            onFocusCapture={() => ws.focusPane(index)}
            onPointerDownCapture={() => ws.focusPane(index)}
          >
            {renderEditor(doc.id)}
          </div>
        );
      })}

      {/* Covers the editors during a drag, so CodeMirror never sees the drop. */}
      {dragged !== null &&
        ws.panes.map((pane, index) => (
          <div
            key={`drop-${pane.id}`}
            data-drop={index}
            className="absolute z-30"
            style={paneStyle(layout.panes.get(pane.id)!, "editor")}
            onDragOver={(event) => {
              if (!event.dataTransfer.types.includes(TAB_TYPE)) return;
              event.preventDefault();
              const zone = zoneFor(event, index);
              if (target?.pane !== pane.id || target.zone !== zone) setTarget({ pane: pane.id, zone });
            }}
            onDragLeave={() => setTarget((current) => (current?.pane === pane.id ? null : current))}
            onDrop={(event) => {
              const id = event.dataTransfer.getData(TAB_TYPE);
              if (!id) return;
              event.preventDefault();
              const zone = zoneFor(event, index);
              endDrag();
              ws.dropTab(Number(id), index, zone);
            }}
          >
            {target?.pane === pane.id && (
              <div className={cn("pointer-events-none absolute border border-accent bg-accent/15", PREVIEW[target.zone])} />
            )}
          </div>
        ))}
    </div>
  );
}
