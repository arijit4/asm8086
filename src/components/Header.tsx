import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import {
  Play, Pause, StepForward, StepBack, RotateCcw, Hammer, File, FolderOpen, Download, ChevronDown,
  Gauge, Check, ChevronRight, ArrowLeft, Info, X,
  Settings, Sun, Moon, Monitor, Minus, Plus, RefreshCw,
} from "lucide-react";
import type { Snapshot } from "../emulator/machine";
import type { Example } from "../examples";
import { cn, fmtSpeed } from "../utils";

type Theme = "dark" | "light" | "system";

interface SavePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<{
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<Array<{
    name: string;
    getFile: () => Promise<File>;
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>>;
}

interface BtnProps {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  variant?: "ghost" | "run" | "warn";
  title?: string;
  pulse?: boolean;
}

// @ts-ignore
function Btn({ icon, label, onClick, disabled, variant = "ghost", pulse }: BtnProps) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group/btn flex h-8 shrink-0 items-center gap-1.5 border-b-2 border-transparent px-2 text-[11px] font-medium transition-colors",
        variant === "run" &&
          "border-emerald-500 text-emerald-400 hover:bg-white/[0.04]",
        variant === "warn" &&
          "border-amber-500 text-amber-400 hover:bg-white/[0.04]",
        variant === "ghost" &&
          "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
        disabled && "cursor-not-allowed opacity-35"
      )}
    >
      <span className={cn(pulse && !disabled && "dot-pulse")}>{icon}</span>
      <span className="topbar-button-label hidden sm:inline">{label}</span>
    </button>
  );
}

const STATUS_STYLE: Record<string, { dot: string; text: string; label: string }> = {
  idle: { dot: "bg-zinc-400", text: "text-zinc-400 border-white/10 bg-white/[0.04]", label: "READY" },
  running: { dot: "bg-emerald-400 dot-pulse", text: "text-emerald-300 border-emerald-400/30 bg-emerald-500/10", label: "RUNNING" },
  paused: { dot: "bg-amber-400", text: "text-amber-300 border-amber-400/30 bg-amber-500/10", label: "PAUSED" },
  waiting: { dot: "bg-sky-400 dot-pulse", text: "text-sky-300 border-sky-400/30 bg-sky-500/10", label: "INPUT" },
  halted: { dot: "bg-zinc-500", text: "text-zinc-400 border-white/10 bg-white/[0.04]", label: "HALTED" },
  error: { dot: "bg-red-400 dot-pulse", text: "text-red-300 border-red-400/30 bg-red-500/10", label: "ERROR" },
};

interface Props {
  snap: Snapshot;
  onRun: () => void;
  onPause: () => void;
  onStep: () => void;
  onStepBack: () => void;
  onReset: () => void;
  onAssemble: () => void;
  speeds: number[];
  speedIdx: number;
  onSpeedIdx: (i: number) => void;
  examples: Example[];
  activeExample: string;
  onPickExample: (e: Example) => void;
  code: string;
  onOpenCode: (code: string, fileName: string) => void;
  onNewFile: () => void;
  isExampleOpen: boolean;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  editorFontSize: number;
  onEditorFontSize: (size: number) => void;
  vimOn: boolean;
  onVim: (enabled: boolean) => void;
  completionOn: boolean;
  onCompletion: (enabled: boolean) => void;
  updateAvailable: boolean;
  checkingForUpdate: boolean;
  updateVerdict: string | null;
  onCheckForUpdate: () => void;
}

