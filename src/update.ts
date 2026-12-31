import { useCallback, useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { BundleType, getBundleType } from "@tauri-apps/api/app";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import packageJson from "../package.json";

export const RELEASES_URL = "https://github.com/arijit4/asm8086/releases";
const LATEST_RELEASE_API = "https://api.github.com/repos/arijit4/asm8086/releases/latest";
const AUTO_UPDATE_KEY = "emu8086.auto-update";

export interface GitHubRelease {
  tag_name: string;
  name: string;
  html_url: string;
  assets: Array<{ name: string }>;
}

/**
 * How the newer release can be had: by hand from GitHub ("manual"), or in place,
 * waiting to be asked ("available"), then "downloading" and "ready" to install.
 */
export type UpdateStage = "manual" | "available" | "downloading" | "ready" | "installing";

interface Version {
  major: number;
  minor: number;
  patch: number;
}

function parseVersion(value: string): Version | null {
  const match = value.match(/(?:^|[^0-9])v?(\d+)\.(\d+)\.(\d+)(?:[^0-9]|$)/i);
  return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : null;
}

function releaseVersion(release: GitHubRelease): Version | null {
  return (
    parseVersion(release.tag_name) ??
    parseVersion(release.name) ??
    release.assets.map((asset) => parseVersion(asset.name)).find((version): version is Version => version !== null) ??
    null
  );
}

function isNewer(candidate: Version, current: Version): boolean {
  if (candidate.major !== current.major) return candidate.major > current.major;
  if (candidate.minor !== current.minor) return candidate.minor > current.minor;
  return candidate.patch > current.patch;
}

/** Only an installed copy can replace itself; a portable exe or the web build can't. */
async function canSelfUpdate() {
  if (!isTauri()) return false;
  const type = await getBundleType();
  return [BundleType.Nsis, BundleType.Msi, BundleType.AppImage, BundleType.App].includes(type);
}

/**
 * Asks the updater, which reads latest.json from the release downloads. Unlike
 * GitHub's API, those have no hourly limit per network. `null` means up to date.
 */
async function findWithUpdater() {
  const update = await check();
  if (!update) return null;
  const tag = `v${update.version}`;
  const release: GitHubRelease = { tag_name: tag, name: "", html_url: `${RELEASES_URL}/tag/${tag}`, assets: [] };
  return { release, update };
}

/** For the web build, and for when a release has no usable latest.json. */
async function findWithApi(current: Version) {
  const response = await fetch(LATEST_RELEASE_API, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}.`);
  const release = (await response.json()) as GitHubRelease;
  const version = releaseVersion(release);
  return version && isNewer(version, current) ? { release, update: null } : null;
}

async function findNewer(current: Version) {
  if (isTauri()) {
    try {
      return await findWithUpdater();
    } catch (error) {
      console.warn("The updater couldn't check; asking GitHub instead.", error);
    }
  }
  return findWithApi(current);
}

/** `confirmRestart` resolves to `true` once it is safe to close the app. */
export function useUpdateCheck(confirmRestart: () => Promise<boolean>) {
  const [release, setRelease] = useState<GitHubRelease | null>(null);
  const [showNotice, setShowNotice] = useState(false);
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<string | null>(null);
  const [stage, setStage] = useState<UpdateStage>("manual");
  const [progress, setProgress] = useState<number | null>(null);
  const [autoUpdate, setAutoUpdateState] = useState(() => localStorage.getItem(AUTO_UPDATE_KEY) !== "off");
  const autoRef = useRef(autoUpdate);
  const updateRef = useRef<Update | null>(null);
  const downloadedRef = useRef(false);
  const busyRef = useRef(false);
  const confirmRef = useRef(confirmRestart);
  confirmRef.current = confirmRestart;

  const download = useCallback(async (update: Update) => {
    if (downloadedRef.current) return;
    setStage("downloading");
    setProgress(null);
    let total = 0;
    let received = 0;
    await update.download((event) => {
      if (event.event === "Started") total = event.data.contentLength ?? 0;
      if (event.event === "Progress") {
        received += event.data.chunkLength;
        if (total) setProgress(Math.min(100, Math.round((received / total) * 100)));
      }
    });
    downloadedRef.current = true;
    setStage("ready");
  }, []);

  const checkForUpdate = useCallback(async (openNotice = true) => {
    const currentVersion = parseVersion(packageJson.version);
    if (!currentVersion) {
      setVerdict("Unable to determine the current version.");
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setChecking(true);
    setVerdict(null);
    try {
      // An update already in hand may be downloaded, so keep it.
      const held = updateRef.current;
      const found = await findNewer(currentVersion);
      if (!found) {
        setRelease(null);
        setShowNotice(false);
        setVerdict("You're up to date.");
        return;
      }

      setRelease(found.release);
      setVerdict(`Update available: ${found.release.tag_name || found.release.name}`);
      try {
        if (!held && found.update && (await canSelfUpdate())) updateRef.current = found.update;
        const update = updateRef.current;
        if (!update) setStage("manual");
        else if (autoRef.current) await download(update);
        else if (!downloadedRef.current) setStage("available");
      } catch (error) {
        console.warn("Unable to update in place.", error);
        updateRef.current = null;
        setStage("manual");
      }
      if (openNotice) setShowNotice(true);
    } catch (error) {
      console.warn("Unable to check for app updates.", error);
      setVerdict("Unable to check for updates.");
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }, [download]);

  useEffect(() => {
    if (autoRef.current) void checkForUpdate(true);
  }, [checkForUpdate]);

  const setAutoUpdate = useCallback((enabled: boolean) => {
    autoRef.current = enabled;
    setAutoUpdateState(enabled);
    localStorage.setItem(AUTO_UPDATE_KEY, enabled ? "on" : "off");
    if (enabled) void checkForUpdate(true);
  }, [checkForUpdate]);

  const install = useCallback(async () => {
    const update = updateRef.current;
    if (!update || busyRef.current) return;
    busyRef.current = true;
    try {
      await download(update);
      // The unsaved-changes prompt needs the screen to itself.
      setShowNotice(false);
      if (!(await confirmRef.current())) return;
      setStage("installing");
      await update.install();
      // Windows exits during install; elsewhere we restart ourselves.
      await relaunch();
    } catch (error) {
      console.error("Unable to install the update.", error);
      setStage("manual");
      setVerdict("Couldn't install the update.");
      setShowNotice(true);
    } finally {
      busyRef.current = false;
    }
  }, [download]);

  return {
    release,
    showNotice,
    checking,
    verdict,
    stage,
    progress,
    autoUpdate,
    setAutoUpdate,
    checkForUpdate,
    install,
    openNotice: useCallback(() => setShowNotice(true), []),
    dismissRelease: useCallback(() => setShowNotice(false), []),
  };
}
