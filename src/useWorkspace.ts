import { useRef, useState } from "react";
import {
  openDocuments,
  openFolder as pickFolder,
  readDocument,
  readDropped,
  saveDocument,
  saveDocumentAs,
  type DocFile,
  type FolderTree,
} from "./files";
import { removePane, resizeSplit, splitPane, type LayoutNode, type SplitDirection } from "./layout";

export type Choice = "save" | "discard" | "cancel";
export const MAX_PANES = 4;
/** Where a dragged tab is dropped on a pane: into it, or to make a new one on that side. */
export type DropZone = "center" | "left" | "right" | "top" | "bottom";

export interface Doc {
  id: number;
  file: DocFile | null;
  code: string;
  /** contents at the last open or save */
  saved: string;
  untitled: string;
  /** file name of the built-in example this started as */
  example?: string;
  /** the include file an example came with, and the tab it opened in */
  include?: { name: string; code: string; tab: number };
  /** Only being looked at: the next such file takes over its tab. */
  preview?: boolean;
}

export interface Pane {
  id: number;
  tabs: number[];
  active: number;
}

interface State {
  /** Creation order, never reordered, so editors are never remounted. */
  docs: Doc[];
  panes: Pane[];
  focused: number;
  layout: LayoutNode;
}

export const isDirty = (doc: Doc) => doc.code !== doc.saved;

/** Examples are read-only: once edited, one is just a new, untitled document. */
export const docName = (doc: Doc) =>
  // An example's include file keeps its name when edited: the program asks for it.
  doc.file?.name ?? (doc.example && (!isDirty(doc) || doc.example.endsWith(".inc")) ? doc.example : doc.untitled);

const exampleName = (title: string) => `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")}.asm`;

function freeUntitledName(docs: Doc[]) {
  const taken = new Set(docs.map((doc) => doc.untitled));
  let name = "untitled.asm";
  for (let n = 2; taken.has(name); n += 1) name = `untitled-${n}.asm`;
  return name;
}

function createDoc(docs: Doc[], id: number, content: string, extra: Partial<Doc> = {}): Doc {
  // Files and examples have names of their own; an example only needs this once edited.
  const untitled = extra.file || extra.example ? "" : freeUntitledName(docs);
  return { id, file: null, code: content, saved: content, untitled, ...extra };
}

const isBlank = (doc: Doc) => !doc.file && !doc.example && doc.code === "" && doc.saved === "";