export default function Header(p: Props) {
  const [fileOpen, setFileOpen] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<"Appearance" | "Editor" | "Execution" | "Updates" | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLDivElement>(null);
  const settingsRef = useRef<HTMLDivElement>(null);
  const helpCloseRef = useRef<HTMLButtonElement>(null);
  const openedFileRef = useRef<{
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  } | null>(null);
  const st = STATUS_STYLE[p.snap.status];
  const running = p.snap.status === "running";
  const waiting = p.snap.status === "waiting";

  useEffect(() => {
    getVersion()
      .then(setAppVersion)
      .catch((error) => console.warn("Unable to determine the app version.", error));
  }, []);

  useEffect(() => {
    if (!fileOpen && !settingsOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;

      if (fileOpen && !fileRef.current?.contains(target)) {
        setFileOpen(false);
        setExamplesOpen(false);
      }
      if (settingsOpen && !settingsRef.current?.contains(target)) {
        setSettingsOpen(false);
        setSettingsSection(null);
      }
    };

    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [fileOpen, settingsOpen]);

  useEffect(() => {
    if (!helpOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    helpCloseRef.current?.focus();

    const handleDialogKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setHelpOpen(false);
      } else if (event.key === "Tab") {
        event.preventDefault();
        helpCloseRef.current?.focus();
      }
    };

    document.addEventListener("keydown", handleDialogKeyDown);
    return () => {
      document.removeEventListener("keydown", handleDialogKeyDown);
      previousFocus?.focus();
    };
  }, [helpOpen]);

  const saveAsCode = async () => {
    const baseName = p.activeExample.trim().replace(/\.[^/.]+$/, "").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") || "main";
    const picker = (window as SavePickerWindow).showSaveFilePicker;

    if (!picker) {
      window.alert("Saving to a chosen location is not supported by this browser. Please use a Chromium-based browser.");
      return;
    }

    try {
      const handle = await picker({
        suggestedName: `${baseName}.asm`,
        types: [{ description: "Assembly", accept: { "text/plain": [".asm"] } }],
      });
      openedFileRef.current = handle;
      const writable = await handle.createWritable();
      await writable.write(p.code);
      await writable.close();
      setFileOpen(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Unable to save the assembly file.", error);
      window.alert("Unable to save the assembly file.");
    }
  };

  const saveCode = async () => {
    if (!openedFileRef.current) {
      await saveAsCode();
      return;
    }

    try {
      const writable = await openedFileRef.current.createWritable();
      await writable.write(p.code);
      await writable.close();
      setFileOpen(false);
    } catch (error) {
      console.error("Unable to save the opened assembly file.", error);
    }
  };

  const createNewFile = () => {
    openedFileRef.current = null;
    p.onNewFile();
    setFileOpen(false);
  };

  const openFile = async () => {
    const openPicker = (window as SavePickerWindow).showOpenFilePicker;
    if (!openPicker) {
      fileInputRef.current?.click();
      setFileOpen(false);
      return;
    }

    try {
      const [handle] = await openPicker({
        multiple: false,
        types: [{ description: "Assembly or text", accept: { "text/plain": [".asm", ".txt"] } }],
      });
      if (!handle) return;
      const file = await handle.getFile();
      openedFileRef.current = handle;
      p.onOpenCode(await file.text(), file.name);
      setFileOpen(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Unable to open the assembly file.", error);
    }
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    openedFileRef.current = null;
    const text = await file.text();
    p.onOpenCode(text, file.name);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
      event.preventDefault();
      if (event.shiftKey) {
        void saveAsCode();
      } else if (!p.isExampleOpen) {
        void saveCode();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  });

  return (
    <>
    <header className="relative z-30 flex h-12 shrink-0 items-center gap-2 border-b border-[var(--app-border)] px-3 sm:px-4 [container-name:app-topbar] [container-type:inline-size]">
      <div className="topbar-brand flex shrink-0 items-center gap-3">
        <div className="flex items-baseline gap-2">
          <h1 className="text-sm font-semibold tracking-tight text-zinc-100">asm8086</h1>
          <span className="topbar-version text-[10px] text-zinc-500">{appVersion ? `v${appVersion}` : ""}</span>
        </div>
      </div>

      <div className="topbar-divider mx-1 h-5 w-px shrink-0 bg-[var(--app-border)] sm:mx-2" />

      <div className="topbar-controls flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {running ? (
          <Btn icon={<Pause size={13} />} label="Pause" onClick={p.onPause} variant="warn" />
        ) : (
          <Btn
            icon={<Play size={13} />}
            label={p.snap.status === "paused" ? "Resume" : "Run"}
            onClick={p.onRun}
            variant="run"
            disabled={waiting}
          />
        )}
        <div className="topbar-back shrink-0">
          <Btn
            icon={<StepBack size={13} />}
            label="Back"
            onClick={p.onStepBack}
            disabled={running || waiting || !p.snap.canStepBack}
          />
        </div>
        <div className="topbar-step shrink-0">
          <Btn icon={<StepForward size={13} />} label="Step" onClick={p.onStep} disabled={running || waiting} />
        </div>
        <div className="topbar-reset shrink-0">
          <Btn icon={<RotateCcw size={13} />} label="Reset" onClick={p.onReset} />
        </div>
        <div className="topbar-assemble-group flex shrink-0 items-center">
          <div className="mx-0.5 h-5 w-px shrink-0 bg-[var(--app-border)]" />
          <Btn icon={<Hammer size={13} />} label="Assemble" onClick={p.onAssemble} />
        </div>

        <div className={cn("topbar-status ml-1 hidden shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-widest md:flex", st.text)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", st.dot)} />
          {st.label}
        </div>
      </div>
      {/* file menu */}
      <div ref={fileRef} className="topbar-file relative shrink-0">
        <button
          onClick={() => {
            setFileOpen((v) => !v);
            setExamplesOpen(false);
          }}
          aria-expanded={fileOpen}
          className="flex h-8 items-center gap-1.5 px-2 text-[11px] text-zinc-400 hover:text-zinc-100"
        >
          <File size={13} className="shrink-0" />
          <span className="topbar-menu-label">File</span>
          <ChevronDown size={12} className={cn("text-zinc-500 transition-transform", fileOpen && "rotate-180")} />
        </button>
        {fileOpen && (
          <div className="absolute right-0 z-[100] mt-2 w-56 overflow-visible rounded-xl border border-white/10 bg-[#0d1015]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
            <button onClick={createNewFile} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100">
              <File size={14} className="ml-0.5 mr-0.5 text-zinc-500" />
              New file
            </button>
            <button onClick={openFile} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100">
              <FolderOpen size={14} className="ml-0.5 mr-0.5 text-zinc-500" />
              Open
            </button>
            <button
              onClick={() => void saveCode()}
              disabled={p.isExampleOpen}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
            >
              <Download size={14} className="ml-0.5 mr-0.5 text-zinc-500" />
              <span className="flex-1">Save</span>
              <kbd className="font-mono text-[9px] text-zinc-600">Ctrl+S</kbd>
            </button>
            <button onClick={() => void saveAsCode()} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100">
              <Download size={14} className="ml-0.5 mr-0.5 text-zinc-500" />
              <span className="flex-1">Save as</span>
              <kbd className="font-mono text-[9px] text-zinc-600">Ctrl+Shift+S</kbd>
            </button>
            <div className="relative">
              <button
                onClick={() => setExamplesOpen((v) => !v)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12px] text-zinc-300 hover:bg-white/[0.07] hover:text-zinc-100"
              >
                <File size={14} className="ml-0.5 mr-0.5 text-zinc-500" />
                <span className="flex-1">Examples</span>
                <ChevronDown size={12} className={cn("text-zinc-500 transition-transform", examplesOpen && "rotate-180")} />
              </button>
              {examplesOpen && (
                <div className="absolute right-full top-0 mr-1 w-80 overflow-hidden rounded-xl border border-white/10 bg-[#0d1015]/95 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
                  <div className="border-b border-white/[0.06] px-2.5 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">Example programs</p>
                  </div>
                  <div className="max-h-80 overflow-y-auto">
                    {p.examples.map((ex) => (
                      <button
                        key={ex.id}
                        onClick={() => {
                          p.onPickExample(ex);
                          setFileOpen(false);
                          setExamplesOpen(false);
                        }}
                        className="group flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-emerald-500/[0.08]"
                      >
                        <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border border-white/10 bg-white/[0.04] font-mono text-[9px] text-zinc-500 group-hover:border-emerald-400/30 group-hover:text-emerald-400">
                          {ex.id.replace("ex", "")}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-200">
                            {ex.title}
                            {ex.title === p.activeExample && <Check size={11} className="text-emerald-400" />}
                          </span>
                          <span className="block truncate font-mono text-[10px] text-zinc-500">{ex.tag}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <input ref={fileInputRef} type="file" accept=".asm,.txt,text/plain" className="hidden" onChange={handleFileChange} />

      <div ref={settingsRef} className="topbar-settings relative shrink-0">
        <button
          onClick={() => {
            setSettingsOpen((v) => !v);
            setSettingsSection(null);
          }}
          aria-label="Settings"
          aria-expanded={settingsOpen}
          className="flex h-8 items-center gap-1.5 px-2 text-[11px] text-zinc-400 hover:text-zinc-100"
        >
          <Settings size={13} />
          <span className="topbar-menu-label">Settings</span>
          <ChevronDown size={12} />
          {p.updateAvailable && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />}
        </button>
        {settingsOpen && (
          <div className="absolute right-0 z-[100] mt-1 w-64 border border-[var(--app-border)] bg-[var(--app-surface)] p-1 shadow-xl">
            {settingsSection ? (
              <>
                <button onClick={() => setSettingsSection(null)} className="flex w-full items-center gap-2 border-b border-[var(--app-border)] px-2 py-2 text-left text-[11px] text-zinc-500 hover:text-zinc-200">
                  <ArrowLeft size={12} /> Settings / {settingsSection}
                </button>
                {settingsSection === "Appearance" && (
                  <div className="space-y-2 p-2">
                    <p className="text-[11px] text-zinc-400">Theme</p>
                    <div className="flex gap-1">
                      {([["dark", Moon, "Dark"], ["light", Sun, "Light"], ["system", Monitor, "System"]] as const).map(([value, Icon, label]) => (
                        <button key={value} onClick={() => p.onTheme(value)} className={cn("flex flex-1 flex-col items-center gap-1 border px-2 py-2 text-[10px]", p.theme === value ? "border-emerald-500 text-emerald-400" : "border-[var(--app-border)] text-zinc-500")}>
                          <Icon size={13} />{label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {settingsSection === "Editor" && (
                  <div className="space-y-3 p-2">
                    <label className="flex items-center justify-between text-[11px] text-zinc-300">
                      Vim keybindings
                      <input type="checkbox" checked={p.vimOn} onChange={(event) => p.onVim(event.target.checked)} />
                    </label>
                    <label className="flex items-center justify-between text-[11px] text-zinc-300">
                      Code completion
                      <input type="checkbox" checked={p.completionOn} onChange={(event) => p.onCompletion(event.target.checked)} />
                    </label>
                    <div className="flex items-center gap-2 text-[11px] text-zinc-300">
                      <span className="flex-1">Font size: {p.editorFontSize}px</span>
                      <button onClick={() => p.onEditorFontSize(Math.max(9, p.editorFontSize - 1))} aria-label="Decrease editor font size"><Minus size={13} /></button>
                      <input type="range" min={9} max={24} value={p.editorFontSize} onChange={(event) => p.onEditorFontSize(Number(event.target.value))} className="slider w-20" aria-label="Editor font size" />
                      <button onClick={() => p.onEditorFontSize(Math.min(24, p.editorFontSize + 1))} aria-label="Increase editor font size"><Plus size={13} /></button>
                    </div>
                  </div>
                )}
                {settingsSection === "Execution" && (
                  <div className="space-y-2 p-2">
                    <div className="flex items-center justify-between text-[11px] text-zinc-300">
                      <span className="flex items-center gap-2"><Gauge size={13} />Speed</span>
                      <span className="font-mono text-zinc-500">{fmtSpeed(p.speeds[p.speedIdx])}</span>
                    </div>
                    <input type="range" min={0} max={p.speeds.length - 1} step={1} value={p.speedIdx} onChange={(event) => p.onSpeedIdx(Number(event.target.value))} className="slider w-full" aria-label="Emulation speed" />
                  </div>
                )}
                {settingsSection === "Updates" && (
                  <div className="p-2">
                    <button onClick={p.onCheckForUpdate} disabled={p.checkingForUpdate} className="flex w-full items-center justify-between py-1 text-left text-[11px] text-zinc-300 hover:text-zinc-100 disabled:opacity-50">
                      {p.checkingForUpdate ? "Checking for updates..." : "Check for updates"}
                      <RefreshCw size={13} className={cn(p.checkingForUpdate && "animate-spin")} />
                    </button>
                    {p.updateVerdict && <p className="mt-2 text-[10px] text-zinc-500" role="status">{p.updateVerdict}</p>}
                  </div>
                )}
              </>
            ) : (
              <div>
                {(["Appearance", "Editor", "Execution", "Updates"] as const).map((section) => (
                  <button key={section} onClick={() => setSettingsSection(section)} className="flex w-full items-center justify-between px-2 py-2 text-left text-[11px] text-zinc-300 hover:bg-white/[0.04]">
                    {section}<ChevronRight size={12} className="text-zinc-500" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="topbar-help relative shrink-0">
        <button onClick={() => setHelpOpen((open) => !open)} aria-label="Help and keyboard shortcuts" aria-expanded={helpOpen} className="flex h-8 items-center gap-1.5 px-2 text-[11px] text-zinc-500 hover:text-zinc-100">
          <Info size={15} />
          <span className="topbar-menu-label">Info</span>
        </button>
      </div>
    </header>
    {helpOpen && createPortal(
      <div
        className="fixed inset-0 z-[100] grid place-items-center bg-black/65 p-4 backdrop-blur-sm"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setHelpOpen(false);
        }}
      >
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="help-dialog-title"
          className="w-full max-w-lg border border-[var(--app-border)] bg-[var(--app-surface)] p-5 shadow-2xl shadow-black/50"
        >
          <div className="mb-3 flex items-center justify-between gap-4">
            <h2 id="help-dialog-title" className="text-sm font-semibold text-zinc-100">Quick guide</h2>
            <button
              ref={helpCloseRef}
              onClick={() => setHelpOpen(false)}
              aria-label="Close help dialog"
              className="grid h-8 w-8 shrink-0 place-items-center text-zinc-500 hover:text-zinc-100"
            >
              <X size={16} />
            </button>
          </div>
          <p className="mb-4 text-[12px] leading-relaxed text-zinc-400">
            Write 8086 assembly, assemble it, then run or step through the program. CPU and memory open when you run; the Console opens only when the code uses I/O. Use the Console for input prompts. Tool windows fit their contents, with an in-app fallback if browser pop-ups are blocked.
          </p>
          <div className="border-t border-[var(--app-border)] pt-3">
            <h3 className="mb-2 text-[10px] font-bold uppercase tracking-widest text-zinc-500">Keyboard shortcuts</h3>
            <dl className="space-y-2 text-[11px] text-zinc-400">
              <div className="flex items-center justify-between gap-4"><dt>Run</dt><dd><kbd className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">Ctrl+Enter</kbd></dd></div>
              <div className="flex items-center justify-between gap-4"><dt>Step one instruction</dt><dd><kbd className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">F10</kbd></dd></div>
              <div className="flex items-center justify-between gap-4"><dt>Format source</dt><dd><kbd className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">Ctrl+Alt+L</kbd></dd></div>
              <div className="flex items-center justify-between gap-4"><dt>Save file</dt><dd><kbd className="rounded border border-white/10 bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">Ctrl+S</kbd></dd></div>
            </dl>
          </div>
        </section>
      </div>,
      document.body
    )}
    </>
  );
}
