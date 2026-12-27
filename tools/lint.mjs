/** Checks that need no Foundry: syntax, JSON, templates, texts, file references, generated manifests. */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Handlebars from "handlebars";
import { findLeftovers, isText } from "./lib/rewrite.mjs";
import { manifests } from "./lib/manifest.mjs";
import { packSources } from "./lib/packs.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const walk = dir => readdirSync(dir).flatMap(n => {
  const p = path.join(dir, n);
  if ( ["node_modules", ".git", "dist"].includes(n) ) return [];
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const short = file => path.relative(root, file).split(path.sep).join("/");
const problems = [];
const files = walk(root);
const text = new Map(files.filter(f => /\.(mjs|js|json|hbs|css|md|html)$/.test(f)).map(f => [f, readFileSync(f, "utf8")]));

/* Syntax */
for ( const [file, source] of text ) {
  try {
    if ( /\.m?js$/.test(file) ) execFileSync(process.execPath, ["--check", file], { stdio: "pipe" });
    else if ( file.endsWith(".json") ) JSON.parse(source);
    else if ( file.endsWith(".hbs") ) Handlebars.precompile(source);
  } catch(err) {
    problems.push(`${short(file)}: ${String(err.stderr ?? err.message).slice(0, 300)}`);
  }
}

/* The core must not point back to the vitruvium package */
for ( const [file, source] of text ) if ( short(file).startsWith("system/core/") && isText(file) && !file.endsWith("upstream-system.json") ) problems.push(...findLeftovers(short(file), source));

/* Texts: both languages have the same keys and placeholders, every key used in the code exists */
const flat = (o, prefix = "") => Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? flat(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
const load = (dir, lang) => new Map(flat(JSON.parse(text.get(path.join(root, dir, `lang/${lang}.json`)))));
const known = new Set([...load("system/core", "ru").keys()]);
for ( const dir of ["system", "modules/ultra-western"] ) {
  const [ru, en] = [load(dir, "ru"), load(dir, "en")];
  const holes = s => (s.match(/\{\w+\}/g) ?? []).sort().join();
  for ( const key of new Set([...ru.keys(), ...en.keys()]) ) {
    known.add(key);
    if ( !ru.has(key) || !en.has(key) ) problems.push(`${dir}: ${key} is missing in ${ru.has(key) ? "en" : "ru"}.json`);
    else if ( holes(ru.get(key)) !== holes(en.get(key)) ) problems.push(`${dir}: ${key} has different placeholders`);
  }
}
const branches = new Set([...known].flatMap(k => k.split(".").map((_, i, a) => a.slice(0, i + 1).join("."))));
for ( const [file, source] of text ) {
  const name = short(file);
  if ( !/^(system\/(module|templates)|modules\/)/.test(name) || !/\.(mjs|hbs)$/.test(name) ) continue;
  for ( const [, key] of source.matchAll(/["'`]((?:ULTRA|ULTRA_WESTERN|VITRUVIUM)\.[\w.]+)["'`]/g) ) if ( !branches.has(key.replace(/\.$/, "")) ) problems.push(`${name}: no text for ${key}`);
}

/* Files named in the code, manifests and compendiums exist */
const local = url => url.replace(/^systems\/ultra\//, "system/").replace(/^modules\/ultra-western\//, "modules/ultra-western/");
const sources = packSources(root);
const named = [...text].filter(([f]) => /^(system|modules)\//.test(short(f)) && !short(f).startsWith("system/core/") && /\.(mjs|hbs|json|css)$/.test(f)).map(([f, s]) => [short(f), s]);
for ( const [pkg, packs] of Object.entries(sources) ) named.push([`packs of ${pkg}`, JSON.stringify(packs)]);
for ( const [name, source] of named ) {
  for ( const [url] of source.matchAll(/(?:systems\/ultra|modules\/ultra-western)\/[\w./-]+\.(?:svg|webp|png|hbs|mjs|css|json)/g) ) {
    if ( !existsSync(path.join(root, local(url))) ) problems.push(`${name}: no file ${url}`);
  }
}

/* Generated manifests are up to date and name existing files */
for ( const [file, wanted] of manifests(root) ) {
  if ( text.get(file) !== wanted ) problems.push(`${short(file)} is out of date: npm run manifest`);
  const data = JSON.parse(wanted);
  const at = path.dirname(file);
  for ( const f of [...data.esmodules, ...(data.styles ?? []), ...data.languages.map(l => l.path)] ) if ( !existsSync(path.join(at, f)) ) problems.push(`${short(file)}: no file ${f}`);
  const packs = sources[data.id === "ultra" ? "system" : data.id];
  if ( data.packs.map(p => p.name).sort().join() !== Object.keys(packs).sort().join() ) problems.push(`${short(file)}: packs do not match the sources`);
}

/* Compendium documents: ids are valid and unique */
const ids = new Map();
for ( const [pkg, packs] of Object.entries(sources) ) for ( const [pack, documents] of Object.entries(packs) ) for ( const d of documents ) {
  if ( !/^[a-zA-Z0-9]{16}$/.test(d._id) || !d._key?.endsWith(d._id) ) problems.push(`${pkg}/${pack}: bad id of ${d.name}`);
  if ( ids.has(`${pack}.${d._id}`) ) problems.push(`${pkg}/${pack}: ${d.name} repeats the id of ${ids.get(`${pack}.${d._id}`)}`);
  ids.set(`${pack}.${d._id}`, d.name);
}

if ( problems.length ) { console.error(problems.map(p => `✗ ${p}`).join("\n")); process.exit(1); }
console.log(`lint ok: ${files.length} files`);
