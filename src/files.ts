/**
 * Open / Save / Save as, for both the desktop app and the browser.
 *
 * - Desktop (Tauri): native dialogs and file IO in `src-tauri/src/files.rs`.
 * - Chromium browsers: File System Access API.
 * - Other browsers: file input to open, download to save.
 *
 * The editor always works with "\n" line endings; the original ending is
 * remembered per file and restored on save.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";

interface Writable {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<Writable>;
}

interface PickerOptions {
  suggestedName?: string;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: PickerOptions) => Promise<FileHandle[]>;
  showSaveFilePicker?: (options?: PickerOptions) => Promise<FileHandle>;
}

export interface DocFile {
  name: string;
  eol: "\n" | "\r\n";
  /** desktop only */
  path?: string;
  /** File System Access API only */
  handle?: FileHandle;
}

export interface OpenedDoc {
  file: DocFile;
  content: string;
}

const TYPES = [{ description: "Assembly source", accept: { "text/plain": [".asm", ".inc", ".txt"] } }];

const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

function toDoc(file: Omit<DocFile, "eol">, raw: string): OpenedDoc {
  const text = raw.replace(/^\uFEFF/, "");
  return {
    file: { ...file, eol: text.includes("\r\n") ? "\r\n" : "\n" },
    content: text.replace(/\r\n?/g, "\n"),
  };
}

const withEol = (content: string, eol: DocFile["eol"]) => (eol === "\n" ? content : content.replace(/\n/g, eol));

async function writeHandle(handle: FileHandle, data: string) {
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".asm,.inc,.txt,text/plain";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function download(name: string, data: string) {
  const url = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Resolves to `null` when the user cancels. */
export async function openDocument(): Promise<OpenedDoc | null> {
  if (isTauri()) {
    const opened = await invoke<{ path: string; name: string; content: string } | null>("file_open");
    return opened && toDoc({ name: opened.name, path: opened.path }, opened.content);
  }

  const picker = (window as PickerWindow).showOpenFilePicker;
  if (!picker) {
    const file = await pickWithInput();
    return file && toDoc({ name: file.name }, await file.text());
  }

  try {
    const [handle] = await picker({ types: TYPES });
    const file = await handle.getFile();
    return toDoc({ name: file.name, handle }, await file.text());
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/** Resolves to `null` when the user cancels. */
export async function saveDocumentAs(
  suggestedName: string,
  content: string,
  eol: DocFile["eol"] = "\n"
): Promise<DocFile | null> {
  const data = withEol(content, eol);

  if (isTauri()) {
    const saved = await invoke<{ path: string; name: string } | null>("file_save_as", { suggestedName, content: data });
    return saved && { ...saved, eol };
  }

  const picker = (window as PickerWindow).showSaveFilePicker;
  if (!picker) {
    download(suggestedName, data);
    return { name: suggestedName, eol };
  }

  try {
    const handle = await picker({ suggestedName, types: TYPES });
    await writeHandle(handle, data);
    return { name: handle.name, handle, eol };
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/** Writes back to the file's existing location. Resolves to `null` when the user cancels. */
export async function saveDocument(file: DocFile, content: string): Promise<DocFile | null> {
  const data = withEol(content, file.eol);

  if (file.path) {
    await invoke("file_save", { path: file.path, content: data });
    return file;
  }
  if (file.handle) {
    try {
      await writeHandle(file.handle, data);
      return file;
    } catch (error) {
      if (isAbort(error)) return null;
      throw error;
    }
  }
  download(file.name, data);
  return file;
}
