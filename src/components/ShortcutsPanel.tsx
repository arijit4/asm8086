/** Every keyboard shortcut, in a window that can stay open beside the editor. */
import { keyParts, PAUSE_KEYS } from "../keys";
import { Kbd } from "./ui";

interface Group {
  title: string;
  shortcuts: Array<[action: string, keys: string]>;
}

const GROUPS: Group[] = [
  {
    title: "Run and debug",
    shortcuts: [
      ["Run", "Mod+Enter"],
      ["Assemble without running", "Mod+Shift+Enter"],
      ["Step one instruction", "Mod+L"],
      ["Step back", "Ctrl+H"],
      ["Reset and run", "Mod+0"],
      ["Pause or resume", PAUSE_KEYS],
      ["Faster", "Mod+Plus"],
      ["Slower", "Mod+Minus"],
      ["End session", "Shift+F5"],
    ],
  },
  {
    title: "Editor",
    shortcuts: [
      ["Find and replace", "Mod+F"],
      ["Format source", "Mod+Alt+L"],
      ["Show suggestions", "Ctrl+Space"],
      ["Accept suggestion", "Tab"],
      ["Vim mode", "Mod+Alt+V"],
    ],
  },
  {
    title: "Files",
    shortcuts: [
      ["New file", "Mod+N"],
      ["Open files", "Mod+O"],
      ["Go to file", "Mod+P"],
      ["Reopen closed file", "Mod+Shift+T"],
      ["Open folder", "Mod+Shift+O"],
      ["Save", "Mod+S"],
      ["Save as", "Mod+Shift+S"],
    ],
  },
  {
    title: "Tabs and layout",
    shortcuts: [
      ["Next tab", "Ctrl+Tab"],
      ["Close tab", "Mod+W"],
      ["Split right", "Mod+\\"],
      ["File tree", "Mod+B"],
    ],
  },
];

/** One key cap per key. */
const Keys = ({ combo }: { combo: string }) => (
  <dd className="flex shrink-0 gap-1">
    {keyParts(combo).map((key) => (
      <Kbd key={key}>{key}</Kbd>
    ))}
  </dd>
);

export default function ShortcutsPanel() {
  return (
    <div className="h-full overflow-auto p-4 text-xs">
      {/* As many columns as fit; a group is never split between two. */}
      <div className="columns-[17rem] gap-8">
        {GROUPS.map((group) => (
          <section key={group.title} className="mb-4 break-inside-avoid">
            <h2 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-accent">{group.title}</h2>
            <dl>
              {group.shortcuts.map(([action, keys]) => (
                <div key={action} className="flex min-h-7 items-center justify-between gap-3 border-b border-line">
                  <dt className="truncate text-muted">{action}</dt>
                  <Keys combo={keys} />
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
