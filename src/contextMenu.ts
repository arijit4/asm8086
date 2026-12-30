/**
 * Right-click menus, drawn by the operating system in the desktop app. The
 * browser build keeps the browser's own menu.
 */
import { isTauri } from "@tauri-apps/api/core";
import { Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";

export type ContextItem =
  | { text: string; action: () => unknown; enabled?: boolean; accelerator?: string }
  | "separator";

let open: Menu | null = null;

async function popup(items: ContextItem[]) {
  const built = await Promise.all(
    items.map((item) => {
      if (item === "separator") return PredefinedMenuItem.new({ item: "Separator" });
      const { action, ...options } = item;
      return MenuItem.new({ ...options, action: () => void action() });
    })
  );
  // The last menu is kept until now so that its click could still arrive.
  await open?.close();
  open = await Menu.new({ items: built });
  await open.popup();
}

/** Shows `items` for a `contextmenu` event, in place of the web view's menu. */
export function showContextMenu(event: { preventDefault: () => void }, items: ContextItem[]) {
  if (!isTauri()) return;
  event.preventDefault();
  if (items.length) void popup(items).catch((error: unknown) => console.error("Unable to show the menu.", error));
}

export const copyText = (text: string) =>
  navigator.clipboard.writeText(text).catch((error: unknown) => console.error("Unable to copy.", error));

/** A Paste entry that hands the clipboard's text to `insert`. */
export const pasteItem = (insert: (text: string) => void, enabled = true): ContextItem => ({
  text: "Paste",
  accelerator: "CmdOrCtrl+V",
  enabled,
  action: async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) insert(text);
    } catch (error) {
      // Also how an empty or non-text clipboard is reported.
      console.warn("Unable to paste.", error);
    }
  },
});

const selectedText = () => window.getSelection()?.toString() ?? "";

function fieldItems(field: HTMLInputElement | HTMLTextAreaElement): ContextItem[] {
  const { selectionStart, selectionEnd } = field;
  const selection = field.value.slice(selectionStart ?? 0, selectionEnd ?? 0);
  const locked = field.readOnly || field.disabled;
  return [
    {
      text: "Cut",
      enabled: !!selection && !locked,
      action: async () => {
        await copyText(selection);
        field.focus();
        // Goes through the input event, so React sees the change.
        document.execCommand("delete");
      },
    },
    { text: "Copy", enabled: !!selection, action: () => copyText(selection) },
    pasteItem((text) => {
      field.focus();
      document.execCommand("insertText", false, text);
    }, !locked),
    "separator",
    { text: "Select all", action: () => (field.focus(), field.select()) },
  ];
}

/** The menu for everything that doesn't bring its own. Call once per window. */
export function installContextMenu() {
  if (!isTauri()) return;
  window.addEventListener("contextmenu", (event) => {
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    const field = target.closest("input:not([type=checkbox]):not([type=range]), textarea");
    if (field) return showContextMenu(event, fieldItems(field as HTMLInputElement));
    const text = selectedText();
    showContextMenu(event, text ? [{ text: "Copy", accelerator: "CmdOrCtrl+C", action: () => copyText(text) }] : []);
  });
}
