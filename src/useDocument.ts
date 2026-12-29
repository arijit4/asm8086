import { useRef, useState } from "react";
import { openDocument, saveDocument, saveDocumentAs, type DocFile } from "./files";

export type Choice = "save" | "discard" | "cancel";

const draftName = (title: string) =>
  `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "untitled"}.asm`;

/**
 * Tracks which file the editor holds and whether it has unsaved changes.
 * `load` replaces the editor contents.
 */
export function useDocument({
  code,
  initialTitle,
  load,
  notify,
}: {
  code: string;
  initialTitle: string;
  load: (code: string) => void;
  notify: (message: string, isError?: boolean) => void;
}) {
  const [file, setFile] = useState<DocFile | null>(null);
  const [draft, setDraft] = useState(() => draftName(initialTitle));
  const [saved, setSaved] = useState(code);
  const [asking, setAsking] = useState(false);
  const answerRef = useRef<((choice: Choice) => void) | null>(null);
  const busyRef = useRef(false);

  // Shortcuts and window events read these after their closures were created.
  const latest = useRef({ code, file, draft, saved });
  latest.current = { code, file, draft, saved };

  const name = file?.name ?? draft;
  const dirty = code !== saved;

  const replace = (content: string, nextFile: DocFile | null, title = "untitled") => {
    latest.current = { code: content, file: nextFile, draft: draftName(title), saved: content };
    setFile(nextFile);
    setDraft(draftName(title));
    setSaved(content);
    load(content);
  };

  const write = async (asNew: boolean): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    const { code: content, file: current, draft: fallback } = latest.current;
    try {
      const result =
        current && !asNew
          ? await saveDocument(current, content)
          : await saveDocumentAs(current?.name ?? fallback, content, current?.eol);
      if (!result) return false;
      latest.current = { ...latest.current, file: result, saved: content };
      setFile(result);
      setSaved(content);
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

  /** Resolves to `true` when it is safe to throw away the editor contents. */
  const confirmDiscard = async (): Promise<boolean> => {
    if (latest.current.code === latest.current.saved) return true;
    answerRef.current?.("cancel");
    setAsking(true);
    const choice = await new Promise<Choice>((resolve) => {
      answerRef.current = resolve;
    });
    answerRef.current = null;
    setAsking(false);
    if (choice === "save") return write(false);
    return choice === "discard";
  };

  const newFile = async () => {
    if (await confirmDiscard()) replace("", null);
  };

  const openFile = async () => {
    if (busyRef.current || !(await confirmDiscard())) return;
    busyRef.current = true;
    try {
      const opened = await openDocument();
      if (opened) replace(opened.content, opened.file);
    } catch (error) {
      console.error("Unable to open the file.", error);
      notify(`Couldn't open the file. ${String(error)}`, true);
    } finally {
      busyRef.current = false;
    }
  };

  const openExample = async (title: string, content: string) => {
    if (await confirmDiscard()) replace(content, null, title);
  };

  return {
    name,
    dirty,
    asking,
    answer: (choice: Choice) => answerRef.current?.(choice),
    confirmDiscard,
    newFile,
    openFile,
    openExample,
    save: () => write(false),
    saveAs: () => write(true),
  };
}
