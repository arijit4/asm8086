import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getAllWindows, getCurrentWindow } from "@tauri-apps/api/window";
import type { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { AlertTriangle, X } from "lucide-react";
import { Machine, type Snapshot } from "./emulator/machine";
import { EXAMPLE_GROUPS, EXAMPLES } from "./examples";
import Header, { type Theme } from "./components/Header";
import { Button, IconButton, Modal } from "./components/ui";
import EditorArea from "./components/EditorArea";
import FileTree, { TreeToggle } from "./components/FileTree";
import QuickOpen from "./components/QuickOpen";
import { scanFolder, type FolderTree } from "./files";
import { showContextMenu } from "./contextMenu";
import { docName, isDirty, useWorkspace } from "./useWorkspace";
import CodeEditor, { jumpToLine } from "./components/CodeEditor";
import { formatAssembly } from "./editor/asm8086";
import AsciiPanel from "./components/AsciiPanel";
import AluPanel from "./components/AluPanel";
import StackPanel from "./components/StackPanel";
import CalculatorPanel from "./components/CalculatorPanel";
import ShortcutsPanel from "./components/ShortcutsPanel";
import CpuPanel from "./components/CpuPanel";
import MemoryPanel from "./components/MemoryPanel";
import ConsolePanel from "./components/ConsolePanel";
import TracePanel from "./components/TracePanel";
import UpdateNotice from "./components/UpdateNotice";
import Tour, { TourElsewhere } from "./components/Tour";
import { TOUR_PROGRAM, TOUR_SEEN_KEY, TOUR_STEPS, TOUR_TITLE, type TourStep } from "./tour";
import { cn, CPU_TOOLS, EXECUTION_SPEEDS, hex, fmtCount, fmtSpeed, REFERENCE_TOOLS, savedSpeedIdx, SPEED_STORAGE_KEY, TOOL_TITLE, TOOL_WINDOW_SIZE, WINDOW_BACKGROUND, type ToolName } from "./utils";
import { useUpdateCheck } from "./update";
import { installSessionKeys, type SessionAction } from "./sessionKeys";
import { holdsMod } from "./keys";

const THEME_KEY = "emu8086.theme";
const FONT_SIZE_KEY = "emu8086.editor-font-size.v2";
type ToolWindow = ToolName;
type CpuAction = "run" | "pause" | "step" | "step-back" | "reset" | SessionAction;
type ToolWindowEntry = { name: ToolWindow; window: Window | null; root: HTMLElement; inApp?: boolean };
export default function App() {
  const machineRef = useRef<Machine | null>(null);
  if (!machineRef.current) machineRef.current = new Machine();
  const machine = machineRef.current;

  const [snap, setSnap] = useState<Snapshot>(() => machine.snapshot());
  const [speedIdx, setSpeedIdx] = useState(savedSpeedIdx);
  const [vimOn, setVimOn] = useState(false);
  const [completionOn, setCompletionOn] = useState(true);
  const [toolWindows, setToolWindows] = useState<ToolWindowEntry[]>([]);
  const [toolsInAppMode, setToolsInAppMode] = useState(false);
  const toolWindowsRef = useRef(new Map<ToolWindow, ToolWindowEntry>());
  const endingSessionRef = useRef(false);
  const editorClosingRef = useRef(false);
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem(THEME_KEY);
    return stored === "light" || stored === "system" ? stored : "dark";
  });
  const [resolvedTheme, setResolvedTheme] = useState<"dark" | "light">(() =>
    window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  );
  const [editorFontSize, setEditorFontSize] = useState(() => {
    const stored = Number(localStorage.getItem(FONT_SIZE_KEY) ?? 13);
    return Number.isFinite(stored) ? Math.min(24, Math.max(9, stored)) : 13;
  });
  const viewsRef = useRef(new Map<number, EditorView>());
  /** The document loaded into the emulator. */
  const [programId, setProgramId] = useState(0);
  const programRef = useRef(0);
  /** True from Run/Assemble until the CPU window closes; the program then stays put. */
  const sessionRef = useRef(false);
  const dirtyRef = useRef(false);
  const confirmDiscardRef = useRef<() => Promise<boolean>>(async () => true);
  const [folder, setFolder] = useState<FolderTree | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [treeOpen, setTreeOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; isError: boolean } | null>(null);
  const notify = (message: string, isError = false) => setToast({ message, isError });
  const updates = useUpdateCheck(() => confirmDiscardRef.current());
  const { release, showNotice, checking, verdict, checkForUpdate, dismissRelease } = updates;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const applyTheme = () => {
      const resolvedTheme = theme === "system" ? (mediaQuery.matches ? "dark" : "light") : theme;
      setResolvedTheme(resolvedTheme);
      document.documentElement.dataset.theme = resolvedTheme;
    };

    applyTheme();
    if (theme === "system") {
      mediaQuery.addEventListener("change", applyTheme);
    }
    localStorage.setItem(THEME_KEY, theme);

    return () => mediaQuery.removeEventListener("change", applyTheme);
  }, [theme]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.isError ? 8000 : 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    localStorage.setItem(FONT_SIZE_KEY, String(editorFontSize));
  }, [editorFontSize]);

  /** Windows on their way, which can't be found by label yet. */
  const openingRef = useRef(new Map<ToolWindow, Promise<void>>());

  /** Opens a window or brings it forward; asked twice at once, it still opens only one. */
  const createNativeToolWindow = (name: ToolWindow, keepMinimized = false): Promise<void> => {
    const opening = openingRef.current.get(name);
    if (opening) return opening;
    const created = openNativeToolWindow(name, keepMinimized).finally(() => openingRef.current.delete(name));
    openingRef.current.set(name, created);
    return created;
  };

  const openNativeToolWindow = async (name: ToolWindow, keepMinimized: boolean) => {
    const label = `${name.toLowerCase()}-tool`;
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      if (keepMinimized && (await existing.isMinimized())) return;
      await existing.unminimize();
      await existing.setFocus();
      return;
    }

    const { width, height, minHeight, minWidth = width } = TOOL_WINDOW_SIZE[name];
    const child = new WebviewWindow(label, {
      // It shows and focuses itself once in place.
      visible: false,
      focus: false,
      url: name === "CPU"
        ? `/?toolWindow=${name}&theme=${resolvedTheme}&speedIdx=${speedIdx}`
        : `/?toolWindow=${name}&theme=${resolvedTheme}`,
      title: TOOL_TITLE[name] ?? name,
      backgroundColor: WINDOW_BACKGROUND[resolvedTheme],
      width,
      height,
      minWidth,
      minHeight,
      resizable: true,
    });
    await new Promise<void>((resolve, reject) => {
      void child.once("tauri://created", () => resolve());
      void child.once("tauri://error", (event) => reject(event.payload));
    });
  };

  const openBrowserToolWindow = (name: ToolWindow) => {
    const current = toolWindowsRef.current.get(name);
    if (current && (!current.window || !current.window.closed)) {
      current.window?.focus();
      current.root.style.zIndex = "1001";
      return;
    }

    const { width, height } = TOOL_WINDOW_SIZE[name];
    const popup = window.open("", `asm8086-${name.toLowerCase()}`, `popup=yes,width=${width},height=${height},resizable=yes`);
    if (!popup) {
      const root = document.createElement("div");
      const offset = toolWindowsRef.current.size * 28;
      root.style.cssText = `position:fixed;z-index:1000;width:${width}px;height:${height + 36}px;max-width:calc(100vw - 20px);left:${20 + offset}px;top:${20 + offset}px;resize:both;overflow:hidden;background:var(--app-bg);border:1px solid var(--app-border);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.35)`;
      document.body.appendChild(root);
      toolWindowsRef.current.set(name, { name, window: null, root, inApp: true });
      setToolsInAppMode(true);
      setToolWindows(Array.from(toolWindowsRef.current.values()));
      return;
    }

    popup.document.open();
    popup.document.write(`<!doctype html><html data-theme="${resolvedTheme}"><head><meta charset="utf-8"><title>${TOOL_TITLE[name] ?? name}</title></head><body style="margin:0;background:${WINDOW_BACKGROUND[resolvedTheme]}"></body></html>`);
    popup.document.close();
    document.querySelectorAll('style, link[rel="stylesheet"]').forEach((style) => {
      popup.document.head.appendChild(style.cloneNode(true));
    });
    popup.document.body.style.cssText = "margin:0;height:100%;background:var(--app-bg);color:var(--app-text);font-family:Inter,system-ui,sans-serif";
    const root = popup.document.createElement("div");
    root.className = "tool-window-wrap";
    root.style.cssText = "height:100%;width:100%;box-sizing:border-box";
    popup.document.body.appendChild(root);
    if (name === "CPU") {
      popup.addEventListener("beforeunload", () => {
        window.postMessage({ type: "cpu-tool-closed" }, window.location.origin);
      });
    }
    toolWindowsRef.current.set(name, { name, window: popup, root });
    setToolsInAppMode(false);
    setToolWindows(Array.from(toolWindowsRef.current.values()));
  };

  const openToolWindow = (name: ToolWindow, keepMinimized = false) => {
    if (isTauri()) {
      void createNativeToolWindow(name, keepMinimized).catch((error: unknown) => {
        console.error(`Unable to open the ${name} window.`, error);
        notify(`Couldn't open the ${name} window.`, true);
      });
      return;
    }
    openBrowserToolWindow(name);
  };

  // A program that stops to read the keyboard brings the console to the front.
  const awaitingInput = snap.status === "waiting";
  useEffect(() => {
    if (awaitingInput) openToolWindow("Console");
  }, [awaitingInput]);

  const removeToolWindow = (name: ToolWindow) => {
    const entry = toolWindowsRef.current.get(name);
    if (!entry) return;
    if (entry.window) entry.window.close();
    else entry.root.remove();
    toolWindowsRef.current.delete(name);
    const remaining = Array.from(toolWindowsRef.current.values());
    setToolWindows(remaining);
    if (remaining.length === 0) setToolsInAppMode(false);
  };

  /** Ending a run keeps the reference windows; quitting closes everything. */
  const closeAllToolWindows = async ({ cpuWindowIsClosing = false, keepReference = false } = {}) => {
    const kept = new Map<ToolWindow, ToolWindowEntry>();
    for (const entry of toolWindowsRef.current.values()) {
      if (keepReference && REFERENCE_TOOLS.includes(entry.name)) kept.set(entry.name, entry);
      else if (cpuWindowIsClosing && entry.name === "CPU") continue;
      else if (entry.window) entry.window.close();
      else entry.root.remove();
    }
    toolWindowsRef.current = kept;
    setToolWindows(Array.from(kept.values()));
    if (kept.size === 0) setToolsInAppMode(false);

    if (isTauri()) {
      const keptLabels = ["main"];
      if (cpuWindowIsClosing) keptLabels.push("cpu-tool");
      if (keepReference) keptLabels.push(...REFERENCE_TOOLS.map((name) => `${name.toLowerCase()}-tool`));
      const windows = await getAllWindows();
      await Promise.all(windows.filter((child) => !keptLabels.includes(child.label)).map((child) => child.close()));
    }
  };

  const endRunSession = async (cpuWindowIsClosing = false) => {
    sessionRef.current = false;
    if (endingSessionRef.current) return;
    endingSessionRef.current = true;
    await Promise.all([machine.assemble(), closeAllToolWindows({ cpuWindowIsClosing, keepReference: true })])
      .catch((error: unknown) => console.error("Unable to end the emulator run session.", error))
      .finally(() => { endingSessionRef.current = false; });
  };

  const closeToolWindow = (name: ToolWindow) => {
    if (name === "CPU") void endRunSession();
    else removeToolWindow(name);
  };

  /* ---------- machine wiring ---------- */
  useEffect(() => machine.subscribe(() => setSnap(machine.snapshot())), [machine]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen("tool-machine-update", () => machine.sync())
      .then((stopListening) => {
        if (active) unlisten = stopListening;
        else stopListening();
      })
      .catch((error: unknown) => console.error("Unable to listen for tool window updates.", error));
    return () => {
      active = false;
      unlisten?.();
    };
  }, [machine]);

  useEffect(() => {
    if (!isTauri()) {
      const onMessage = (event: MessageEvent<{ type?: string }>) => {
        if (event.origin === window.location.origin && event.data?.type === "cpu-tool-closed" && !editorClosingRef.current) {
          void endRunSession(true);
        }
      };
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
        if (dirtyRef.current) event.preventDefault();
      };
      const onPageHide = () => {
        editorClosingRef.current = true;
        for (const entry of toolWindowsRef.current.values()) {
          if (entry.window) entry.window.close();
          else entry.root.remove();
        }
      };
      window.addEventListener("message", onMessage);
      window.addEventListener("beforeunload", onBeforeUnload);
      window.addEventListener("pagehide", onPageHide);
      return () => {
        window.removeEventListener("message", onMessage);
        window.removeEventListener("beforeunload", onBeforeUnload);
        window.removeEventListener("pagehide", onPageHide);
      };
    }

    let active = true;
    const unlisteners: Array<() => void> = [];
    const currentWindow = getCurrentWindow();
    void currentWindow.onCloseRequested((event) => {
      if (editorClosingRef.current) return;
      event.preventDefault();
      void (async () => {
        if (!(await confirmDiscardRef.current())) return;
        editorClosingRef.current = true;
        try {
          await closeAllToolWindows();
        } catch (error) {
          console.error("Unable to close emulator tool windows before exiting.", error);
        } finally {
          await currentWindow.destroy();
        }
      })();
    }).then((stopListening) => {
      if (active) unlisteners.push(stopListening);
      else stopListening();
    }).catch((error: unknown) => console.error("Unable to listen for editor close requests.", error));
    void listen("cpu-tool-closed", () => {
      if (!editorClosingRef.current) void endRunSession(true);
    }).then((stopListening) => {
      if (active) unlisteners.push(stopListening);
      else stopListening();
    }).catch((error: unknown) => console.error("Unable to listen for CPU window close requests.", error));
    return () => {
      active = false;
      unlisteners.forEach((stopListening) => stopListening());
    };
  }, []);

  useEffect(() => {
    for (const entry of toolWindows) {
      if (entry.window) entry.window.document.documentElement.dataset.theme = resolvedTheme;
    }
  }, [resolvedTheme, toolWindows]);

  useEffect(() => {
    if (!toolWindows.some((entry) => entry.window)) return;
    const timer = window.setInterval(() => {
      const open = Array.from(toolWindowsRef.current.values()).filter((entry) => !entry.window || !entry.window.closed);
      if (open.length !== toolWindowsRef.current.size) {
        toolWindowsRef.current = new Map(open.map((entry) => [entry.name, entry]));
        const cpuClosed = toolWindows.some((entry) => entry.name === "CPU") && !open.some((entry) => entry.name === "CPU");
        if (cpuClosed) void endRunSession(true);
        else setToolWindows(open);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [toolWindows]);

  useEffect(() => () => {
    for (const entry of toolWindowsRef.current.values()) {
      if (entry.window) entry.window.close();
      else entry.root.remove();
    }
  }, []);

  useEffect(() => {
    machine.speed = EXECUTION_SPEEDS[speedIdx];
    localStorage.setItem(SPEED_STORAGE_KEY, String(EXECUTION_SPEEDS[speedIdx]));
  }, [machine, speedIdx]);

  useEffect(() => {
    machine.setSource(EXAMPLES[0].code);
    machine.assemble();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ws = useWorkspace({ initial: EXAMPLES[0], notify });
  dirtyRef.current = ws.docs.some(isDirty);
  confirmDiscardRef.current = ws.confirmDiscardAll;
  const wsRef = useRef(ws);
  wsRef.current = ws;

  const openFolder = async () => {
    const opened = await ws.openFolder();
    if (!opened) return;
    setFolder(opened);
    setTreeOpen(true);
  };
  const openFolderRef = useRef(openFolder);
  openFolderRef.current = openFolder;

  const refreshFolder = async (path: string) => {
    try {
      const tree = await scanFolder(path);
      setFolder((current) => (current?.path === path ? { ...current, tree } : current));
    } catch (error) {
      console.warn("Unable to list the folder.", error);
    }
  };

  // Files may have been added or removed while another program was in front.
  useEffect(() => {
    if (!folder) return;
    const refresh = () => void refreshFolder(folder.path);
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [folder?.path]);

  useEffect(() => {
    // Captured, so the editor never inserts a dropped file's text into itself.
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const onDragOver = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = "copy";
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!document.querySelector('[role="dialog"]')) void wsRef.current.openDropped(event.dataTransfer!);
    };
    window.addEventListener("dragenter", onDragOver, true);
    window.addEventListener("dragover", onDragOver, true);
    window.addEventListener("drop", onDrop, true);
    return () => {
      window.removeEventListener("dragenter", onDragOver, true);
      window.removeEventListener("dragover", onDragOver, true);
      window.removeEventListener("drop", onDrop, true);
    };
  }, []);

  const loadProgram = (id: number) => {
    programRef.current = id;
    setProgramId(id);
    machine.setSource(ws.find(id)?.code ?? "", ws.find(id)?.file?.path ?? null, ws.bundledFor(id));
  };

  const onChange = (id: number, code: string) => {
    ws.edit(id, code);
    if (id === programRef.current) machine.setSource(code);
  };

  // Saving under a new name moves where the program's includes are looked for.
  const programPath = ws.find(programId)?.file?.path ?? null;
  useEffect(() => {
    machine.setSource(machine.source, programPath);
    if (!sessionRef.current && machine.dirty) void machine.assemble();
  }, [programPath]);

  // Outside a run session, status and errors follow whichever file is in front.
  // Closing the file being debugged ends the session.
  const programOpen = ws.docs.some((doc) => doc.id === programId);
  useEffect(() => {
    if (programOpen && (sessionRef.current || programId === ws.activeId)) return;
    loadProgram(ws.activeId);
    if (programOpen) void machine.assemble();
    else void endRunSession();
  }, [ws.activeId, programOpen]);

  useEffect(() => {
    // Captured, so the editor and Vim mode never see it. AltGr also reports
    // Ctrl+Alt, and on some keyboards it types a character.
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.code !== "KeyV") return;
      if (event.getModifierState("AltGraph")) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) setVimOn((on) => !on);
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      // Tabs cycle with Control on a Mac too, where Command+Tab switches apps.
      // Its other Control keys move the cursor, so they are left alone.
      const held = key === "tab" ? event.ctrlKey || event.metaKey : holdsMod(event);
      if (!held || event.altKey) return;
      const actions = wsRef.current;
      let action: (() => unknown) | null = null;
      if (key === "s") action = () => (event.shiftKey ? actions.saveAs() : actions.save());
      else if (key === "o" && event.shiftKey) action = isTauri() ? () => openFolderRef.current() : null;
      else if (key === "tab") action = () => actions.cycle(event.shiftKey ? -1 : 1);
      else if (key === "t" && event.shiftKey) action = actions.reopenClosed;
      // defaultPrevented: Vim mode has already claimed the key.
      else if (!event.defaultPrevented && !event.shiftKey) {
        if (key === "o") action = actions.openFile;
        else if (key === "p") action = () => setQuickOpen(true);
        else if (key === "n") action = actions.newFile;
        // The editor handles its own Ctrl+F; this is for when it hasn't the keyboard.
        else if (key === "f") action = () => {
          const view = viewsRef.current.get(actions.currentId());
          if (view) openSearchPanel(view);
        };
        else if (key === "w") action = () => actions.close();
        else if (key === "\\") action = () => actions.split("row");
        else if (key === "b" && isTauri()) action = () => setTreeOpen((open) => !open);
      }
      if (!action) return;
      event.preventDefault();
      if (!document.querySelector('[role="dialog"]')) void action();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // Keep the cursor in whichever editor is in front.
  useEffect(() => {
    // Next frame: a new editor has to exist and be visible first.
    const frame = requestAnimationFrame(() => {
      if (!document.querySelector('[role="dialog"]')) viewsRef.current.get(ws.activeId)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [ws.activeId]);

  const onAssemble = async () => {
    try {
      // A file being debugged mustn't be swapped out by the next preview.
      ws.pin(ws.currentId());
      loadProgram(ws.currentId());
      sessionRef.current = await machine.assemble();
      if (sessionRef.current) openToolWindow("CPU", true);
    } catch (error) {
      console.error("Unable to assemble the program.", error);
      notify("Couldn't assemble the program.", true);
    }
  };

  const onAssembleRef = useRef(onAssemble);
  onAssembleRef.current = onAssemble;

  /** `id` is the file to run; the CPU window resumes the one already loaded. */
  const onRun = async (id = ws.currentId(), keepCpuMinimized = false) => {
    try {
      ws.pin(id);
      loadProgram(id);
      const status = machine.snapshot().status;
      if ((machine.dirty || status === "halted" || status === "error") && !(await machine.assemble())) return;
      sessionRef.current = true;
      openToolWindow("CPU", keepCpuMinimized);
      if (machine.snapshot().usesConsole) {
        openToolWindow("Console");
      } else if (isTauri()) {
        const consoleWindow = await WebviewWindow.getByLabel("console-tool");
        if (consoleWindow) await consoleWindow.close();
      } else {
        closeToolWindow("Console");
      }
      await machine.run();
    } catch (error) {
      console.error("Unable to run the program.", error);
      notify("Couldn't run the program.", true);
    }
  };

  const changeSpeed = (by: number) => {
    const next = Math.min(EXECUTION_SPEEDS.length - 1, Math.max(0, speedIdx + by));
    setSpeedIdx(next);
    notify(`Speed: ${fmtSpeed(EXECUTION_SPEEDS[next])}`);
    if (isTauri()) void emitTo("cpu-tool", "speed-changed", next).catch(() => {});
  };

  const handleCpuAction = async (action: CpuAction) => {
    switch (action) {
      case "toggle":
        if (machine.snapshot().status === "running") await machine.pause();
        else await onRun(sessionRef.current ? programRef.current : undefined, true);
        break;
      case "assemble":
        await onAssemble();
        break;
      case "restart": {
        const id = sessionRef.current ? programRef.current : ws.currentId();
        loadProgram(id);
        // Assembling starts over, and picks up any edits.
        if (await machine.assemble()) await onRun(id, true);
        break;
      }
      case "slower":
      case "faster":
        changeSpeed(action === "faster" ? 1 : -1);
        break;
      case "end": {
        const open = toolWindowsRef.current.has("CPU") || (isTauri() && !!(await WebviewWindow.getByLabel("cpu-tool")));
        if (sessionRef.current || open) await endRunSession();
        break;
      }
      case "run":
        await onRun(programRef.current);
        break;
      case "pause":
        await machine.pause();
        break;
      case "step": {
        const { status } = machine.snapshot();
        if (status === "running" || status === "waiting") break;
        if (!sessionRef.current) loadProgram(ws.currentId());
        sessionRef.current = true;
        await machine.step();
        break;
      }
      case "step-back":
        await machine.stepBack();
        break;
      case "reset":
        await machine.reset();
        break;
    }
  };

  const dispatchCpuAction = (action: CpuAction) => {
    void handleCpuAction(action).catch((error: unknown) => {
      console.error(`Unable to ${action} the emulator.`, error);
      notify(`Couldn't ${action} the emulator.`, true);
    });
  };

  const cpuActionHandlerRef = useRef(handleCpuAction);
  cpuActionHandlerRef.current = handleCpuAction;

  useEffect(
    () =>
      installSessionKeys(
        (action) => {
          void cpuActionHandlerRef.current(action).catch((error: unknown) => console.error(`Unable to ${action} the emulator.`, error));
        },
        // With nothing to pause, Ctrl+Space still asks for suggestions.
        (action) => action === "toggle" && !sessionRef.current
      ),
    []
  );

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<CpuAction>("cpu-tool-action", (event) => {
      void cpuActionHandlerRef.current(event.payload).catch((error: unknown) => {
        console.error(`Unable to ${event.payload} the emulator from the CPU window.`, error);
      });
    }).then((stopListening) => {
      if (active) unlisten = stopListening;
      else stopListening();
    }).catch((error: unknown) => console.error("Unable to listen for CPU window actions.", error));
    return () => {
      active = false;
      unlisten?.();
    };
  }, [machine]);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<number>("cpu-tool-speed", (event) => {
      if (Number.isInteger(event.payload)) {
        setSpeedIdx(Math.min(EXECUTION_SPEEDS.length - 1, Math.max(0, event.payload)));
      }
    }).then((stopListening) => {
      if (active) unlisten = stopListening;
      else stopListening();
    }).catch((error: unknown) => console.error("Unable to listen for CPU window speed changes.", error));
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  /* ---------- guided tour ---------- */

  // The simulator windows only exist as windows in the desktop app.
  const tourSteps = isTauri() ? TOUR_STEPS : TOUR_STEPS.filter((step) => step.window === "main" && !step.desktop);
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const tourRef = useRef<number | null>(null);
  /** Steps are set up one after another, however fast Next is clicked. */
  const tourQueue = useRef<Promise<unknown>>(Promise.resolve());

  /** Gets the practice program to where a step needs it, starting over if it is past that. */
  const stageTourProgram = async ({ ran = 0, orMore = ran === 0, run }: TourStep) => {
    wsRef.current.openExample(TOUR_TITLE, TOUR_PROGRAM);
    const id = wsRef.current.currentId();
    const { status, cycles } = machine.snapshot();
    const loaded = sessionRef.current && programRef.current === id && !machine.dirty && status !== "error";
    if (run ? loaded && status === "waiting" : loaded && orMore && cycles >= ran) return;
    if (!loaded || cycles > ran || run) {
      if (status === "running") await machine.pause();
      loadProgram(id);
      if (!(loaded && run && status === "paused") && !(await machine.assemble())) throw new Error("the practice program didn't assemble");
    }
    sessionRef.current = true;
    if (run) return onRun(id);
    for (let done = machine.snapshot().cycles; done < ran; done += 1) await machine.step();
  };

  const prepareTourStep = async (step: TourStep, index: number) => {
    if (step.window !== "main") {
      await stageTourProgram(step);
      await createNativeToolWindow(step.window);
      return;
    }
    if (index === 0) return;
    if (isTauri()) {
      const cpuWindow = () => WebviewWindow.getByLabel("cpu-tool");
      if (sessionRef.current || (await cpuWindow())) {
        await endRunSession();
        // Going back would otherwise find a window that is about to disappear.
        for (let i = 0; i < 40 && (await cpuWindow()); i += 1) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await getCurrentWindow().unminimize();
      await getCurrentWindow().setFocus();
    }
    if (step.practice) wsRef.current.openExample(TOUR_TITLE, TOUR_PROGRAM);
  };

  const goToTourStep = (index: number | null) => {
    tourRef.current = index;
    setTourIndex(index);
    if (isTauri()) void emit("tour-step", index).catch((error: unknown) => console.error("Unable to show the tour step.", error));
    if (index === null) {
      requestAnimationFrame(() => viewsRef.current.get(wsRef.current.currentId())?.focus());
      return;
    }
    localStorage.setItem(TOUR_SEEN_KEY, "true");
    tourQueue.current = tourQueue.current.then(async () => {
      if (tourRef.current !== index) return;
      await prepareTourStep(tourSteps[index], index);
    }).catch((error: unknown) => {
      console.error("Unable to prepare the tour step.", error);
      notify("Couldn't set up this part of the tour.", true);
    });
  };
  const goToTourStepRef = useRef(goToTourStep);
  goToTourStepRef.current = goToTourStep;

  // Offered once, the first time the app is opened.
  useEffect(() => {
    if (localStorage.getItem(TOUR_SEEN_KEY) !== "true") goToTourStepRef.current(0);
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const unlisteners: Array<() => void> = [];
    for (const listening of [
      listen<number | null>("tour-go", (event) => goToTourStepRef.current(event.payload)),
      listen("tour-hello", () => void emit("tour-step", tourRef.current)),
    ]) {
      void listening.then((stop) => {
        if (active) unlisteners.push(stop);
        else stop();
      }).catch((error: unknown) => console.error("Unable to follow the tour.", error));
    }
    return () => {
      active = false;
      unlisteners.forEach((stop) => stop());
    };
  }, []);

  const tourStep = tourIndex === null ? null : tourSteps[tourIndex];

  const execLine =
    snap.status === "running" || snap.status === "paused" || snap.status === "waiting" || snap.status === "halted"
      ? snap.execLine
      : null;

  const running = snap.status === "running";
  const program = ws.find(programId);

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-bg text-fg"
      onContextMenu={(event) => {
        // On the background; anything with a menu of its own has claimed the event.
        if (event.defaultPrevented || (event.target as Element).closest("input, textarea")) return;
        if (window.getSelection()?.toString()) return;
        showContextMenu(event, [
          { text: "New file", accelerator: "CmdOrCtrl+N", action: () => wsRef.current.newFile() },
          { text: "Open file…", accelerator: "CmdOrCtrl+O", action: () => wsRef.current.openFile() },
          { text: "Open folder…", accelerator: "CmdOrCtrl+Shift+O", action: () => openFolderRef.current() },
        ]);
      }}
    >
      <UpdateNotice
        release={showNotice ? release : null}
        stage={updates.stage}
        progress={updates.progress}
        onInstall={() => void updates.install()}
        onDismiss={dismissRelease}
      />

      {quickOpen && (
        <QuickOpen
          workspace={ws}
          folder={folder}
          onClose={() => {
            setQuickOpen(false);
            requestAnimationFrame(() => viewsRef.current.get(wsRef.current.currentId())?.focus());
          }}
        />
      )}

      <Header
        onNew={ws.newFile}
        onQuickOpen={() => setQuickOpen(true)}
        onOpen={() => void ws.openFile()}
        onOpenFolder={() => void openFolder()}
        onSave={() => void ws.save()}
        onSaveAs={() => void ws.saveAs()}
        onClose={() => void ws.close()}
        onSplit={ws.split}
        onOpenTool={openToolWindow}
        examples={EXAMPLE_GROUPS}
        onPickExample={(example) => ws.openExample(example.title, example.code, example.include)}
        onAssemble={() => void onAssemble()}
        onRun={() => void onRun()}
        running={running}
        theme={theme}
        onTheme={setTheme}
        editorFontSize={editorFontSize}
        onEditorFontSize={setEditorFontSize}
        vimOn={vimOn}
        onVim={setVimOn}
        completionOn={completionOn}
        onCompletion={setCompletionOn}
        updateAvailable={release !== null}
        checkingForUpdate={checking}
        updateVerdict={verdict}
        onCheckForUpdate={() => void checkForUpdate(true)}
        onShowUpdate={updates.openNotice}
        autoUpdate={updates.autoUpdate}
        onAutoUpdate={updates.setAutoUpdate}
        onTour={() => goToTourStep(0)}
      />

      <main className="flex min-h-0 flex-1">
        {treeOpen && (
          <FileTree
            folder={folder}
            activePath={ws.find(ws.activeId)?.file?.path}
            onOpenFile={(path, preview) => void ws.openPath(path, preview)}
            onOpenFolder={() => void openFolder()}
            onRefresh={() => folder && void refreshFolder(folder.path)}
            onClose={() => setTreeOpen(false)}
          />
        )}
        <div className="min-w-0 flex-1">
        <EditorArea
          workspace={ws}
          leading={
            // While the tree is shown, the button is in its header.
            isTauri() && !treeOpen && <TreeToggle shown={false} onToggle={() => setTreeOpen(true)} />
          }
          renderEditor={(id) => (
            <CodeEditor
              value={ws.find(id)?.code ?? ""}
              onChange={(code) => onChange(id, code)}
              execLine={id === programId ? execLine : null}
              running={id === programId && running}
              vimEnabled={vimOn}
              completionEnabled={completionOn}
              onRunShortcut={() => void onRun(id)}
              onStepShortcut={() => {
                if (!sessionRef.current) loadProgram(id);
                sessionRef.current = true;
                void machine.step();
              }}
              onFormatShortcut={formatAssembly}
              onAssemble={() => {
                wsRef.current.activate(id);
                void onAssembleRef.current();
              }}
              onViewReady={(view) => viewsRef.current.set(id, view)}
              fontSize={editorFontSize}
            />
          )}
        />
        </div>
      </main>

      {snap.errors.length > 0 && (
        <section aria-label="Assembly errors" className="max-h-32 shrink-0 overflow-y-auto border-t border-line bg-surface p-1.5">
          {snap.errors.map((e, i) => (
            <button
              key={i}
              onClick={() => {
                ws.activate(programId);
                // The editor may have been hidden; wait until it is laid out.
                requestAnimationFrame(() => jumpToLine(viewsRef.current.get(programId) ?? null, e.line));
              }}
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1 text-left font-mono text-xs hover:bg-hover"
            >
              <AlertTriangle size={12} className="shrink-0 text-danger" />
              {program && ws.docs.length > 1 && <span className="shrink-0 text-muted">{docName(program)}</span>}
              <span className="shrink-0 text-muted">Line {e.line}</span>
              <span className="truncate">{e.message}</span>
            </button>
          ))}
        </section>
      )}

      <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line px-3 text-[11px] text-muted">
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              running && "bg-accent",
              snap.status === "waiting" && "bg-info",
              snap.status === "paused" && "bg-warn",
              snap.status === "error" && "bg-danger",
              (snap.status === "idle" || snap.status === "halted") && "bg-faint"
            )}
          />
          <span className="truncate">{snap.message}</span>
        </span>
        {toolsInAppMode && <span className="truncate text-faint">Pop-ups blocked; tools open inside this window</span>}
        <span className="ml-auto hidden shrink-0 items-center gap-4 font-mono md:flex">
          <span>{snap.codeBytes} B code · {snap.dataBytes} B data</span>
          <span>CS:IP {hex(snap.segs[1])}:{hex(snap.ipAddr)}</span>
          <span>{fmtCount(snap.cycles)} instr</span>
        </span>
      </footer>

      {tourStep && tourIndex !== null && (
        tourStep.window === "main"
          ? <Tour steps={tourSteps} index={tourIndex} onGo={goToTourStep} />
          : <TourElsewhere step={tourStep} onShow={() => goToTourStep(tourIndex)} onEnd={() => goToTourStep(null)} />
      )}

      {ws.asking && (
        <Modal title="Unsaved changes" onClose={() => ws.answer("cancel")}>
          <p className="mb-5 text-xs leading-relaxed text-muted">
            Save your changes to <span className="font-medium text-fg">{docName(ws.asking)}</span> before closing it?
          </p>
          <div className="flex items-center gap-2">
            <Button className="mr-auto text-danger enabled:hover:text-danger" onClick={() => ws.answer("discard")}>
              Don't save
            </Button>
            <Button variant="outline" onClick={() => ws.answer("cancel")}>Cancel</Button>
            <Button variant="primary" data-autofocus onClick={() => ws.answer("save")}>Save</Button>
          </div>
        </Modal>
      )}

      {toast && (
        <div
          role={toast.isError ? "alert" : "status"}
          className="fixed bottom-10 left-1/2 z-[1200] flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-lg border border-line bg-surface py-1.5 pl-3 pr-1.5 text-xs shadow-xl shadow-black/25"
        >
          <span className={cn("min-w-0 break-words", toast.isError && "text-danger")}>{toast.message}</span>
          <IconButton label="Dismiss" onClick={() => setToast(null)}>
            <X size={13} />
          </IconButton>
        </div>
      )}
      {toolWindows.map((entry) => {
        const panel = entry.name === "CPU"
          ? (
            <CpuPanel
              snap={snap}
              speeds={EXECUTION_SPEEDS}
              speedIdx={speedIdx}
              onSpeedIdx={setSpeedIdx}
              onRun={() => void onRun(programRef.current)}
              onPause={() => dispatchCpuAction("pause")}
              onStep={() => dispatchCpuAction("step")}
              onStepBack={() => dispatchCpuAction("step-back")}
              onReset={() => dispatchCpuAction("reset")}
              openTools={CPU_TOOLS.filter((name) => toolWindows.some((tool) => tool.name === name))}
              onLaunchTool={openToolWindow}
            />
          )
          : entry.name === "Console"
            ? <ConsolePanel machine={machine} snap={snap} />
            : entry.name === "Memory"
              ? <MemoryPanel machine={machine} snap={snap} />
              : entry.name === "Trace"
                ? <TracePanel machine={machine} />
                : entry.name === "Stack" ? <StackPanel machine={machine} snap={snap} />
                : entry.name === "ALU" ? <AluPanel snap={snap} />
                : entry.name === "ASCII" ? <AsciiPanel /> : entry.name === "Calculator" ? <CalculatorPanel /> : <ShortcutsPanel />;
        return createPortal(
          entry.inApp ? (
            <div className="in-app-tool-window flex h-full w-full flex-col bg-bg text-fg">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-line pl-3 pr-1 text-xs font-medium">
                <span>{entry.name}</span>
                <IconButton label={`Close ${entry.name} window`} onClick={() => closeToolWindow(entry.name)}>
                  <X size={13} />
                </IconButton>
              </div>
              <div className="min-h-0 min-w-0 flex-1">{panel}</div>
            </div>
          ) : panel,
          entry.root,
          entry.name
        );
      })}
    </div>
  );
}
