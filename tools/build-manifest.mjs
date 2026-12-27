// Writes system/system.json and modules/ultra-western/module.json. See tools/lib/manifest.mjs.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { manifests } from "./lib/manifest.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
for ( const [file, text] of manifests(root) ) {
  writeFileSync(file, text);
  console.log(path.relative(root, file));
}
