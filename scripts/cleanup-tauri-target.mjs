import { rm } from "node:fs/promises";

const target = new URL("../src-tauri/target/", import.meta.url);
const paths = [
  new URL("debug/", target),
  ...["build", "deps", "incremental", ".fingerprint", "examples"].map(
    (directory) => new URL(`release/${directory}/`, target),
  ),
];

await Promise.all(paths.map((path) => rm(path, { recursive: true, force: true })));
console.log("Removed Tauri build caches; release bundles were preserved.");
