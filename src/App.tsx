import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getAllWindows, getCurrentWindow } from "@tauri-apps/api/window";
import type { EditorView } from "@codemirror/view";
import { FileCode2, AlertTriangle, CheckCircle2, CircleDot, X } from "lucide-react";
import { Machine, type Snapshot } from "./emulator/machine";
import { EXAMPLES, type Example } from "./examples";
import Header from "./components/Header";
import CodeEditor, { jumpToLine } from "./components/CodeEditor";
import { formatAssembly } from "./editor/asm8086";
import CpuPanel from "./components/CpuPanel";
import MemoryPanel from "./components/MemoryPanel";
import ConsolePanel from "./components/ConsolePanel";
import TracePanel from "./components/TracePanel";
import UpdateNotice from "./components/UpdateNotice";
import { cn, EXECUTION_SPEEDS, hex, fmtCount } from "./utils";
import { useUpdateCheck } from "./update";

const THEME_KEY = "emu8086.theme";
const FONT_SIZE_KEY = "emu8086.editor-font-size";
type Theme = "dark" | "light" | "system";
type ToolWindow = "CPU" | "Console" | "Memory" | "Trace";
type CpuAction = "run" | "pause" | "step" | "step-back" | "reset";
type ToolWindowEntry = { name: ToolWindow; window: Window | null; root: HTMLElement; inApp?: boolean };
const TOOL_WINDOW_SIZE: Record<ToolWindow, { width: number; height: number }> = {
  CPU: { width: 440, height: 440 },
  Console: { width: 640, height: 500 },
  Memory: { width: 720, height: 250 },
  Trace: { width: 1000, height: 520 },
};

function containsConsoleIo(source: string): boolean {
  const code = source.replace(/;[^\r\n]*/g, "");
  return /^\s*(?:[\w.$?@]+\s*:\s*)?(?:INT\s+(?:10H?|16H?|21H?|0X(?:10|16|21))\b|(?:IN|OUT)\s+)/im.test(code);
}

