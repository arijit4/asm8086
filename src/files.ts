/**
 * Open / Save / Save as, for both the desktop app and the browser.
 *
 * - Desktop (Tauri): native dialogs and file IO in `src-tauri/src/files.rs`.
 * - Chromium browsers: File System Access API.
 * - Other browsers: file input to open, download to save.
 *
 * The editor always works with "\n" line endings; the original ending is
 * remembered per file and restored on save. So is the encoding: files that
 * aren't UTF-8 are read as DOS code page 437.
 */
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { decodeCp437, encodeCp437 } from "./cp437";

interface Writable {
  write: (data: BufferSource | string) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<Writable>;
}

interface PickerOptions {
  suggestedName?: string;
  multiple?: boolean;
  types?: Array<{ description: string; accept: Record<string, string[]> }>;
}

interface PickerWindow extends Window {
  showOpenFilePicker?: (options?: PickerOptions) => Promise<FileHandle[]>;
  showSaveFilePicker?: (options?: PickerOptions) => Promise<FileHandle>;
}

export interface DocFile {
  name: string;
  eol: "\n" | "\r\n";
  encoding: "utf-8" | "cp437";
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

type Format = Pick<DocFile, "eol" | "encoding">;

function toDoc(file: Omit<DocFile, "eol">, raw: string): OpenedDoc {
  const text = raw.replace(/^\uFEFF/, "");
  return {
    file: { ...file, eol: text.includes("\r\n") ? "\r\n" : "\n" },
    content: text.replace(/\r\n?/g, "\n"),
  };
}

const withEol = (content: string, eol: DocFile["eol"]) => (eol === "\n" ? content : content.replace(/\n/g, eol));

async function readFile(file: File): Promise<{ text: string; encoding: DocFile["encoding"] }> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: decodeCp437(bytes), encoding: "cp437" };
  }
}

/** Keeps the file's encoding unless the text now needs UTF-8. */
function encode(text: string, encoding: DocFile["encoding"]) {
  const legacy = encoding === "cp437" ? encodeCp437(text) : null;
  return legacy
    ? { data: legacy, encoding: "cp437" as const }
    : { data: text, encoding: "utf-8" as const };
}

async function writeHandle(handle: FileHandle, data: BufferSource | string) {
  const writable = await handle.createWritable();
  await writable.write(data);
  await writable.close();
}

