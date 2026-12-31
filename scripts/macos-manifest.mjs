// Adds the macOS update to a release's latest.json, leaving the other platforms
// alone. Used by .github/workflows/macos.yml.
//   node scripts/macos-manifest.mjs <latest.json> <download url of the .app.tar.gz> <its .sig file>
import { readFile, writeFile } from "node:fs/promises";

const [manifestPath, url, signaturePath] = process.argv.slice(2);
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const entry = { url, signature: (await readFile(signaturePath, "utf8")).trim() };

// The build is universal, so both kinds of Mac download the same file.
for (const platform of ["darwin-aarch64", "darwin-x86_64"]) {
  manifest.platforms[platform] = entry;
  manifest.platforms[`${platform}-app`] = entry;
}

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
