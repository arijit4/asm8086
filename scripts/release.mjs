// Builds signed installers, the portable exe and the latest.json that installed
// copies read to find the newest version. Run it with `npm run tauri:build`.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const run = (command, env = process.env) => {
  const { status } = spawnSync(command, { cwd: fileURLToPath(root), env, shell: true, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

/** Reads a line without showing it. */
function askPassword() {
  if (!process.stdin.isTTY) fail("Set TAURI_SIGNING_PRIVATE_KEY_PASSWORD, or build from a terminal.");
  return new Promise((resolve) => {
    const prompt = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    prompt.on("SIGINT", () => process.exit(130));
    prompt.question("Signing key password: ", (answer) => {
      prompt.close();
      process.stdout.write("\n");
      resolve(answer);
    });
    prompt._writeToOutput = () => {};
  });
}

run("node scripts/sync-version.mjs");
const { version } = await readJson("package.json");
const { plugins } = await readJson("src-tauri/tauri.conf.json");
if (!plugins.updater.pubkey) fail("Add your public key to plugins.updater.pubkey in src-tauri/tauri.conf.json (see README).");

const env = { ...process.env };
if (!env.TAURI_SIGNING_PRIVATE_KEY) {
  const key = join(homedir(), ".tauri", "asm8086.key");
  if (!existsSync(key)) fail(`No signing key at ${key} (see README).`);
  env.TAURI_SIGNING_PRIVATE_KEY = key;
}
env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= await askPassword();

run("npx tauri build --config src-tauri/tauri.release.conf.json", env);

// Releases are published for Windows only.
if (process.platform === "win32") {
  const release = new URL("src-tauri/target/release/", root);
  const bundle = new URL("bundle/", release);

  const portable = `portable/asm8086_${version}_x64-portable.exe`;
  await mkdir(new URL("portable/", bundle), { recursive: true });
  await copyFile(new URL("app.exe", release), new URL(portable, bundle));

  const download = `https://github.com/arijit4/asm8086/releases/download/v${version}`;
  const entry = async (folder, file) => ({
    url: `${download}/${file}`,
    signature: (await readFile(new URL(`${folder}/${file}.sig`, bundle), "utf8")).trim(),
  });
  const nsis = await entry("nsis", `asm8086_${version}_x64-setup.exe`);
  const msi = await entry("msi", `asm8086_${version}_x64_en-US.msi`);
  const manifest = {
    version,
    pub_date: new Date().toISOString(),
    platforms: { "windows-x86_64": nsis, "windows-x86_64-nsis": nsis, "windows-x86_64-msi": msi },
  };
  await writeFile(new URL("latest.json", bundle), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log(`
To release v${version}, attach these from src-tauri/target/release/bundle/:
  nsis/asm8086_${version}_x64-setup.exe
  msi/asm8086_${version}_x64_en-US.msi
  ${portable}
  latest.json`);
}
