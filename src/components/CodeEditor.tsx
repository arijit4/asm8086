import { useEffect, useMemo, useRef } from "react";
import CodeMirror from "@uiw/react-codemirror";
import {
  Compartment,
  EditorSelection,
  Prec,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import { Decoration, EditorView, keymap, type DecorationSet } from "@codemirror/view";
import { acceptCompletion, autocompletion, closeCompletion, completionKeymap, type CompletionSource } from "@codemirror/autocomplete";
import { openSearchPanel, search, searchKeymap } from "@codemirror/search";
import { redo, redoDepth, toggleComment, undo, undoDepth } from "@codemirror/commands";
import { getCM, Vim, vim } from "@replit/codemirror-vim";
import { copyText, pasteItem, showContextMenu, type ContextItem } from "../contextMenu";
import { asmLanguage } from "../editor/asm8086";
import { suggest } from "../editor/completion";
import { mapColumn } from "../editor/cursor";
import { installRegexReplace } from "../editor/regexReplace";
import { isMac } from "../keys";

installRegexReplace();

/* current-executing-line decoration */
const setExecLine = StateEffect.define<number | null>();
const execMark = Decoration.line({ class: "cm-exec-line" });

const execLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    let v = value.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setExecLine)) {
        const ln = e.value;
        if (ln == null || ln < 1 || ln > tr.state.doc.lines) {
          v = Decoration.none;
        } else {
          const line = tr.state.doc.line(ln);
          v = Decoration.set([execMark.range(line.from)]);
        }
      }
    }
    return v;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function jumpToLine(view: EditorView | null, line: number) {
  if (!view || line < 1 || line > view.state.doc.lines) return;
  const pos = view.state.doc.line(line);
  view.dispatch({
    selection: { anchor: pos.from, head: pos.from },
    effects: EditorView.scrollIntoView(pos.from, { y: "center" }),
  });
  view.focus();
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  execLine: number | null;
  running: boolean;
  vimEnabled: boolean;
  completionEnabled: boolean;
  onRunShortcut: () => void;
  onStepShortcut?: () => void;
  onFormatShortcut: (source: string) => string;
  onAssemble: () => void;
  onViewReady?: (view: EditorView) => void;
  fontSize: number;
}

function formatDocument(view: EditorView, format: (source: string) => string) {
  const source = view.state.doc.toString();
  const formatted = format(source);
  if (formatted === source) return;
  const sourceDoc = view.state.doc;
  const formattedDoc = view.state.toText(formatted);
  const map = (position: number) => {
    const from = sourceDoc.lineAt(position);
    const to = formattedDoc.line(Math.min(from.number, formattedDoc.lines));
    return to.from + mapColumn(from.text, to.text, position - from.from);
  };
  view.dispatch({
    changes: { from: 0, to: sourceDoc.length, insert: formatted },
    selection: EditorSelection.create(
      view.state.selection.ranges.map((range) => EditorSelection.range(map(range.anchor), map(range.head))),
      view.state.selection.mainIndex
    ),
    scrollIntoView: true,
  });
}

interface EditorActions {
  run: () => void;
  step?: () => void;
  assemble: () => void;
  format: (source: string) => string;
}

function editorItems(view: EditorView, actions: EditorActions): ContextItem[] {
  const selected = view.state.selection.ranges
    .filter((range) => !range.empty)
    .map((range) => view.state.sliceDoc(range.from, range.to))
    .join("\n");
  /** Choosing from the menu shouldn't leave the editor without the keyboard. */
  const then = (action: () => unknown) => () => {
    view.focus();
    action();
  };
  return [
    { text: "Undo", accelerator: "CmdOrCtrl+Z", enabled: undoDepth(view.state) > 0, action: then(() => undo(view)) },
    { text: "Redo", accelerator: isMac ? "CmdOrCtrl+Shift+Z" : "CmdOrCtrl+Y", enabled: redoDepth(view.state) > 0, action: then(() => redo(view)) },
    "separator",
    {
      text: "Cut",
      accelerator: "CmdOrCtrl+X",
      enabled: !!selected,
      action: then(async () => {
        await copyText(selected);
        view.dispatch(view.state.replaceSelection(""), { userEvent: "delete.cut" });
      }),
    },
    { text: "Copy", accelerator: "CmdOrCtrl+C", enabled: !!selected, action: then(() => copyText(selected)) },
    pasteItem((text) => {
      view.focus();
      // The editor's own line endings, whatever was copied.
      view.dispatch(view.state.replaceSelection(text.replace(/\r\n?/g, "\n")), { userEvent: "input.paste", scrollIntoView: true });
    }),
    {
      text: "Select all",
      accelerator: "CmdOrCtrl+A",
      action: then(() => view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })),
    },
    "separator",
    { text: "Format document", accelerator: "CmdOrCtrl+Alt+L", action: then(() => formatDocument(view, actions.format)) },
    { text: "Toggle comment", accelerator: "CmdOrCtrl+/", action: then(() => toggleComment(view)) },
    { text: "Find", accelerator: "CmdOrCtrl+F", action: () => openSearchPanel(view) },
    "separator",
    { text: "Run", accelerator: "CmdOrCtrl+Enter", action: actions.run },
    { text: "Step", accelerator: "CmdOrCtrl+L", action: () => actions.step?.() },
    { text: "Assemble", accelerator: "CmdOrCtrl+Shift+Enter", action: actions.assemble },
  ];
}

