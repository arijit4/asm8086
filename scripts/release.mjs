// `check` fails early if a release could not be signed; `manifest` writes the
// latest.json that installed copies read to find the newest version.
import { readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const { version } = await readJson("package.json");
const { plugins } = await readJson("src-tauri/tauri.conf.json");

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.argv[2] === "check") {
  if (!plugins.updater.pubkey) fail("Add your public key to plugins.updater.pubkey in src-tauri/tauri.conf.json (see README).");
  if (!process.env.TAURI_SIGNING_PRIVATE_KEY) fail("Set TAURI_SIGNING_PRIVATE_KEY to your private key file (see README).");
} else {
  const bundle = new URL("src-tauri/target/release/bundle/", root);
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
  console.log(`Wrote src-tauri/target/release/bundle/latest.json. Upload it, the setup exe and the msi to release v${version}.`);
}
