import { isTauri } from "@tauri-apps/api/core";
import { ExternalLink } from "lucide-react";
import { RELEASES_URL, type GitHubRelease } from "../update";
import { Button, Modal } from "./ui";

interface Props {
  release: GitHubRelease | null;
  onDismiss: () => void;
}

export default function UpdateNotice({ release, onDismiss }: Props) {
  if (!release) return null;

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

  return (
    <Modal title="Update available" onClose={onDismiss}>
      <p className="mb-5 text-xs leading-relaxed text-muted">
        {release.name || release.tag_name} is available on GitHub Releases.
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={onDismiss}>Later</Button>
        <Button variant="primary" data-autofocus onClick={() => void openRelease()}>
          View release <ExternalLink size={12} />
        </Button>
      </div>
    </Modal>
  );
}
