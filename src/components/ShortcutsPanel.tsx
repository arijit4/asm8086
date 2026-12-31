/** Every keyboard shortcut, in a window that can stay open beside the editor. */
import { Kbd } from "./ui";

interface Group {
  title: string;
  shortcuts: Array<[action: string, keys: string]>;
}

const GROUPS: Group[] = [
  {
    title: "Run and debug",
    shortcuts: [
      ["Run", "Ctrl+Enter"],
      ["Assemble without running", "Ctrl+Shift+Enter"],
      ["Step one instruction", "Ctrl+L"],
      ["Step back", "Ctrl+H"],
      ["Reset and run", "Ctrl+0"],
      ["Pause or resume", "Ctrl+Space"],
      ["Faster", "Ctrl+Plus"],
      ["Slower", "Ctrl+Minus"],
      ["End session", "Shift+F5"],
    ],
  },
  {
    title: "Editor",
    shortcuts: [
      ["Find and replace", "Ctrl+F"],
      ["Format source", "Ctrl+Alt+L"],
      ["Show suggestions", "Ctrl+Space"],
      ["Accept suggestion", "Tab"],
      ["Vim mode", "Ctrl+Alt+V"],
    ],
  },
  {
    title: "Files",
    shortcuts: [
      ["New file", "Ctrl+N"],
      ["Open files", "Ctrl+O"],
      ["Go to file", "Ctrl+P"],
      ["Reopen closed file", "Ctrl+Shift+T"],
      ["Open folder", "Ctrl+Shift+O"],
      ["Save", "Ctrl+S"],
      ["Save as", "Ctrl+Shift+S"],
    ],
  },
  {
    title: "Tabs and layout",
    shortcuts: [
      ["Next tab", "Ctrl+Tab"],
      ["Close tab", "Ctrl+W"],
      ["Split right", "Ctrl+\\"],
      ["File tree", "Ctrl+B"],
    ],
  },
];

/** One key cap per key. */
const Keys = ({ combo }: { combo: string }) => (
  <dd className="flex shrink-0 gap-1">
    {combo.split("+").map((key) => (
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
