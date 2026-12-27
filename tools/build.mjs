/**
 * Builds the packages into dist/: folders ready for Foundry's Data directory, zips and manifests for a release.
 *   npm run build                      dist/ultra, dist/ultra-western, two zips
 *   npm run build -- --data <folder>   also copy both packages into a Foundry Data folder
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifests } from "./lib/manifest.mjs";
import { packSources, writePack } from "./lib/packs.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const dist = path.join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
for ( const [file, text] of manifests(root) ) writeFileSync(file, text);

const PACKAGES = [
  { id: "ultra", from: "system", manifest: "system.json", docs: true, skip: ["content", "core/packs", "core/upstream-system.json", "packs"], packs: "system" },
  { id: "ultra-western", from: "modules/ultra-western", manifest: "module.json", skip: ["content", "packs"], packs: "ultra-western" }
];
const sources = packSources(root);
for ( const pkg of PACKAGES ) {
  const from = path.join(root, pkg.from);
  const to = path.join(dist, pkg.id);
  cpSync(from, to, { recursive: true, filter: src => !pkg.skip.includes(path.relative(from, src).split(path.sep).join("/")) });
  if ( pkg.docs ) for ( const file of ["README.md", "CHANGELOG.md", "LICENSE"] ) cpSync(path.join(root, file), path.join(to, file));
  for ( const [name, documents] of Object.entries(sources[pkg.packs]) ) await writePack(documents, path.join(to, "packs", name));
  cpSync(path.join(to, pkg.manifest), path.join(dist, pkg.manifest));
  // The zip holds the files at its root, as Foundry expects
  execFileSync("zip", ["-qr", "-X", path.join(dist, `${pkg.id}.zip`), ".", "-x", "packs/*/LOCK", "packs/*/LOG*"], { cwd: to });
  console.log(`${pkg.id}.zip`, `${Math.round(statSync(path.join(dist, `${pkg.id}.zip`)).size / 1024)} KB`);
}

const at = process.argv.indexOf("--data");
if ( at > 0 ) {
  const data = path.resolve(process.argv[at + 1] ?? "");
  if ( !existsSync(path.join(data, "systems")) || !existsSync(path.join(data, "modules")) ) throw new Error(`${data} is not a Foundry Data folder`);
  for ( const [id, kind] of [["ultra", "systems"], ["ultra-western", "modules"]] ) {
    rmSync(path.join(data, kind, id), { recursive: true, force: true });
    cpSync(path.join(dist, id), path.join(data, kind, id), { recursive: true });
  }
  console.log(`copied to ${data}`);
}
