import { Bug, Star } from "lucide-react";
import packageJson from "../../package.json";
import { openExternal } from "../openExternal";
import { Button, Kbd, Logo, Modal } from "./ui";

const REPO_URL = "https://github.com/arijit4/asm8086";
const ISSUE_URL = `${REPO_URL}/issues/new`;

interface Group {
  title: string;
  shortcuts: Array<[action: string, keys: string]>;
}

/** Two columns of groups, kept about the same height. */
const COLUMNS: Group[][] = [
  [
    {
      title: "Files",
      shortcuts: [
        ["New file", "Ctrl+N"],
        ["Open file", "Ctrl+O"],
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
  ],
  [
    {
      title: "Run and debug",
      shortcuts: [
        ["Run", "Ctrl+Enter"],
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
  ],
];

/** One key cap per key. */
const Keys = ({ combo }: { combo: string }) => (
  <dd className="flex shrink-0 gap-1">
    {combo.split("+").map((key) => (
      <Kbd key={key}>{key}</Kbd>
    ))}
  </dd>
);

const open = (url: string) => void openExternal(url).catch((error: unknown) => console.error(`Unable to open ${url}`, error));

export default function About({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="About" hideTitle onClose={onClose} className="max-w-xl">
      <div className="flex flex-col items-center text-center">
        <Logo size={56} />
        <h3 className="mt-3 text-xl font-semibold tracking-tight">asm8086</h3>
        <span className="mt-1.5 rounded-full border border-line px-2.5 py-0.5 font-mono text-[11px] text-muted">
          Version {packageJson.version}
        </span>
        <p className="mt-3 max-w-sm text-xs leading-relaxed text-muted">
          Write, run and debug Intel 8086 assembly. Free and open source.
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button variant="primary" data-autofocus title={REPO_URL} onClick={() => open(REPO_URL)}>
            <Star size={13} /> Star on GitHub
          </Button>
          <Button variant="outline" title={ISSUE_URL} onClick={() => open(ISSUE_URL)}>
            <Bug size={13} /> Report an issue
          </Button>
        </div>
      </div>

      <div aria-label="Keyboard shortcuts" role="group" className="mt-4 grid gap-x-8 border-t border-line pt-3 text-xs sm:grid-cols-2">
        {COLUMNS.map((groups) => (
          <div key={groups[0].title} className="space-y-3">
            {groups.map((group) => (
              <section key={group.title}>
                <h4 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-accent">{group.title}</h4>
                <dl>
                  {group.shortcuts.map(([action, keys]) => (
                    <div key={action} className="flex h-6 items-center justify-between gap-3">
                      <dt className="truncate text-muted">{action}</dt>
                      <Keys combo={keys} />
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        ))}
      </div>
    </Modal>
  );
}
