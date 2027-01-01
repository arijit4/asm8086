/** What the program prints, and where it is typed at when it asks for input. */
import { useEffect, useRef, useState } from "react";
import { Copy, Eraser, Info, Keyboard } from "lucide-react";
import { copyText, showContextMenu } from "../contextMenu";
import { cp437Byte } from "../cp437";
import type { Machine, Snapshot } from "../emulator/machine";
import { cn } from "../utils";

/** Whether the emulator's own notes are shown among the program's output. */
const MESSAGES_KEY = "asm8086.console-messages";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Only what the program printed, without the emulator's notes. */
function programOutput(screen: Machine["screen"]) {
  return screen.rows.filter((_, i) => !screen.sys[i]).join("\n").replace(/\s+$/, "");
}

const STATUS: Record<Snapshot["status"], [label: string, dot: string]> = {
  idle: ["Ready", "bg-faint"],
  running: ["Running", "bg-accent animate-pulse"],
  paused: ["Paused", "bg-warn"],
  waiting: ["Waiting for input", "bg-info animate-pulse"],
  halted: ["Finished", "bg-muted"],
  error: ["Stopped by an error", "bg-danger"],
};

export default function ConsolePanel({ machine, snap }: { machine: Machine; snap: Snapshot }) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const preRef = useRef<HTMLDivElement | null>(null);
  const lastPaint = useRef("");
  const [messages, setMessages] = useState(() => localStorage.getItem(MESSAGES_KEY) !== "false");
  const [selected, setSelected] = useState(false);
  const [windowActive, setWindowActive] = useState(() => document.hasFocus());
  /** Whether a key pressed now would reach the program's screen. */
  const focused = selected && windowActive;

  useEffect(() => {
    const update = () => {
      setWindowActive(document.hasFocus());
      // Coming back to a waiting program, typing should reach it without a click.
      if (machine.status === "waiting" && document.activeElement === document.body) wrapRef.current?.focus();
    };
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    update();
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, [machine]);

  /* imperative screen painter — survives fast output bursts */
  useEffect(() => {
    lastPaint.current = "";
    const paint = () => {
      const pre = preRef.current;
      const wrap = wrapRef.current;
      if (!pre || !wrap) return;
      const s = machine.screen;
      const key = `${s.rev}:${machine.status}`;
      if (key === lastPaint.current) return;
      lastPaint.current = key;
      const showCursor = machine.status === "waiting";
      // The row the next character would go on is empty until something is printed.
      let last = s.rows.length - 1;
      while (last >= 0 && !s.rows[last] && !(showCursor && last === s.row)) last--;
      let html = "";
      for (let i = 0; i <= last; i++) {
        const line = s.rows[i];
        if (s.sys[i]) {
          if (messages) html += `<div class="crt-line sys">${esc(line)}</div>`;
        } else if (showCursor && i === s.row) {
          const before = esc(line.slice(0, s.col).padEnd(s.col));
          const cur = line[s.col] ? esc(line[s.col]) : "&nbsp;";
          const after = esc(line.slice(s.col + 1));
          html += `<div class="crt-line">${before}<span class="crt-cursor">${cur}</span>${after}</div>`;
        } else {
          html += `<div class="crt-line">${line ? esc(line) : "&nbsp;"}</div>`;
        }
      }
      pre.innerHTML = html;
      wrap.scrollTop = wrap.scrollHeight;
    };
    paint();
    const unsub = machine.subscribe(paint);
    const id = setInterval(paint, 250); // periodic safety refresh (cursor/status)
    return () => {
      unsub();
      clearInterval(id);
    };
  }, [machine, messages]);

  /* focus capture when program asks for input */
  useEffect(() => {
    if (snap.status === "waiting") {
      const t = setTimeout(() => wrapRef.current?.focus(), 30);
      return () => clearTimeout(t);
    }
  }, [snap.status, snap.waiting, snap.screenRev]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    // A running program keeps what is typed ahead of its next read.
    if (machine.status !== "waiting" && machine.status !== "running") return;
    const code = e.key === "Enter" ? 13 : e.key === "Backspace" ? 8 : null;
    if (code !== null) {
      e.preventDefault();
      machine.key(code);
    }
  };

  // Printable characters come from `keypress`, which also delivers AltGr and Alt+numpad input.
  const onKeyPress = (e: React.KeyboardEvent) => {
    if ((machine.status !== "waiting" && machine.status !== "running") || e.charCode < 32) return;
    const code = cp437Byte(String.fromCharCode(e.charCode));
    if (code !== null) {
      e.preventDefault();
      machine.key(code);
    }
  };

  const toggleMessages = () => {
    localStorage.setItem(MESSAGES_KEY, String(!messages));
    setMessages(!messages);
  };

  const [status, dot] = STATUS[snap.status];
  const waiting = snap.status === "waiting";
  const printed = !!programOutput(snap.screen);
  const empty = !printed && !waiting && !(messages && snap.screen.sys.some(Boolean));
  const tool = "flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] disabled:opacity-40";

  return (
    <section
      onContextMenu={(event) => {
        const selection = window.getSelection()?.toString() ?? "";
        showContextMenu(event, [
          { text: "Copy", enabled: !!selection, action: () => copyText(selection) },
          { text: "Copy all output", enabled: printed, action: () => copyText(programOutput(machine.screen)) },
          "separator",
          { text: "Clear screen", action: () => machine.clearScreen() },
        ]);
      }}
      className="flex h-full w-full min-h-0 flex-col overflow-hidden"
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dot)} />
        <span className="mr-auto truncate text-xs font-medium text-fg">{status}</span>
        <button type="button" onClick={toggleMessages} aria-pressed={messages} title="Show the emulator's own notes among the output" className={cn(tool, messages ? "border-accent/40 bg-accent/10 text-accent" : "border-line text-muted hover:text-fg")}>
          <Info size={12} /> Messages
        </button>
        <button type="button" onClick={() => void copyText(programOutput(machine.screen))} disabled={!printed} title="Copy the program's output" className={cn(tool, "border-line text-muted enabled:hover:text-fg")}>
          <Copy size={12} /> Copy
        </button>
        <button type="button" onClick={() => void machine.clearScreen()} aria-label="Clear screen" title="Clear screen" className={cn(tool, "border-line text-muted hover:text-fg")}>
          <Eraser size={12} /> Clear
        </button>
      </header>

      <div
        ref={wrapRef}
        tabIndex={0}
        aria-label="Program screen"
        data-tour="console"
        onKeyDown={onKeyDown}
        onKeyPress={onKeyPress}
        onFocus={() => setSelected(true)}
        onBlur={() => setSelected(false)}
        className={cn("crt relative min-h-0 flex-1 cursor-text overflow-auto px-3 py-2", focused && "crt-focused")}
      >
        <div ref={preRef} className="font-mono text-sm text-fg" />
        {empty && (
          <div className="pointer-events-none absolute inset-0 grid place-content-center px-6 text-center">
            <p className="text-xs text-muted">Nothing printed yet</p>
            <p className="mt-1 text-[11px] leading-relaxed text-faint">
              Output appears here. To print a message, load its address into DX,
              <br />
              set AH to 9 and call INT 21h.
            </p>
          </div>
        )}
      </div>

      {waiting && (
        <button
          type="button"
          onClick={() => wrapRef.current?.focus()}
          className="flex shrink-0 items-center gap-2 border-t border-info/40 bg-info/15 px-3 py-2 text-left text-xs text-info"
        >
          <Keyboard size={14} className="shrink-0" />
          <b>{snap.waiting === "line" ? "Type a line, then press Enter" : "Press any key"}</b>
          <span className="ml-auto text-[11px] opacity-80">{focused ? "typing goes to your program" : "click here first"}</span>
        </button>
      )}
    </section>
  );
}