/* Enter is always a new line: only Tab (or a click) takes a suggestion. */
const suggestionKeys = completionKeymap.map((binding) =>
  binding.key !== "Escape"
    ? binding
    : // In Vim mode one Escape both closes the list and leaves insert mode.
      { key: "Escape", run: (view: EditorView) => closeCompletion(view) && !getCM(view) }
).filter((binding) => binding.key !== "Enter");

const completions = (source: CompletionSource) => autocompletion({ override: [source], defaultKeymap: false });

/* `:w` in Vim mode saves through the app's normal save flow. */
Vim.defineEx("write", "w", () => {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: !isMac, metaKey: isMac }));
});

export default function CodeEditor({
  value,
  onChange,
  execLine,
  running,
  vimEnabled,
  completionEnabled,
  onRunShortcut,
  onStepShortcut,
  onFormatShortcut,
  onAssemble,
  onViewReady,
  fontSize,
}: Props) {
  const viewRef = useRef<EditorView | null>(null);
  const vimCompartment = useMemo(() => new Compartment(), []);
  const completionCompartment = useMemo(() => new Compartment(), []);
  const initialVim = useRef(vimEnabled);
  const initialCompletion = useRef(completionEnabled);
  const runRef = useRef(onRunShortcut);
  const stepRef = useRef(onStepShortcut);
  const formatRef = useRef(onFormatShortcut);
  runRef.current = onRunShortcut;
  stepRef.current = onStepShortcut;
  formatRef.current = onFormatShortcut;
  const assembleRef = useRef(onAssemble);
  assembleRef.current = onAssemble;

  const completionSource = useMemo<CompletionSource>(
    () => (context) => {
      const line = context.state.doc.lineAt(context.pos);
      const found = suggest({
        lines: context.state.doc.toString().split("\n"),
        line: line.number - 1,
        column: context.pos - line.from,
        explicit: context.explicit,
      });
      if (!found) return null;
      // Already filtered and ordered, so CodeMirror's fuzzy matching stays out.
      return {
        from: context.pos - found.length,
        options: found.options,
        filter: false,
        getMatch: () => [0, found.length],
      };
    },
    []
  );

  const extensions = useMemo<Extension[]>(
    () => [
      vimCompartment.of(initialVim.current ? vim({ status: true }) : []),
      completionCompartment.of(
        initialCompletion.current
          ? completions(completionSource)
          : []
      ),
      search({ top: false }),
      // Below Vim mode, which keeps Ctrl+F for paging.
      keymap.of(searchKeymap),
      asmLanguage(),
      execLineField,
      Prec.highest(
        keymap.of([
          {
            key: "Mod-Enter",
            run: () => {
              runRef.current();
              return true;
            },
          },
          {
            key: "Mod-Alt-l",
            run: (view) => {
              formatDocument(view, formatRef.current);
              return true;
            },
          },
        ])
      ),
      Prec.highest(keymap.of([...suggestionKeys, { key: "Tab", run: acceptCompletion }])),
      EditorView.lineWrapping,
      EditorView.domEventHandlers({
        contextmenu: (event, view) => {
          // The search and Vim panels hold ordinary text fields.
          if ((event.target as Element).closest("input")) return false;
          showContextMenu(
            event,
            editorItems(view, {
              run: () => runRef.current(),
              step: () => stepRef.current?.(),
              assemble: () => assembleRef.current(),
              format: (source) => formatRef.current(source),
            })
          );
          return event.defaultPrevented;
        },
      }),
    ],
    [completionCompartment, completionSource, vimCompartment]
  );

  /* hot-swap vim bindings without nuking editor state / undo history */
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({ effects: vimCompartment.reconfigure(vimEnabled ? vim({ status: true }) : []) });
  }, [vimEnabled, vimCompartment]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: completionCompartment.reconfigure(
        completionEnabled ? completions(completionSource) : []
      ),
    });
  }, [completionEnabled, completionCompartment, completionSource]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const activeLine = running || execLine !== null ? execLine : null;
    const effects: Array<StateEffect<unknown>> = [setExecLine.of(activeLine) as StateEffect<unknown>];

    if (running && activeLine !== null && activeLine >= 1 && activeLine <= view.state.doc.lines) {
      effects.push(EditorView.scrollIntoView(view.state.doc.line(activeLine).from, { y: "nearest", yMargin: 24 }));
    }

    view.dispatch({ effects });
  }, [execLine, running]);

  return (
    <CodeMirror
      value={value}
      onChange={onChange}
      onCreateEditor={(view) => {
        viewRef.current = view;
        onViewReady?.(view);
      }}
      extensions={extensions}
      height="100%"
      className="h-full"
      style={{ "--editor-font-size": `${fontSize}px` } as React.CSSProperties}
      theme="none"
      basicSetup={{
        lineNumbers: true,
        highlightActiveLine: true,
        highlightActiveLineGutter: true,
        foldGutter: false,
        autocompletion: false,
        bracketMatching: false,
        closeBrackets: false,
        searchKeymap: false,
        lintKeymap: false,
        history: true,
        drawSelection: true,
        dropCursor: true,
        indentOnInput: false,
        rectangularSelection: false,
        crosshairCursor: false,
        highlightSelectionMatches: true,
        closeBracketsKeymap: false,
        completionKeymap: false,
        foldKeymap: false,
      }}
    />
  );
}