export function useWorkspace({
  initial,
  notify,
}: {
  initial: { title: string; code: string };
  notify: (message: string, isError?: boolean) => void;
}) {
  const nextId = useRef(2);
  const [state, setState] = useState<State>(() => ({
    docs: [createDoc([], 0, initial.code, { example: exampleName(initial.title) })],
    panes: [{ id: 1, tabs: [0], active: 0 }],
    focused: 0,
    layout: 1,
  }));
  // Async actions and window-level listeners need the value as of *now*.
  const ref = useRef(state);
  /** tabs in the order they were last in front, newest first */
  const usedRef = useRef<number[]>([0]);
  const update = (change: (current: State) => State) => {
    ref.current = change(ref.current);
    const front = ref.current.panes[ref.current.focused].active;
    usedRef.current = [front, ...usedRef.current.filter((id) => id !== front)];
    setState(ref.current);
  };

  const [asking, setAsking] = useState<number | null>(null);
  const answerRef = useRef<((choice: Choice) => void) | null>(null);
  const busyRef = useRef(false);
  /** paths of closed tabs, the latest last */
  const closedRef = useRef<string[]>([]);

  const find = (id: number) => ref.current.docs.find((doc) => doc.id === id);
  const activeId = () => ref.current.panes[ref.current.focused].active;

  const activate = (id: number) =>
    update((s) => {
      const focused = s.panes.findIndex((pane) => pane.tabs.includes(id));
      if (focused < 0 || (s.focused === focused && s.panes[focused].active === id)) return s;
      return { ...s, focused, panes: s.panes.map((pane, i) => (i === focused ? { ...pane, active: id } : pane)) };
    });

  const focusPane = (index: number) => update((s) => (s.focused === index ? s : { ...s, focused: index }));

  /** Keeps a previewed tab. */
  const pin = (id: number) =>
    update((s) =>
      s.docs.some((doc) => doc.id === id && doc.preview)
        ? { ...s, docs: s.docs.map((doc) => (doc.id === id ? { ...doc, preview: false } : doc)) }
        : s
    );

  /**
   * Adds a tab to the focused pane. It takes the place of an empty untitled one,
   * and a preview takes the place of the pane's last preview.
   */
  const addDoc = (content: string, extra: Partial<Doc> = {}) => {
    const id = nextId.current++;
    update((s) => {
      const pane = s.panes[s.focused];
      const current = s.docs.find((doc) => doc.id === pane.active)!;
      const previewed = extra.preview
        ? s.docs.find((doc) => doc.preview && !isDirty(doc) && pane.tabs.includes(doc.id))
        : undefined;
      const replaced = (extra.file || extra.example) && isBlank(current) ? current : previewed;
      const docs = replaced ? s.docs.filter((doc) => doc !== replaced) : s.docs;
      const tabs = replaced
        ? pane.tabs.map((tab) => (tab === replaced.id ? id : tab))
        : [...pane.tabs.slice(0, pane.tabs.indexOf(pane.active) + 1), id, ...pane.tabs.slice(pane.tabs.indexOf(pane.active) + 1)];
      return {
        ...s,
        docs: [...docs, createDoc(docs, id, content, extra)],
        panes: s.panes.map((p, i) => (i === s.focused ? { ...p, tabs, active: id } : p)),
      };
    });
  };

  const newFile = () => addDoc("");

  const openFile = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      for (const opened of await openDocuments()) {
        const existing = ref.current.docs.find((doc) => doc.file?.path && doc.file.path === opened.file.path);
        if (existing) {
          pin(existing.id);
          activate(existing.id);
        } else addDoc(opened.content, { file: opened.file });
      }
    } catch (error) {
      console.error("Unable to open the file.", error);
      notify(`Couldn't open the file. ${String(error)}`, true);
    } finally {
      busyRef.current = false;
    }
  };

  /** Opens a file by its path, or brings its tab forward. */
  const openPath = async (path: string, preview = false) => {
    const show = () => {
      const doc = ref.current.docs.find((d) => d.file?.path === path);
      if (!doc) return false;
      if (!preview) pin(doc.id);
      activate(doc.id);
      return true;
    };
    if (show()) return;
    try {
      const { content, file } = await readDocument(path);
      // A second click may have opened it while this one was reading.
      if (!show()) addDoc(content, { file, preview });
    } catch (error) {
      console.error("Unable to open the file.", error);
      notify(`Couldn't open the file. ${String(error)}`, true);
    }
  };

  const openDropped = async (data: DataTransfer) => {
    let dropped: Awaited<ReturnType<typeof readDropped>>;
    try {
      dropped = await readDropped(data);
    } catch (error) {
      console.error("Unable to open the dropped files.", error);
      notify(`Couldn't open the dropped files. ${String(error)}`, true);
      return;
    }
    const { docs, skipped } = dropped;
    for (const { content, file } of docs) {
      const existing = ref.current.docs.find((doc) =>
        file.path
          ? doc.file?.path === file.path
          : doc.file && !doc.file.path && doc.file.name === file.name && doc.saved === content
      );
      if (existing) {
        pin(existing.id);
        activate(existing.id);
      } else addDoc(content, { file });
    }
    if (skipped.length) notify(`Only .asm, .inc and .txt files can be opened: ${skipped.join(", ")}`, true);
  };

  /** Lets the user pick a folder; its files open from the tree, one at a time. */
  const openFolder = async (): Promise<FolderTree | undefined> => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      return (await pickFolder()) ?? undefined;
    } catch (error) {
      console.error("Unable to open the folder.", error);
      notify(`Couldn't open the folder. ${String(error)}`, true);
    } finally {
      busyRef.current = false;
    }
  };

  /** Opens an example's tab, or brings forward the one not yet changed. */
  const showExample = (name: string, content: string) => {
    const existing = ref.current.docs.find((doc) => doc.example === name && !doc.file && !isDirty(doc));
    if (existing) activate(existing.id);
    else addDoc(content, { example: name });
    return activeId();
  };

  const openExample = (title: string, content: string, include?: { name: string; code: string }) => {
    // First, so that the program ends up in front.
    const tab = include && showExample(include.name, include.code);
    const id = showExample(exampleName(title), content);
    if (include && tab !== undefined) {
      update((s) => ({ ...s, docs: s.docs.map((d) => (d.id === id ? { ...d, include: { ...include, tab } } : d)) }));
    }
  };

  /** The include file to supply for a program that came with one, as its tab now reads. */
  const bundledFor = (id: number) => {
    const include = find(id)?.include;
    return include ? { name: include.name, code: find(include.tab)?.code ?? include.code } : null;
  };

  const edit = (id: number, code: string) =>
    update((s) => ({
      ...s,
      docs: s.docs.map((doc) =>
        doc.id === id ? { ...doc, code, preview: false, untitled: doc.untitled || (doc.file ? "" : freeUntitledName(s.docs)) } : doc
      ),
    }));

  const write = async (id: number, asNew: boolean): Promise<boolean> => {
    const doc = find(id);
    if (!doc || busyRef.current) return false;
    busyRef.current = true;
    const content = doc.code;
    try {
      const result =
        doc.file && !asNew
          ? await saveDocument(doc.file, content)
          : await saveDocumentAs(docName(doc), content, doc.file ?? undefined);
      if (!result) return false;
      update((s) => ({
        ...s,
        docs: s.docs.map((d) => (d.id === id ? { ...d, file: result, saved: content, example: undefined, preview: false } : d)),
      }));
      // A clean tab still showing the file we just overwrote would be stale.
      const stale = ref.current.docs.find((d) => d.id !== id && result.path && d.file?.path === result.path && !isDirty(d));
      if (stale) remove(stale.id);
      notify(`Saved ${result.name}`);
      return true;
    } catch (error) {
      console.error("Unable to save the file.", error);
      notify(`Couldn't save the file. ${String(error)}`, true);
      return false;
    } finally {
      busyRef.current = false;
    }
  };

  const remove = (id: number) =>
    update((s) => {
      const index = s.panes.findIndex((pane) => pane.tabs.includes(id));
      if (index < 0) return s;
      const pane = s.panes[index];
      const at = pane.tabs.indexOf(id);
      const tabs = pane.tabs.filter((tab) => tab !== id);
      let docs = s.docs.filter((doc) => doc.id !== id);
      let panes = s.panes;
      let layout = s.layout;
      let focused = s.focused;
      if (tabs.length) {
        const active = pane.active === id ? tabs[Math.min(at, tabs.length - 1)] : pane.active;
        panes = panes.map((p, i) => (i === index ? { ...p, tabs, active } : p));
      } else if (panes.length > 1) {
        panes = panes.filter((_, i) => i !== index);
        layout = removePane(layout, pane.id)!;
        focused = Math.min(focused > index ? focused - 1 : focused, panes.length - 1);
      } else {
        // There is always something to type into.
        const blank = createDoc(docs, nextId.current++, "");
        docs = [...docs, blank];
        panes = [{ ...pane, tabs: [blank.id], active: blank.id }];
      }
      return { ...s, docs, panes, focused, layout };
    });

  /** Resolves to `true` when it is safe to throw the document away. */
  const confirmDiscard = async (id: number): Promise<boolean> => {
    const doc = find(id);
    if (!doc || !isDirty(doc)) return true;
    answerRef.current?.("cancel");
    activate(id);
    setAsking(id);
    const choice = await new Promise<Choice>((resolve) => {
      answerRef.current = resolve;
    });
    answerRef.current = null;
    setAsking(null);
    if (choice === "save") return write(id, false);
    return choice === "discard";
  };

  const close = async (id = activeId()) => {
    if (!(await confirmDiscard(id))) return;
    const path = find(id)?.file?.path;
    if (path) closedRef.current.push(path);
    remove(id);
  };

  const reopenClosed = async () => {
    let path = closedRef.current.pop();
    // Skip any that have been opened again since.
    while (path && ref.current.docs.some((doc) => doc.file?.path === path)) path = closedRef.current.pop();
    if (path) await openPath(path);
  };

  /** For quitting: asks about each unsaved document in turn. */
  const confirmDiscardAll = async () => {
    for (const doc of ref.current.docs.filter(isDirty)) {
      if (!(await confirmDiscard(doc.id))) return false;
    }
    return true;
  };

  /** Moves a tab before `beforeId` (or to the end) of a pane. */
  const moveTab = (id: number, toPane: number, beforeId: number | null) => {
    pin(id);
    update((s) => {
      const from = s.panes.findIndex((pane) => pane.tabs.includes(id));
      const target = s.panes[toPane];
      if (from < 0 || !target || id === beforeId) return s;
      let panes = s.panes.map((pane) => {
        const tabs = pane.tabs.filter((tab) => tab !== id);
        if (pane === target) {
          const at = beforeId === null ? tabs.length : tabs.indexOf(beforeId);
          tabs.splice(at < 0 ? tabs.length : at, 0, id);
          return { ...pane, tabs, active: id };
        }
        return { ...pane, tabs, active: pane.active === id ? tabs[0] : pane.active };
      });
      let layout = s.layout;
      for (const pane of panes) if (!pane.tabs.length) layout = removePane(layout, pane.id)!;
      panes = panes.filter((pane) => pane.tabs.length);
      return { ...s, layout, panes, focused: panes.findIndex((pane) => pane.id === target.id) };
    });
  };

  /** Whether dropping the tab on that side of a pane would give it a pane of its own. */
  const canSplitWith = (id: number, toPane: number) => {
    const from = ref.current.panes.find((pane) => pane.tabs.includes(id));
    const target = ref.current.panes[toPane];
    if (!from || !target) return false;
    // A pane's only tab can't be split off from itself, but moving it elsewhere frees its pane.
    if (from.tabs.length === 1) return from !== target;
    return ref.current.panes.length < MAX_PANES;
  };

  const dropTab = (id: number, toPane: number, zone: DropZone) => {
    if (zone === "center") {
      // Already there: leave the tab order alone.
      if (ref.current.panes[toPane]?.tabs.includes(id)) activate(id);
      else moveTab(id, toPane, null);
      return;
    }
    if (!canSplitWith(id, toPane)) return;
    pin(id);
    const paneId = nextId.current++;
    const splitId = nextId.current++;
    const before = zone === "left" || zone === "top";
    const direction = zone === "left" || zone === "right" ? "row" : "column";
    update((s) => {
      const target = s.panes[toPane];
      let layout = splitPane(s.layout, target.id, paneId, direction, splitId, before);
      const added: Pane = { id: paneId, tabs: [id], active: id };
      const panes: Pane[] = [];
      for (const pane of s.panes) {
        const tabs = pane.tabs.filter((tab) => tab !== id);
        const kept = tabs.length ? { ...pane, tabs, active: pane.active === id ? tabs[0] : pane.active } : null;
        if (!kept) layout = removePane(layout, pane.id)!;
        if (pane === target && before) panes.push(added);
        if (kept) panes.push(kept);
        if (pane === target && !before) panes.push(added);
      }
      return { ...s, layout, panes, focused: panes.indexOf(added) };
    });
  };

  /** Opens a pane after the focused one and puts the current tab (or a new file) in it. */
  const split = (direction: SplitDirection) => {
    pin(activeId());
    const paneId = nextId.current++;
    const blankId = nextId.current++;
    const splitId = nextId.current++;
    update((s) => {
      if (s.panes.length >= MAX_PANES) return s;
      const current = s.panes[s.focused];
      let docs = s.docs;
      let moved = current.active;
      let remaining = current.tabs.filter((tab) => tab !== moved);
      if (!remaining.length) {
        const blank = createDoc(docs, blankId, "");
        docs = [...docs, blank];
        remaining = current.tabs;
        moved = blank.id;
      }
      const at = current.tabs.indexOf(current.active);
      const kept = {
        ...current,
        tabs: remaining,
        active: remaining.includes(current.active) ? current.active : remaining[Math.max(0, at - 1)],
      };
      const panes = [...s.panes];
      panes.splice(s.focused, 1, kept, { id: paneId, tabs: [moved], active: moved });
      const layout = splitPane(s.layout, current.id, paneId, direction, splitId);
      return { docs, panes, focused: s.focused + 1, layout };
    });
  };

  const cycle = (step: 1 | -1) => {
    const pane = ref.current.panes[ref.current.focused];
    const at = pane.tabs.indexOf(pane.active);
    activate(pane.tabs[(at + step + pane.tabs.length) % pane.tabs.length]);
  };

  const resize = (splitId: number, sizes: number[]) =>
    update((s) => ({ ...s, layout: resizeSplit(s.layout, splitId, sizes) }));

  return {
    ...state,
    activeId: state.panes[state.focused].active,
    asking: asking === null ? null : find(asking) ?? null,
    answer: (choice: Choice) => answerRef.current?.(choice),
    find,
    currentId: activeId,
    activate,
    focusPane,
    newFile,
    openFile,
    openFolder,
    openPath,
    pin,
    reopenClosed,
    /** Open documents, the one used last first and the one in front at the end. */
    byLastUse: () => {
      const rank = (id: number) => {
        const at = usedRef.current.indexOf(id);
        return at === 0 ? Infinity : at < 0 ? Number.MAX_SAFE_INTEGER : at;
      };
      return [...ref.current.docs].sort((a, b) => rank(a.id) - rank(b.id));
    },
    openDropped,
    openExample,
    bundledFor,
    edit,
    save: (id = activeId()) => write(id, false),
    saveAs: (id = activeId()) => write(id, true),
    close,
    confirmDiscardAll,
    moveTab,
    canSplitWith,
    dropTab,
    split,
    resize,
    cycle,
  };
}

export type Workspace = ReturnType<typeof useWorkspace>;