export default function App() {
  const machineRef = useRef<Machine | null>(null);
  if (!machineRef.current) machineRef.current = new Machine();
  const machine = machineRef.current;

  const [snap, setSnap] = useState<Snapshot>(() => machine.snapshot());
  const [code, setCode] = useState(EXAMPLES[0].code);
  const [activeExample, setActiveExample] = useState(EXAMPLES[0].title);
  const [isExampleOpen, setIsExampleOpen] = useState(true);
  const [speedIdx, setSpeedIdx] = useState(3);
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
    const stored = Number(localStorage.getItem(FONT_SIZE_KEY));
    return Number.isFinite(stored) ? Math.min(24, Math.max(9, stored)) : 11;
  });
  const viewRef = useRef<EditorView | null>(null);
  const { release, showNotice, checking, verdict, checkForUpdate, dismissRelease } = useUpdateCheck();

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
    localStorage.setItem(FONT_SIZE_KEY, String(editorFontSize));
  }, [editorFontSize]);

  const createNativeToolWindow = async (name: ToolWindow) => {
    const label = `${name.toLowerCase()}-tool`;
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
      await existing.setFocus();
      return;
    }

    const { width, height } = TOOL_WINDOW_SIZE[name];
    const child = new WebviewWindow(label, {
      url: name === "CPU"
        ? `/?toolWindow=${name}&theme=${resolvedTheme}&speedIdx=${speedIdx}`
        : `/?toolWindow=${name}&theme=${resolvedTheme}`,
      title: name,
      width,
      height,
      minWidth: width,
      minHeight: height,
      resizable: true,
    });
    void child.once("tauri://error", (event) => {
      console.error(`Unable to open the ${name} window.`, event.payload);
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
    const popup = window.open("", `emu8086-${name.toLowerCase()}`, `popup=yes,width=${width},height=${height},resizable=yes`);
    if (!popup) {
      const root = document.createElement("div");
      const offset = toolWindowsRef.current.size * 28;
      root.style.cssText = `position:fixed;z-index:1000;width:${width}px;height:${height}px;max-width:calc(100vw - 20px);left:${20 + offset}px;top:${20 + offset}px;resize:both;overflow:hidden;background:var(--app-bg);border:1px solid var(--app-border);box-shadow:0 12px 40px rgba(0,0,0,.35)`;
      document.body.appendChild(root);
      toolWindowsRef.current.set(name, { name, window: null, root, inApp: true });
      setToolsInAppMode(true);
      setToolWindows(Array.from(toolWindowsRef.current.values()));
      return;
    }

    popup.document.open();
    popup.document.write(`<!doctype html><html data-theme="${resolvedTheme}"><head><meta charset="utf-8"><title>${name}</title></head><body style="margin:0"></body></html>`);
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

  const openToolWindow = (name: ToolWindow) => {
    if (isTauri()) {
      void createNativeToolWindow(name).catch((error: unknown) => {
        console.error(`Unable to open the ${name} window.`, error);
        window.alert(`Unable to open the ${name} window.`);
      });
      return;
    }
    openBrowserToolWindow(name);
  };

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

  const closeAllToolWindows = async (cpuWindowIsClosing = false) => {
    for (const entry of toolWindowsRef.current.values()) {
      if (cpuWindowIsClosing && entry.name === "CPU") continue;
      if (entry.window) entry.window.close();
      else entry.root.remove();
    }
    toolWindowsRef.current.clear();
    setToolWindows([]);
    setToolsInAppMode(false);

    if (isTauri()) {
      const windows = await getAllWindows();
      await Promise.all(windows
        .filter((child) => child.label !== "main" && !(cpuWindowIsClosing && child.label === "cpu-tool"))
        .map((child) => child.close()));
    }
  };

  const endRunSession = (cpuWindowIsClosing = false) => {
    if (endingSessionRef.current) return;
    endingSessionRef.current = true;
    void Promise.all([machine.assemble(), closeAllToolWindows(cpuWindowIsClosing)])
      .catch((error: unknown) => console.error("Unable to end the emulator run session.", error))
      .finally(() => { endingSessionRef.current = false; });
  };

  const closeToolWindow = (name: ToolWindow) => {
    if (name === "CPU") endRunSession();
    else removeToolWindow(name);
  };

  /* ---------- machine wiring ---------- */
  useEffect(() => machine.subscribe(() => setSnap(machine.snapshot())), [machine]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void listen<Snapshot>("tool-machine-update", (event) => machine.receiveSnapshot(event.payload))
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
          endRunSession(true);
        }
      };
      const onBeforeUnload = () => {
        editorClosingRef.current = true;
        for (const entry of toolWindowsRef.current.values()) {
          if (entry.window) entry.window.close();
          else entry.root.remove();
        }
      };
      window.addEventListener("message", onMessage);
      window.addEventListener("beforeunload", onBeforeUnload);
      return () => {
        window.removeEventListener("message", onMessage);
        window.removeEventListener("beforeunload", onBeforeUnload);
      };
    }

    let active = true;
    const unlisteners: Array<() => void> = [];
    const currentWindow = getCurrentWindow();
    void currentWindow.onCloseRequested((event) => {
      if (editorClosingRef.current) return;
      event.preventDefault();
      editorClosingRef.current = true;
      void (async () => {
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
      if (!editorClosingRef.current) endRunSession(true);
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
        if (!open.some((entry) => entry.name === "CPU")) endRunSession(true);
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
  }, [machine, speedIdx]);

  useEffect(() => {
    machine.setSource(EXAMPLES[0].code);
    machine.assemble();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onChange = (v: string) => {
    setCode(v);
    machine.setSource(v);
  };

  const pickExample = (ex: Example) => {
    setCode(ex.code);
    setActiveExample(ex.title);
    setIsExampleOpen(true);
    machine.setSource(ex.code);
    machine.assemble();
  };

  const openCode = (nextCode: string, fileName: string) => {
    setCode(nextCode);
    setActiveExample(fileName.replace(/\.(?:asm|txt)$/i, "") || "Untitled");
    setIsExampleOpen(false);
    machine.setSource(nextCode);
    machine.assemble();
  };

  const newFile = () => {
    setCode("");
    setActiveExample("Untitled");
    setIsExampleOpen(false);
    machine.setSource("");
    machine.assemble();
  };

  const onAssemble = async () => {
    try {
      if (await machine.assemble()) openToolWindow("CPU");
    } catch (error) {
      console.error("Unable to assemble the program.", error);
      window.alert("Unable to assemble the program.");
    }
  };

  const onRun = async () => {
    try {
      const status = machine.snapshot().status;
      if ((machine.dirty || status === "halted" || status === "error") && !(await machine.assemble())) return;
      openToolWindow("CPU");
      if (containsConsoleIo(code)) {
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
      window.alert("Unable to run the program.");
    }
  };

  const handleCpuAction = async (action: CpuAction) => {
    switch (action) {
      case "run":
        await onRun();
        break;
      case "pause":
        await machine.pause();
        break;
      case "step":
        await machine.step();
        break;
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
      window.alert(`Unable to ${action} the emulator.`);
    });
  };

  const cpuActionHandlerRef = useRef(handleCpuAction);
  cpuActionHandlerRef.current = handleCpuAction;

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
  const execLine =
    snap.status === "running" || snap.status === "paused" || snap.status === "waiting" || snap.status === "halted"
      ? snap.execLine
      : null;

  return (
    <div
      className="flex h-screen flex-col overflow-hidden bg-[var(--app-bg)] text-[var(--app-text)]"
      onContextMenu={(event) => event.preventDefault()}
    >
      <UpdateNotice release={showNotice ? release : null} onDismiss={dismissRelease} />

      <Header
        onAssemble={() => void onAssemble()}
        examples={EXAMPLES}
        activeExample={activeExample}
        onPickExample={pickExample}
        code={code}
        onOpenCode={openCode}
        onNewFile={newFile}
        isExampleOpen={isExampleOpen}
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
      />

      <main className="min-h-0 flex-1 overflow-hidden p-2">
        <section className="flex h-full min-h-0 flex-col overflow-hidden border border-[var(--app-border)] bg-[var(--app-surface)]">
            <header className="flex items-center justify-between gap-2 border-b border-[var(--app-border)] px-3 py-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileCode2 size={12} className="shrink-0 text-zinc-500" />
                <span className="font-mono text-[11px] font-medium text-zinc-300">main.asm</span>
                {snap.dirty ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold tracking-widest text-amber-300">
                    <CircleDot size={8} />
                    EDITED
                  </span>
                ) : snap.errors.length === 0 ? (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold tracking-widest text-emerald-300">
                    <CheckCircle2 size={8} />
                    ASSEMBLED
                  </span>
                ) : (
                  <span className="flex shrink-0 items-center gap-1 rounded-full border border-red-400/25 bg-red-500/10 px-2 py-0.5 text-[9px] font-bold tracking-widest text-red-300">
                    <AlertTriangle size={8} />
                    {snap.errors.length} ERROR{snap.errors.length === 1 ? "" : "S"}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden font-mono text-[9px] tracking-wider text-zinc-600 sm:block">
                  {snap.codeBytes}B code · {snap.dataBytes}B data
                </span>
              </div>
            </header>

            <div className="min-h-0 flex-1">
              <CodeEditor
                value={code}
                onChange={onChange}
                execLine={execLine}
                running={snap.status === "running"}
                vimEnabled={vimOn}
                completionEnabled={completionOn}
                onRunShortcut={onRun}
                onStepShortcut={() => machine.step()}
                onFormatShortcut={formatAssembly}
                onViewReady={(v) => (viewRef.current = v)}
                fontSize={editorFontSize}
                theme={resolvedTheme}
              />
            </div>

            {snap.errors.length > 0 && (
              <div className="max-h-24 overflow-y-auto border-t border-red-400/15 px-3.5 py-2">
                {snap.errors.slice(0, 4).map((e, i) => (
                  <button
                    key={i}
                    onClick={() => jumpToLine(viewRef.current, e.line)}
                    className="flex w-full items-center gap-2 rounded px-1 py-[3px] text-left font-mono text-[11px] text-red-300/90 transition-colors hover:bg-red-500/10"
                  >
                    <AlertTriangle size={10} className="shrink-0 text-red-400/70" />
                    <span className="shrink-0 text-red-400/70">line {e.line}</span>
                    <span className="truncate">{e.message}</span>
                  </button>
                ))}
                {snap.errors.length > 4 && (
                  <p className="px-1 pt-1 font-mono text-[10px] text-red-300/50">+ {snap.errors.length - 4} more…</p>
                )}
              </div>
            )}
        </section>
      </main>

      {/* ---------------- status bar ---------------- */}
      <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden border-t border-[var(--app-border)] px-3 font-mono text-[10px] text-zinc-500">
        <span className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "h-1.5 w-1.5 shrink-0 rounded-full",
              snap.status === "running" && "bg-emerald-400 dot-pulse",
              snap.status === "waiting" && "bg-sky-400 dot-pulse",
              snap.status === "paused" && "bg-amber-400",
              snap.status === "error" && "bg-red-400",
              (snap.status === "idle" || snap.status === "halted") && "bg-zinc-500"
            )}
          />
          <span className="truncate">{snap.message}</span>
        </span>
        <span className="ml-auto hidden shrink-0 items-center gap-4 md:flex">
          <span>
            CS:IP{" "}
            <span className="text-zinc-300">
              {hex(snap.segs[1])}:{hex(snap.ipAddr)}
            </span>
          </span>
          <span className="max-w-56 truncate">
            <span className="text-zinc-600">next&nbsp;</span>
            <span className="text-sky-300/80">{snap.current}</span>
          </span>
          <span>
            <span className="text-zinc-600">undo </span>
            <span className={snap.canStepBack ? "text-amber-300/80" : "text-zinc-600"}>{snap.historyDepth}</span>
          </span>
          <span>
            <span className="text-emerald-400/80">{fmtCount(snap.cycles)}</span> instr
          </span>
        </span>
        {toolsInAppMode && <span className="text-[9px] text-zinc-600">Pop-ups blocked; tools are shown as separate in-app windows</span>}
      </footer>
      {toolWindows.map((entry) => {
        const panel = entry.name === "CPU"
          ? (
            <CpuPanel
              snap={snap}
              speeds={EXECUTION_SPEEDS}
              speedIdx={speedIdx}
              onSpeedIdx={setSpeedIdx}
              onRun={() => void onRun()}
              onPause={() => dispatchCpuAction("pause")}
              onStep={() => dispatchCpuAction("step")}
              onStepBack={() => dispatchCpuAction("step-back")}
              onReset={() => dispatchCpuAction("reset")}
              openTools={toolWindows.reduce<Array<"Console" | "Memory" | "Trace">>((open, tool) => {
                if (tool.name !== "CPU") open.push(tool.name);
                return open;
              }, [])}
              onLaunchTool={openToolWindow}
            />
          )
          : entry.name === "Console"
            ? <ConsolePanel machine={machine} snap={snap} />
            : entry.name === "Memory"
              ? <MemoryPanel machine={machine} snap={snap} />
              : <TracePanel machine={machine} />;
        return createPortal(
          entry.inApp ? (
            <div className="in-app-tool-window flex h-full w-full flex-col border border-[var(--app-border)] bg-[var(--app-surface)]">
              <div className="flex h-8 shrink-0 items-center justify-between border-b border-[var(--app-border)] px-2 text-[11px] text-zinc-400">
                <span>{entry.name}</span>
                <button onClick={() => closeToolWindow(entry.name)} aria-label={`Close ${entry.name} window`} className="grid h-6 w-6 place-items-center text-zinc-500 hover:text-zinc-100">
                  <X size={13} />
                </button>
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
