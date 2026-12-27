import { createHash } from "node:crypto";

/**
 * Helpers that turn authored content into Foundry document sources. Ids come from names of the
 * content, not from chance: a rebuilt pack updates the same documents instead of adding copies.
 */
export const makeId = key => createHash("sha1").update(key).digest("hex").slice(0, 16);

/** Marks the version a document was made in: Foundry skips migrations for current data. */
export const stats = (systemVersion, coreVersion = "14.371") => ({ coreVersion, systemId: "ultra", systemVersion });

/** Compendium keys the Foundry CLI expects: documents of a pack and what is embedded in them. */
export function withKeys(collection, doc) {
  const embedded = { actors: ["items", "effects"], items: ["effects"], journal: ["pages"] }[collection] ?? [];
  const out = { ...doc, _key: `!${collection}!${doc._id}` };
  for ( const name of embedded ) {
    if ( doc[name] ) out[name] = doc[name].map(e => ({ ...e, _key: `!${collection}.${name}!${doc._id}.${e._id}` }));
  }
  return out;
}
