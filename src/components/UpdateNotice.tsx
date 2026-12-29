import { isTauri } from "@tauri-apps/api/core";
import { ExternalLink } from "lucide-react";
import { RELEASES_URL, type GitHubRelease, type UpdateStage } from "../update";
import { Button, Modal } from "./ui";

interface Props {
  release: GitHubRelease | null;
  stage: UpdateStage;
  progress: number | null;
  onInstall: () => void;
  onDismiss: () => void;
}

export default function UpdateNotice({ release, stage, progress, onInstall, onDismiss }: Props) {
  if (!release) return null;

  const version = release.name || release.tag_name;
  const releaseUrl = release.html_url || RELEASES_URL;
  const openRelease = async () => {
    if (isTauri()) {
      const { open } = await import("@tauri-apps/plugin-shell");
      await open(releaseUrl);
    } else {
      window.open(releaseUrl, "_blank", "noopener,noreferrer");
    }
    onDismiss();
  };

  const message = {
    manual: `${version} is available on GitHub Releases.`,
    available: `${version} is available. Installing it restarts the app.`,
    downloading: `Downloading ${version}…${progress === null ? "" : ` ${progress}%`}`,
    ready: `${version} is downloaded. Restart to finish updating.`,
    installing: `Installing ${version}…`,
  }[stage];

  return (
    <Modal title="Update available" onClose={onDismiss}>
      <p role="status" className="mb-5 text-xs leading-relaxed text-muted">
        {message}
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={onDismiss}>Later</Button>
        {stage === "manual" ? (
          <Button variant="primary" data-autofocus onClick={() => void openRelease()}>
            View release <ExternalLink size={12} />
          </Button>
        ) : (
          <Button variant="primary" data-autofocus disabled={stage === "downloading" || stage === "installing"} onClick={onInstall}>
            {stage === "available" ? "Update and restart" : "Restart now"}
          </Button>
        )}
      </div>
    </Modal>
  );
}