function pickWithInput(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = ".asm,.inc,.txt,text/plain";
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

function download(name: string, data: BlobPart) {
  const url = URL.createObjectURL(new Blob([data], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The files the user picks, any number of them; none when cancelled. */
export async function openDocuments(): Promise<OpenedDoc[]> {
  if (isTauri()) {
    const opened = await invoke<{ path: string; name: string; content: string; encoding: DocFile["encoding"] }[]>("file_open");
    return opened.map((f) => toDoc({ name: f.name, path: f.path, encoding: f.encoding }, f.content));
  }

  const picker = (window as PickerWindow).showOpenFilePicker;
  if (!picker) {
    const docs: OpenedDoc[] = [];
    for (const file of await pickWithInput()) {
      const { text, encoding } = await readFile(file);
      docs.push(toDoc({ name: file.name, encoding }, text));
    }
    return docs;
  }

  try {
    const docs: OpenedDoc[] = [];
    for (const handle of await picker({ types: TYPES, multiple: true })) {
      const file = await handle.getFile();
      const { text, encoding } = await readFile(file);
      docs.push(toDoc({ name: file.name, handle, encoding }, text));
    }
    return docs;
  } catch (error) {
    if (isAbort(error)) return [];
    throw error;
  }
}

export interface RecentFile {
  name: string;
  path: string;
}

/** Files opened or saved lately, newest first; desktop only. */
export const recentFiles = () => (isTauri() ? invoke<RecentFile[]>("recent_files") : Promise.resolve([]));

export interface TreeNode {
  name: string;
  path: string;
  /** folders only */
  children?: TreeNode[];
}

export interface FolderTree {
  name: string;
  path: string;
  tree: TreeNode[];
}

/** A folder the user picks; desktop only. `null` when cancelled. */
export const openFolder = () => invoke<FolderTree | null>("folder_open");

/** Lists an opened folder again. */
export const scanFolder = (path: string) => invoke<TreeNode[]>("folder_scan", { path });

/** Reads a file listed in an opened folder. */
export async function readDocument(path: string): Promise<OpenedDoc> {
  const f = await invoke<{ path: string; name: string; content: string; encoding: DocFile["encoding"] }>("file_read", { path });
  return toDoc({ name: f.name, path: f.path, encoding: f.encoding }, f.content);
}

const SOURCE_NAME = /\.(asm|inc|txt)$/i;

interface DroppedReply {
  id: number;
  files: { path: string; name: string; content: string; encoding: DocFile["encoding"] }[];
  skipped: string[];
}

/** WebView2's way of passing real files to the app; Windows only. */
type HostWindow = Window & {
  chrome?: { webview?: { postMessageWithAdditionalObjects?: (message: unknown, objects: File[]) => void } };
};

let drops = 0;

/** Has the app read the dropped files, which gives them their paths. */
async function readByPath(files: File[], post: (message: unknown, objects: File[]) => void) {
  const id = (drops += 1);
  let answer: (reply: DroppedReply) => void = () => {};
  let timer = 0;
  const answered = new Promise<DroppedReply>((resolve, reject) => {
    answer = resolve;
    timer = window.setTimeout(() => reject(new Error("the app didn't answer")), 5000);
  });
  const stop = await listen<DroppedReply>("files-dropped", (event) => {
    if (event.payload.id === id) answer(event.payload);
  });
  try {
    // A string: Tauri's own listener fails on anything else, and ours is then never reached.
    post(`asm8086Drop:${id}`, files);
    const reply = await answered;
    const docs = reply.files.map((f) => toDoc({ name: f.name, path: f.path, encoding: f.encoding }, f.content));
    return { docs, skipped: reply.skipped };
  } finally {
    window.clearTimeout(timer);
    stop();
  }
}

/**
 * The source files among those dropped on the window. On Windows they come with
 * their paths. Elsewhere a drop gives none, but where the browser hands out a
 * file handle, saving writes back to the file.
 * Must be called during the drop event, while `data` is still readable.
 */
export function readDropped(data: DataTransfer): Promise<{ docs: OpenedDoc[]; skipped: string[] }> {
  const host = (window as HostWindow).chrome?.webview;
  if (isTauri() && host?.postMessageWithAdditionalObjects && data.files.length) {
    return readByPath(Array.from(data.files), host.postMessageWithAdditionalObjects.bind(host));
  }

  type WithHandle = DataTransferItem & { getAsFileSystemHandle?: () => Promise<(FileHandle & { kind: string }) | null> };
  const dropped = Array.from(data.items)
    .filter((item) => item.kind === "file")
    .map((item: WithHandle) => {
      const file = item.getAsFile();
      const handle = item.getAsFileSystemHandle?.().catch(() => null) ?? Promise.resolve(null);
      return { file, handle };
    });

  return (async () => {
    const docs: OpenedDoc[] = [];
    const skipped: string[] = [];
    for (const { file, handle } of dropped) {
      if (!file) continue;
      if (!SOURCE_NAME.test(file.name)) {
        skipped.push(file.name);
        continue;
      }
      try {
        const { text, encoding } = await readFile(file);
        const found = await handle;
        docs.push(toDoc({ name: file.name, encoding, handle: found?.kind === "file" ? found : undefined }, text));
      } catch {
        skipped.push(file.name);
      }
    }
    return { docs, skipped };
  })();
}

/** Resolves to `null` when the user cancels. */
export async function saveDocumentAs(
  suggestedName: string,
  content: string,
  { eol, encoding }: Format = { eol: "\n", encoding: "utf-8" }
): Promise<DocFile | null> {
  const text = withEol(content, eol);

  if (isTauri()) {
    const saved = await invoke<{ path: string; name: string; encoding: DocFile["encoding"] } | null>("file_save_as", {
      suggestedName,
      content: text,
      encoding,
    });
    return saved && { ...saved, eol };
  }

  const output = encode(text, encoding);
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (!picker) {
    download(suggestedName, output.data);
    return { name: suggestedName, eol, encoding: output.encoding };
  }

  try {
    const handle = await picker({ suggestedName, types: TYPES });
    await writeHandle(handle, output.data);
    return { name: handle.name, handle, eol, encoding: output.encoding };
  } catch (error) {
    if (isAbort(error)) return null;
    throw error;
  }
}

/** Writes back to the file's existing location. Resolves to `null` when the user cancels. */
export async function saveDocument(file: DocFile, content: string): Promise<DocFile | null> {
  const text = withEol(content, file.eol);

  if (file.path) {
    const encoding = await invoke<DocFile["encoding"]>("file_save", {
      path: file.path,
      content: text,
      encoding: file.encoding,
    });
    return { ...file, encoding };
  }
  const output = encode(text, file.encoding);
  if (file.handle) {
    try {
      await writeHandle(file.handle, output.data);
      return { ...file, encoding: output.encoding };
    } catch (error) {
      // NotAllowedError: the user declined to let the app edit a dropped file.
      if (isAbort(error) || (error instanceof DOMException && error.name === "NotAllowedError")) return null;
      throw error;
    }
  }
  download(file.name, output.data);
  return { ...file, encoding: output.encoding };
}
