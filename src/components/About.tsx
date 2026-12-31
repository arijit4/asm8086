import { Bug, Compass, Star } from "lucide-react";
import packageJson from "../../package.json";
import { openExternal } from "../openExternal";
import { Button, Logo, Modal } from "./ui";

const REPO_URL = "https://github.com/arijit4/asm8086";
const ISSUE_URL = `${REPO_URL}/issues/new`;

const open = (url: string) => void openExternal(url).catch((error: unknown) => console.error(`Unable to open ${url}`, error));

export default function About({ onClose, onTour }: { onClose: () => void; onTour: () => void }) {
  return (
    <Modal title="About" hideTitle onClose={onClose} className="max-w-md">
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
          <Button variant="outline" onClick={onTour}>
            <Compass size={13} /> Take the tour
          </Button>
        </div>
      </div>

    </Modal>
  );
}
