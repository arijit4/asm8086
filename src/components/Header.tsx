import { useEffect, useState, type ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import {
  BookOpen, Calculator, ChevronDown, CircleHelp, Columns2, FilePlus2, FolderInput, FolderOpen, Hammer, Minus, Monitor, Moon,
  Play, Plus, RefreshCw, Rows2, Save, SaveAll, Settings, Sun, Table2, Wrench, X,
} from "lucide-react";
import packageJson from "../../package.json";
import type { Example } from "../examples";
import { cn, type ReferenceToolName } from "../utils";
import { Button, IconButton, Kbd, Logo, Modal } from "./ui";

export type Theme = "dark" | "light" | "system";

interface Props {
  onNew: () => void;
  onOpen: () => void;
  onOpenFolder: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onClose: () => void;
  onSplit: (direction: "row" | "column") => void;
  onOpenTool: (name: ReferenceToolName) => void;
  examples: Example[];
  onPickExample: (example: Example) => void;
  onAssemble: () => void;
  onRun: () => void;
  running: boolean;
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
  onShowUpdate: () => void;
  autoUpdate: boolean;
  onAutoUpdate: (enabled: boolean) => void;
}

type MenuName = "file" | "examples" | "tools" | "settings";

const SHORTCUTS: Array<[string, string]> = [
  ["Run", "Ctrl+Enter"],
  ["Step one instruction", "F10"],
  ["Format source", "Ctrl+Alt+L"],
  ["Find", "Ctrl+F"],
  ["Open file", "Ctrl+O"],
  ["Open folder", "Ctrl+Shift+O"],
  ["Accept suggestion", "Tab"],
  ["Show suggestions", "Ctrl+Space"],
  ["Toggle Vim mode", "Ctrl+Alt+V"],
  ["Toggle file tree", "Ctrl+B"],
  ["Save", "Ctrl+S"],
  ["Save as", "Ctrl+Shift+S"],
  ["Close tab", "Ctrl+W"],
  ["Next tab", "Ctrl+Tab"],
  ["Split right", "Ctrl+\\"],
];

function MenuItem({ icon, label, hint, onClick }: { icon?: ReactNode; label: ReactNode; hint?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-hover"
    >
      {icon && <span className="text-muted">{icon}</span>}
      <span className="min-w-0 flex-1">{label}</span>
      {hint && <span className="font-mono text-[10px] text-faint">{hint}</span>}
    </button>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-4 py-1.5 text-xs">
      {label}
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span className="relative h-4 w-7 rounded-full bg-line transition after:absolute after:left-0.5 after:top-0.5 after:h-3 after:w-3 after:rounded-full after:bg-white after:shadow after:transition peer-checked:bg-accent peer-checked:after:translate-x-3 peer-focus-visible:outline-2 peer-focus-visible:outline-accent" />
    </label>
  );
}

export default function Header(p: Props) {
  const [menu, setMenu] = useState<MenuName | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      if (!target.closest?.("[data-menu]")) setMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  const toggle = (name: MenuName) => setMenu((current) => (current === name ? null : name));
  const pick = (action: () => void) => () => {
    setMenu(null);
    action();
  };

  const dropdown = (name: MenuName, trigger: ReactNode, content: ReactNode, className: string) => (
    <div data-menu className="relative">
      {trigger}
      {menu === name && (
        <div
          className={cn(
            "absolute top-full z-[100] mt-1.5 rounded-lg border border-line bg-surface p-1 shadow-xl shadow-black/20",
            className
          )}
        >
          {content}
        </div>
      )}
    </div>
  );

  const menuButton = (name: MenuName, label: string, icon: ReactNode) => (
    <Button onClick={() => toggle(name)} aria-expanded={menu === name} aria-haspopup="menu" aria-label={label}>
      {icon}
      <span className="topbar-label">{label}</span>
      <ChevronDown size={11} className="opacity-60" />
    </Button>
  );

  return (
    <>
      <header
        className="relative z-30 flex h-12 shrink-0 items-center gap-1 border-b border-line px-3 [container-name:app-topbar] [container-type:inline-size]"
      >
        <div className="mr-3 flex items-center gap-2">
          <Logo />
          <h1 className="topbar-label text-[13px] font-semibold tracking-tight">asm8086</h1>
        </div>

        {dropdown(
          "file",
          menuButton("file", "File", <FilePlus2 size={14} />),
          <div role="menu">
            <MenuItem icon={<FilePlus2 size={14} />} label="New" hint={isTauri() ? "Ctrl+N" : undefined} onClick={pick(p.onNew)} />
            <MenuItem icon={<FolderOpen size={14} />} label="Open…" hint="Ctrl+O" onClick={pick(p.onOpen)} />
            {isTauri() && <MenuItem icon={<FolderInput size={14} />} label="Open folder…" hint="Ctrl+Shift+O" onClick={pick(p.onOpenFolder)} />}
            <div className="my-1 border-t border-line" />
            <MenuItem icon={<Save size={14} />} label="Save" hint="Ctrl+S" onClick={pick(p.onSave)} />
            <MenuItem icon={<SaveAll size={14} />} label="Save as…" hint="Ctrl+Shift+S" onClick={pick(p.onSaveAs)} />
            <div className="my-1 border-t border-line" />
            <MenuItem icon={<Columns2 size={14} />} label="Split right" hint="Ctrl+\\" onClick={pick(() => p.onSplit("row"))} />
            <MenuItem icon={<Rows2 size={14} />} label="Split down" onClick={pick(() => p.onSplit("column"))} />
            <MenuItem icon={<X size={14} />} label="Close tab" hint="Ctrl+W" onClick={pick(p.onClose)} />
          </div>,
          "left-0 w-56"
        )}

        {dropdown(
          "examples",
          menuButton("examples", "Examples", <BookOpen size={14} />),
          <div role="menu" className="max-h-[70vh] overflow-y-auto">
            {p.examples.map((example) => (
              <MenuItem
                key={example.id}
                label={
                  <>
                    <span className="block font-medium">{example.title}</span>
                    <span className="block truncate text-[11px] text-muted">{example.tag}</span>
                  </>
                }
                onClick={pick(() => p.onPickExample(example))}
              />
            ))}
          </div>,
          "left-0 w-72"
        )}

        {dropdown(
          "tools",
          menuButton("tools", "Tools", <Wrench size={14} />),
          <div role="menu">
            <MenuItem icon={<Table2 size={14} />} label="ASCII chart" onClick={pick(() => p.onOpenTool("ASCII"))} />
            <MenuItem icon={<Calculator size={14} />} label="Calculator" onClick={pick(() => p.onOpenTool("Calculator"))} />
          </div>,
          "left-0 w-44"
        )}

        <div className="ml-auto flex items-center gap-1">
          <Button variant="outline" onClick={p.onAssemble} title="Assemble and open the CPU window">
            <Hammer size={13} />
            <span className="topbar-label">Assemble</span>
          </Button>
          <Button variant="primary" onClick={p.onRun} disabled={p.running} title="Run (Ctrl+Enter)">
            <Play size={13} fill="currentColor" />
            <span className="topbar-label">{p.running ? "Running" : "Run"}</span>
          </Button>

          <span className="mx-1.5 h-4 w-px bg-line" />

          {dropdown(
            "settings",
            <IconButton label="Settings" onClick={() => toggle("settings")} aria-expanded={menu === "settings"} className="relative">
              <Settings size={15} />
              {p.updateAvailable && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent" />}
            </IconButton>,
            <div className="p-2">
              <p className="mb-1.5 text-[11px] font-medium text-muted">Theme</p>
              <div className="flex gap-0.5 rounded-lg border border-line p-0.5">
                {([["light", Sun, "Light"], ["dark", Moon, "Dark"], ["system", Monitor, "System"]] as const).map(
                  ([value, Icon, label]) => (
                    <Button
                      key={value}
                      onClick={() => p.onTheme(value)}
                      aria-pressed={p.theme === value}
                      className={cn("h-6 flex-1 px-1", p.theme === value && "bg-hover text-fg")}
                    >
                      <Icon size={12} /> {label}
                    </Button>
                  )
                )}
              </div>

              <p className="mb-1 mt-3 text-[11px] font-medium text-muted">Editor</p>
              <div className="flex items-center justify-between py-0.5 text-xs">
                Font size
                <div className="flex items-center gap-1">
                  <IconButton label="Decrease font size" disabled={p.editorFontSize <= 9} onClick={() => p.onEditorFontSize(p.editorFontSize - 1)}>
                    <Minus size={12} />
                  </IconButton>
                  <span className="w-8 text-center tabular-nums text-muted">{p.editorFontSize}</span>
                  <IconButton label="Increase font size" disabled={p.editorFontSize >= 24} onClick={() => p.onEditorFontSize(p.editorFontSize + 1)}>
                    <Plus size={12} />
                  </IconButton>
                </div>
              </div>
              <Toggle label="Vim keybindings" checked={p.vimOn} onChange={p.onVim} />
              <Toggle label="Code completion" checked={p.completionOn} onChange={p.onCompletion} />

              <div className="-mx-2 my-2 border-t border-line" />
              {isTauri() && <Toggle label="Auto-update" checked={p.autoUpdate} onChange={p.onAutoUpdate} />}
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-muted" role="status">
                  {p.updateVerdict ?? `Version ${packageJson.version}`}
                </span>
                <IconButton label="Check for updates" onClick={p.onCheckForUpdate} disabled={p.checkingForUpdate}>
                  <RefreshCw size={13} className={cn(p.checkingForUpdate && "animate-spin")} />
                </IconButton>
              </div>
              {p.updateAvailable && (
                <Button variant="outline" className="mt-2 w-full" onClick={pick(p.onShowUpdate)}>
                  View update
                </Button>
              )}
            </div>,
            "right-0 w-64"
          )}

          <IconButton label="Help and keyboard shortcuts" onClick={() => setHelpOpen(true)}>
            <CircleHelp size={15} />
          </IconButton>
        </div>
      </header>

      {helpOpen && (
        <Modal title="Quick guide" onClose={() => setHelpOpen(false)}>
          <p className="mb-4 text-xs leading-relaxed text-muted">
            Write 8086 assembly, then press Run, or Assemble to step through it from the CPU window. The Console,
            Memory and Trace windows open from there.
          </p>
          <dl className="space-y-2 border-t border-line pt-3 text-xs">
            {SHORTCUTS.map(([label, keys]) => (
              <div key={label} className="flex items-center justify-between gap-4">
                <dt className="text-muted">{label}</dt>
                <dd>
                  <Kbd>{keys}</Kbd>
                </dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  );
}
