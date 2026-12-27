/**
 * A small in-memory stand-in for Foundry VTT: enough documents, data models, hex grid and hooks to run
 * the real Ultra code without a server. Used by the Node tests and by the browser preview (tools/preview).
 * It imitates the documented v14 behaviour the system relies on and is not a replacement for a live check.
 */
const G = globalThis;
export const env = { answers: [], dice: [], missing: new Set(), warnings: [], loadText: null, Handlebars: null, lang: {} };

const isObject = v => v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;
const clone = v => (v === undefined ? undefined : structuredClone(v));
G._del = Object.freeze(new (class ForcedDeletion {})());

/* ---------------------------------------------------------------- */
/*  Utilities                                                         */
/* ---------------------------------------------------------------- */

function expand(obj) {
  const out = {};
  for ( const [k, v] of Object.entries(obj) ) {
    const value = isObject(v) ? expand(v) : v;
    const path = k.split(".");
    let at = out;
    for ( const p of path.slice(0, -1) ) at = (at[p] = isObject(at[p]) ? at[p] : {});
    const last = path.at(-1);
    at[last] = isObject(value) && isObject(at[last]) ? merge(at[last], value) : value;
  }
  return out;
}

function merge(target, changes) {
  for ( const [k, v] of Object.entries(changes) ) {
    if ( v === G._del ) delete target[k];
    else if ( isObject(v) && isObject(target[k]) ) merge(target[k], v);
    else target[k] = isObject(v) ? merge({}, v) : v;
  }
  return target;
}

const getProperty = (o, path) => path.split(".").reduce((v, p) => v?.[p], o);

class Collection extends Map {
  get contents() { return [...this.values()]; }
  [Symbol.iterator]() { return this.values(); }
  find(fn) { return this.contents.find(fn); }
  filter(fn) { return this.contents.filter(fn); }
  map(fn) { return this.contents.map(fn); }
  some(fn) { return this.contents.some(fn); }
  every(fn) { return this.contents.every(fn); }
  reduce(fn, init) { return this.contents.reduce(fn, init); }
}

const hooks = {};
G.Hooks = {
  on(name, fn) { (hooks[name] ??= []).push(fn); return fn; },
  off(name, fn) { hooks[name] = hooks[name]?.filter(f => f !== fn); },
  once(name, fn) { (hooks[name] ??= []).push(fn); },
  callAll(name, ...args) { for ( const fn of hooks[name] ?? [] ) fn(...args); return true; },
  call(name, ...args) { return (hooks[name] ?? []).every(fn => fn(...args) !== false); },
  async callAsync(name, ...args) { for ( const fn of hooks[name] ?? [] ) await fn(...args); }
};

/* ---------------------------------------------------------------- */
/*  Data models                                                       */
/* ---------------------------------------------------------------- */

class DataField {
  constructor(options = {}) { this.options = options; }
  get initial() { const i = this.options.initial; return typeof i === "function" ? i() : clone(i); }
  clean(v) {
    if ( v === undefined ) return this.initial;
    if ( v === null ) return this.options.nullable ? null : this.initial;
    return this.cast(v);
  }
  cast(v) { return v; }
}
class NumberField extends DataField {
  get initial() { return super.initial ?? (this.options.nullable ? null : 0); }
  cast(v) {
    if ( v === "" ) return this.options.nullable ? null : this.initial;
    let n = Number(v);
    if ( Number.isNaN(n) ) throw new Error(`not a number: ${v}`);
    if ( this.options.integer && !Number.isInteger(n) ) n = Math.round(n);
    if ( this.options.min !== undefined && n < this.options.min ) throw new Error(`${n} is below the minimum ${this.options.min}`);
    if ( this.options.max !== undefined && n > this.options.max ) throw new Error(`${n} is above the maximum ${this.options.max}`);
    return n;
  }
}
class StringField extends DataField { get initial() { return super.initial ?? ""; } cast(v) { return String(v); } }
class HTMLField extends StringField {}
class BooleanField extends DataField { get initial() { return super.initial ?? false; } cast(v) { return !!v; } }
class SchemaField extends DataField {
  constructor(fields, options) { super(options); this.fields = fields; }
  clean(v) { return Object.fromEntries(Object.entries(this.fields).map(([k, f]) => [k, f.clean((v ?? {})[k])])); }
}
class ArrayField extends DataField {
  constructor(element, options) { super(options); this.element = element; }
  clean(v) { return (Array.isArray(v) ? v : []).map(x => this.element.clean(x)); }
}

class TypeDataModel {
  constructor(source, { parent } = {}) {
    Object.defineProperty(this, "parent", { value: parent });
    Object.defineProperty(this, "_source", { value: this.constructor.schema.clean(source), writable: true });
    Object.assign(this, clone(this._source));
  }
  static get schema() {
    if ( !Object.hasOwn(this, "_schema") ) this._schema = new SchemaField(this.defineSchema());
    return this._schema;
  }
  get schema() { return this.constructor.schema; }
  toObject() { return clone(this._source); }
  prepareBaseData() {}
  prepareDerivedData() {}
}

/* ---------------------------------------------------------------- */
/*  Documents                                                         */
/* ---------------------------------------------------------------- */

let counter = 0;
const newId = () => `id${String(++counter).padStart(14, "0")}`;
const registry = new Map();
G.fromUuidSync = uuid => registry.get(uuid) ?? null;
G.fromUuid = async uuid => registry.get(uuid) ?? null;

class Document {
  static embedded = {};
  constructor(data = {}, { parent = null } = {}) {
    this.parent = parent;
    this._source = { flags: {}, ...clone(data), _id: data._id ?? newId() };
    for ( const [type, key] of Object.entries(this.constructor.embedded) ) {
      this[key] = new Collection();
      for ( const d of data[key] ?? [] ) { const doc = make(type, d, this); this[key].set(doc.id, doc); }
      delete this._source[key];
    }
    registry.set(this.uuid, this);
  }
  get id() { return this._source._id; }
  get documentName() { return this.constructor.documentName; }
  get uuid() { return `${this.parent ? `${this.parent.uuid}.` : ""}${this.constructor.documentName}.${this.id}`; }
  get isOwner() { return true; }
  testUserPermission() { return true; }
  getFlag(scope, key) { return getProperty(this._source.flags, `${scope}.${key}`); }
  setFlag(scope, key, value) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  toObject() { return clone(this._source); }
  updateSource(changes) { merge(this._source, expand(changes)); this.prepareData(); }
  prepareData() {
    for ( const [k, v] of Object.entries(this._source) ) {
      if ( ["_id", "system"].includes(k) || (k in this.constructor.prototype) ) continue;
      this[k] = clone(v);
    }
    const models = G.CONFIG[this.constructor.documentName]?.dataModels;
    const Model = models?.[this._source.type];
    if ( !Model ) return;
    this.system = new Model(this._source.system ?? {}, { parent: this });
    this._source.system = this.system.toObject();
    this.prepareDerivedData();
  }
  prepareDerivedData() { this.system?.prepareDerivedData?.(); }
  async _preCreate() {}
  async _preDelete() {}
  static async create(data) {
    const doc = await createIn(this.documentName, data, null);
    (G.game.collections[this.documentName] ??= new Collection()).set(doc.id, doc);
    return doc;
  }
  async update(changes) {
    const diff = expand(changes);
    // Foundry validates before saving: a bad value must not slip through unnoticed.
    merge(this._source, diff);
    this.prepareData();
    let root = this.parent;
    while ( root ) { root.prepareData(); root = root.parent; }
    await G.Hooks.callAsync(`update${this.documentName}`, this, diff, {}, "user");
    return this;
  }
  async delete() {
    await this._preDelete({}, G.game.user);
    const key = this.parent && this.parent.constructor.embedded[this.constructor.documentName];
    if ( key ) this.parent[key].delete(this.id);
    else G.game.collections[this.documentName]?.delete(this.id);
    registry.delete(this.uuid);
    this.parent?.prepareData();
    await G.Hooks.callAsync(`delete${this.documentName}`, this, {}, "user");
    return this;
  }
  async createEmbeddedDocuments(type, list) {
    const out = [];
    for ( const d of list ) {
      const doc = await createIn(type, d, this);
      this[this.constructor.embedded[type]].set(doc.id, doc);
      out.push(doc);
    }
    this.prepareData();
    for ( const doc of out ) await G.Hooks.callAsync(`create${type}`, doc, {}, "user");
    return out;
  }
  async updateEmbeddedDocuments(type, updates) {
    for ( const { _id, ...changes } of updates ) await this[this.constructor.embedded[type]].get(_id).update(changes);
  }
  async deleteEmbeddedDocuments(type, ids) {
    for ( const id of ids ) await this[this.constructor.embedded[type]].get(id)?.delete();
  }
}

const base = {};
const classFor = type => G.CONFIG[type]?.documentClass ?? base[type];
function make(type, data, parent) {
  const doc = new (classFor(type))(data, { parent });
  doc.prepareData();
  return doc;
}
async function createIn(type, data, parent) {
  const doc = make(type, data, parent);
  await doc._preCreate(data, {}, G.game.user);
  doc.prepareData();
  return doc;
}

base.ActiveEffect = class ActiveEffect extends Document {
  static documentName = "ActiveEffect";
  prepareData() { super.prepareData(); this.statuses = new Set(this._source.statuses ?? []); this.disabled = !!this._source.disabled; }
};
base.Item = class Item extends Document {
  static documentName = "Item";
  static DEFAULT_ICON = "icons/svg/item-bag.svg";
  get actor() { return this.parent; }
};
base.Actor = class Actor extends Document {
  static documentName = "Actor";
  static embedded = { Item: "items", ActiveEffect: "effects" };
  static get implementation() { return classFor("Actor"); }
  prepareData() {
    this.statuses = new Set([...(this.effects ?? [])].filter(e => !e.disabled).flatMap(e => [...e.statuses]));
    super.prepareData();
  }
  getRollData() { return { ...this.system }; }
  get isToken() { return false; }
  get inCombat() { return !!G.game.combat?.combatants.some(c => c.actor === this); }
  getActiveTokens(linked, document) {
    const tokens = [...(G.canvas.scene?.tokens ?? [])].filter(t => t.actor === this);
    return document ? tokens : tokens.map(t => t.object);
  }
  async toggleStatusEffect(id, { active } = {}) {
    const has = this.statuses.has(id);
    if ( active ?? !has ) return has ? undefined : this.createEmbeddedDocuments("ActiveEffect", [{ statuses: [id], name: id, img: "" }]);
    for ( const e of this.effects.filter(x => x.statuses.has(id)) ) await e.delete();
    return false;
  }
  async modifyTokenAttribute() { return this; }
};
base.Token = class TokenDocument extends Document {
  static documentName = "Token";
  constructor(data, options) {
    super(data, options);
    this.object = { document: this, get controlled() { return G.canvas.tokens.controlled.includes(this); }, get actor() { return this.document.actor; }, _plannedMovement: {}, h: 100 };
  }
  get actor() { return this._actor ?? G.game.actors.get(this._source.actorId) ?? null; }
  /** Foundry moves the token, records the path and tells everyone about it. */
  async move(waypoints, options = {}) {
    const list = [waypoints].flat();
    const origin = { x: this.x, y: this.y };
    const centres = [origin, ...list].map(p => { const { x, y } = this.getCenterPoint(p); return { x, y }; });
    const { move } = G.CONFIG.Canvas.polygonBackends;
    if ( centres.some((c, i) => i && move.testCollision(centres[i - 1], c, { type: "move", mode: "any" })) ) return false;
    await this.update({ x: list.at(-1).x, y: list.at(-1).y });
    const { spaces, cost } = this.parent.grid.measurePath(centres);
    G.Hooks.callAll("moveToken", this, { origin, passed: { waypoints: list, spaces, cost }, recorded: true, method: "api", ...options }, {}, G.game.user);
    return true;
  }
  getCenterPoint({ x = this.x, y = this.y } = {}) { return { x: x + ((this.width ?? 1) * this.parent.grid.sizeX / 2), y: y + ((this.height ?? 1) * this.parent.grid.sizeY / 2), elevation: this.elevation ?? 0 }; }
};
base.Tile = class TileDocument extends Document { static documentName = "Tile"; };
base.Region = class RegionDocument extends Document {
  static documentName = "Region";
  /** Inside one of the polygons of the region, elevation is not checked. */
  testPoint({ x, y }) {
    return (this.shapes ?? []).some(({ type, points = [] }) => {
      if ( type !== "polygon" ) return false;
      let inside = false;
      for ( let i = 0, j = points.length - 2; i < points.length; j = i, i += 2 ) {
        const [ax, ay, bx, by] = [points[i], points[i + 1], points[j], points[j + 1]];
        if ( ((ay > y) !== (by > y)) && (x < (((bx - ax) * (y - ay)) / (by - ay)) + ax) ) inside = !inside;
      }
      return inside;
    });
  }
};
base.Wall = class WallDocument extends Document { static documentName = "Wall"; };
base.Combatant = class Combatant extends Document {
  static documentName = "Combatant";
  get token() { return this.parent.scene.tokens.get(this._source.tokenId); }
  get actor() { return this.token?.actor ?? null; }
  get name() { return this.token.name; }
  get img() { return this.token.texture?.src ?? ""; }
};
base.Scene = class Scene extends Document {
  static documentName = "Scene";
  static embedded = { Token: "tokens", Tile: "tiles", Region: "regions", Wall: "walls" };
  get dimensions() { return { sceneRect: { x: 0, y: 0, width: this._source.width ?? 5000, height: this._source.height ?? 5000 } }; }
  get grid() { return this._grid ??= new HexGrid(this._source.grid); }
};
base.Combat = class Combat extends Document {
  static documentName = "Combat";
  static embedded = { Combatant: "combatants" };
  round = 0;
  turn = null;
  get started() { return this.round > 0; }
  get scene() { return G.game.scenes.get(this._source.scene); }
  get turns() { return this.combatants.contents.sort(this._sortCombatants.bind(this)); }
  get combatant() { return this.turn === null ? null : this.turns[this.turn]; }
  async rollInitiative(ids) {
    for ( const id of [ids].flat() ) {
      const c = this.combatants.get(id);
      const roll = await new G.Roll(G.CONFIG.Combat.initiative.formula, c.actor.getRollData()).evaluate();
      await c.update({ initiative: roll.total });
    }
    return this;
  }
  async startCombat() {
    this.round = 1; this.turn = 0;
    await this._onStartRound({ round: 1 });
    await this._onStartTurn(this.combatant, {});
  }
  async nextTurn() {
    await this._onEndTurn(this.combatant, {});
    if ( this.turn >= this.turns.length - 1 ) {
      await this._onEndRound({ round: this.round });
      this.turn = 0; this.round++;
      await this._onStartRound({ round: this.round });
    }
    else this.turn++;
    await this._onStartTurn(this.combatant, {});
    G.Hooks.callAll("updateCombat", this, {}, {}, "user");
  }
  async _onStartRound() {}
  async _onEndRound() {}
  async _onStartTurn() {}
  async _onEndTurn() {}
};
base.ChatMessage = class ChatMessage extends Document {
  static documentName = "ChatMessage";
  static get implementation() { return base.ChatMessage; }
  static getSpeaker() { return {}; }
  static async create(data) {
    const { rolls, ...rest } = data;
    const doc = await createIn("ChatMessage", rest, null);
    doc.rolls = rolls ?? [];
    G.game.messages.set(doc.id, doc);
    G.Hooks.callAll("createChatMessage", doc);
    return doc;
  }
};

/* ---------------------------------------------------------------- */
/*  Hex grid: pointy-top, odd rows shifted (HEXODDR)                  */
/* ---------------------------------------------------------------- */

export class HexGrid {
  constructor({ size = 100, distance = 1.5, units = "м" } = {}) {
    // Foundry: `size` is the distance between two opposite sides of a hex.
    Object.assign(this, { size, distance, units, sizeX: size, sizeY: (size * 2) / Math.sqrt(3), isGridless: false, isHexagonal: true });
  }
  #cube({ i, j }) { const q = j - ((i - (i & 1)) / 2); return { q, r: i, s: -q - i }; }
  #offset({ q, r }) { return { i: r, j: q + ((r - (r & 1)) / 2) }; }
  getCenterPoint(p) {
    if ( !("i" in p) ) p = this.getOffset(p);
    return { x: (p.j + 0.5 + ((p.i & 1) ? 0.5 : 0)) * this.sizeX, y: (p.i * 0.75 * this.sizeY) + (this.sizeY / 2) };
  }
  getTopLeftPoint(o) { const c = this.getCenterPoint(o); return { x: c.x - (this.sizeX / 2), y: c.y - (this.sizeY / 2) }; }
  getOffset({ x, y }) {
    const R = this.sizeY / 2;
    const px = x - (this.sizeX / 2);
    const py = y - R;
    const q = ((px * Math.sqrt(3) / 3) - (py / 3)) / R;
    const r = (py * 2 / 3) / R;
    return this.#offset(this.#round({ q, r, s: -q - r }));
  }
  #round({ q, r, s }) {
    let [rq, rr, rs] = [q, r, s].map(Math.round);
    const [dq, dr, ds] = [Math.abs(rq - q), Math.abs(rr - r), Math.abs(rs - s)];
    if ( (dq > dr) && (dq > ds) ) rq = -rr - rs;
    else if ( dr > ds ) rr = -rq - rs;
    return { q: rq, r: rr };
  }
  getAdjacentOffsets(p) {
    const c = this.#cube("i" in p ? p : this.getOffset(p));
    return [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]].map(([q, r]) => this.#offset({ q: c.q + q, r: c.r + r }));
  }
  getVertices(o) {
    const c = this.getCenterPoint(o);
    return Array.from({ length: 6 }, (_, k) => ({ x: c.x + ((this.sizeY / 2) * Math.sin(k * Math.PI / 3)), y: c.y - ((this.sizeY / 2) * Math.cos(k * Math.PI / 3)) }));
  }
  steps(a, b) {
    const [p, q] = [this.#cube(this.getOffset(a)), this.#cube(this.getOffset(b))];
    return Math.max(Math.abs(p.q - q.q), Math.abs(p.r - q.r), Math.abs(p.s - q.s));
  }
  measurePath(points) {
    let spaces = 0;
    for ( let k = 1; k < points.length; k++ ) spaces += this.steps(points[k - 1], points[k]);
    return { spaces, distance: spaces * this.distance, cost: spaces * this.distance };
  }
  getDirectPath(points) {
    const out = [this.getOffset(points[0])];
    for ( let k = 1; k < points.length; k++ ) {
      const [a, b] = [this.#cube(this.getOffset(points[k - 1])), this.#cube(this.getOffset(points[k]))];
      const n = this.steps(points[k - 1], points[k]);
      for ( let t = 1; t <= n; t++ ) {
        const f = t / n;
        out.push(this.#offset(this.#round({ q: a.q + ((b.q - a.q) * f) + 1e-6, r: a.r + ((b.r - a.r) * f) + 1e-6, s: a.s + ((b.s - a.s) * f) - 2e-6 })));
      }
    }
    return out;
  }
}

/* ---------------------------------------------------------------- */
/*  Dice                                                              */
/* ---------------------------------------------------------------- */

class DiceTerm { constructor(data = {}) { Object.assign(this, data); this.results = []; } get expression() { return `${this.number}d${this.faces}`; } }
class Die extends DiceTerm {}
class PoolTerm {}
class ParentheticalTerm {}
class FunctionTerm {}

G.Roll = class Roll {
  constructor(formula, data = {}) {
    this.formula = formula.replace(/@([\w.]+)/g, (m, path) => getProperty(data, path) ?? 0);
    this.terms = [...this.formula.matchAll(/(\d+)d(\d+)/g)].map(m => new Die({ number: Number(m[1]), faces: Number(m[2]) }));
  }
  async evaluate() {
    let k = 0;
    const expr = this.formula.replace(/(\d+)d(\d+)/g, () => {
      const term = this.terms[k++];
      let sum = 0;
      for ( let n = 0; n < term.number; n++ ) sum += env.dice.length ? env.dice.shift() : 1 + Math.floor(Math.random() * term.faces);
      return sum;
    });
    if ( !/^[\d\s+*().-]+$/.test(expr) ) throw new Error(`bad formula: ${this.formula}`);
    this.total = expr.split("+").reduce((sum, part) => sum + part.split("*").reduce((p, x) => p * Number(x), 1), 0);
    this.dice = this.terms;
    return this;
  }
};

/* ---------------------------------------------------------------- */
/*  Game                                                              */
/* ---------------------------------------------------------------- */

const settings = new Map();
const user = { id: "gm", name: "GM", isGM: true, isSelf: true, isActiveGM: true, targets: new Set(), can: () => true, color: 0xca0147, query: async () => null };
const text = key => {
  const v = getProperty(env.lang, key);
  if ( typeof v === "string" ) return v;
  if ( /^(ULTRA|VITRUVIUM|TYPES)\./.test(key) ) env.missing.add(key);
  return key;
};
const localize = (key, data = {}) => text(String(key)).replace(/\{(\w+)\}/g, (m, k) => (data[k] === undefined ? m : data[k]));

G.game = {
  user, users: Object.assign([user], { activeGM: user, get: () => user }),
  collections: {}, combats: [], combat: null, messages: new Collection(), scenes: new Collection(),
  get actors() { return this.collections.Actor ??= new Collection(); },
  modules: new Map(), system: { id: "ultra", version: "0.0.0", updateSource() {} },
  i18n: { lang: "ru", localize, format: localize, has: key => typeof getProperty(env.lang, key) === "string" },
  settings: {
    register: (scope, key, data) => { if ( !settings.has(`${scope}.${key}`) ) settings.set(`${scope}.${key}`, data.default); },
    registerMenu() {},
    get: (scope, key) => settings.get(`${scope}.${key}`) ?? (key === "messageMode" ? "public" : undefined),
    set: async (scope, key, value) => settings.set(`${scope}.${key}`, value)
  }
};
G.ui = { notifications: Object.fromEntries(["info", "warn", "error"].map(level => [level, m => { env.warnings.push(m); }])) };
G.canvas = {
  ready: true, scene: null, dimensions: { uiScale: 1 },
  get grid() { return this.scene?.grid; },
  tokens: { controlled: [], hover: null, activate() {} },
  regions: { placeRegion: async () => env.answers.shift() }
};
G.PIXI ??= { Rectangle: class { constructor(x, y, width, height) { Object.assign(this, { x, y, width, height }); } contains(x, y) { return (x >= this.x) && (x < this.x + this.width) && (y >= this.y) && (y < this.y + this.height); } } };

/** Does a segment cross a wall of the scene? Doors, one-way walls and heights are left out. */
function crossesWall(a, b) {
  const side = (p, q, r) => Math.sign(((q.x - p.x) * (r.y - p.y)) - ((q.y - p.y) * (r.x - p.x)));
  return [...(G.canvas.scene?.walls ?? [])].some(({ c: [x1, y1, x2, y2] }) => {
    const [p, q] = [{ x: x1, y: y1 }, { x: x2, y: y2 }];
    return (side(a, b, p) !== side(a, b, q)) && (side(p, q, a) !== side(p, q, b));
  });
}

G.CONST = {
  TOKEN_DISPLAY_MODES: { NONE: 0, OWNER: 40, ALWAYS: 50, HOVER: 30 }, TOKEN_DISPOSITIONS: { SECRET: -2, HOSTILE: -1, NEUTRAL: 0, FRIENDLY: 1 },
  ACTIVE_EFFECT_SHOW_ICON: { NEVER: 0, CONDITIONAL: 1, ALWAYS: 2 }, REGION_VISIBILITY: { ALWAYS: 2 }
};
G.CONFIG = {
  debug: {},
  Actor: { documentClass: base.Actor, dataModels: {} }, Item: { documentClass: base.Item, dataModels: {} },
  Combat: { documentClass: base.Combat, initiative: {} }, Token: { movement: { actions: {} } },
  Dice: { terms: {} }, sounds: {}, statusEffects: {}, specialStatusEffects: {}, queries: {},
  Canvas: { polygonBackends: { sight: { testCollision: crossesWall }, move: { testCollision: crossesWall } } }
};
Object.assign(G, { Actor: base.Actor, Item: base.Item, Combat: base.Combat, ChatMessage: base.ChatMessage });
Set.prototype.first ??= function() { return this.values().next().value; };
Math.clamp ??= (n, lo, hi) => Math.min(Math.max(n, lo), hi);
Number.isNumeric ??= n => n !== null && n !== "" && Number.isFinite(Number(n));

/* ---------------------------------------------------------------- */
/*  Applications                                                      */
/* ---------------------------------------------------------------- */

const templates = new Map();
/** Compile a template and the partials it refers to. */
async function template(path) {
  if ( templates.has(path) ) return templates.get(path);
  const source = await env.loadText(path);
  for ( const [, partial] of source.matchAll(/\{\{>\s*"([^"]+)"/g) ) {
    if ( !env.Handlebars.partials[partial] ) { env.Handlebars.registerPartial(partial, await env.loadText(partial)); await template(partial); }
  }
  const fn = env.Handlebars.compile(source, { strict: false });
  templates.set(path, fn);
  return fn;
}
const renderTemplate = async (path, context) => (await template(path))(context, { allowProtoPropertiesByDefault: true, allowProtoMethodsByDefault: true });

export function registerHelpers(Handlebars) {
  env.Handlebars = Handlebars;
  Handlebars.registerHelper({
    localize: (key, options) => localize(key, options.hash),
    concat: (...args) => args.slice(0, -1).join(""),
    checked: v => (v ? "checked" : ""),
    disabled: v => (v ? "disabled" : ""),
    eq: (a, b) => a === b
  });
}

const chain = (cls, key) => { const out = []; for ( let c = cls; c?.[key]; c = Object.getPrototypeOf(c) ) if ( Object.hasOwn(c, key) ) out.unshift(c[key]); return out; };

class ApplicationV2 {
  static DEFAULT_OPTIONS = { classes: [], actions: {}, tag: "div" };
  tabGroups = {};
  constructor(options = {}) {
    this.options = [...chain(this.constructor, "DEFAULT_OPTIONS"), options].reduce((o, x) => ({
      ...o, ...x, classes: [...(o.classes ?? []), ...(x.classes ?? [])], actions: { ...o.actions, ...x.actions }, position: { ...o.position, ...x.position }
    }), {});
    this.document = options.document;
  }
  get actor() { return this.document; }
  get item() { return this.document; }
  get isEditable() { return true; }
  get rendered() { return !!this.element; }
  async _prepareContext() { return {}; }
  async _preparePartContext(id, context) { return context; }
  _prepareTabs(group) {
    const { tabs, initial } = this.constructor.TABS[group];
    this.tabGroups[group] ??= initial;
    return Object.fromEntries(tabs.map(t => [t.id, { ...t, group, active: t.id === this.tabGroups[group], cssClass: t.id === this.tabGroups[group] ? "active" : "" }]));
  }
  _processFormData(event, form, formData) { return expand(formData.object); }
  async _preRender() {}
  _onRender() {}
  async close() { this.element?.remove(); this.element = null; }
  /** Render every part and join the result: the Node tests read the string, the preview puts it into the page. */
  async renderHTML(options = {}) {
    const context = await this._prepareContext(options);
    const out = [];
    for ( const [id, part] of Object.entries(this.constructor.PARTS) ) out.push(await renderTemplate(part.template, await this._preparePartContext(id, { ...context }, options)));
    return out.join("\n");
  }
  async render() { return env.mount ? env.mount(this) : this; }
}

class DialogV2 {
  /** Tests queue answers: a value, or a function that gets the dialog options. */
  static async wait(options) {
    if ( env.dialog ) return env.dialog(options);
    const answer = env.answers.shift();
    return typeof answer === "function" ? answer(options) : answer ?? null;
  }
  static confirm(options) { return this.wait(options); }
}

G.foundry = {
  abstract: { TypeDataModel },
  data: { fields: { DataField, NumberField, StringField, HTMLField, BooleanField, SchemaField, ArrayField } },
  dice: { Roll: G.Roll, terms: { DiceTerm, Die, PoolTerm, ParentheticalTerm, FunctionTerm } },
  utils: { deepClone: clone, mergeObject: (a, b) => merge(clone(a), b), expandObject: expand, getProperty, debounce: fn => fn, randomID: newId },
  canvas: { placeables: { tokens: { TokenRuler: class { _getWaypointLabelContext() { return { cost: { units: "м" } }; } _getSegmentStyle() { return {}; } _getGridHighlightStyle() { return {}; } } } } },
  applications: {
    api: { ApplicationV2, DialogV2, HandlebarsApplicationMixin: Base => class extends Base {} },
    sheets: { ActorSheetV2: ApplicationV2, ItemSheetV2: ApplicationV2 },
    apps: { DocumentSheetConfig: { sheets: [], registerSheet(doc, scope, cls, o) { this.sheets.push({ doc: doc.documentName, cls, types: o.types }); }, unregisterSheet(doc, scope, cls, o = {}) {
      this.sheets = this.sheets.map(s => ((s.cls === cls) ? { ...s, types: s.types.filter(x => o.types && !o.types.includes(x)) } : s)).filter(s => s.types.length);
    } } },
    handlebars: { renderTemplate, loadTemplates: async list => { for ( const p of list ) await template(p); } },
    ux: {
      TextEditor: { implementation: { enrichHTML: async html => html } },
      FormDataExtended: class { constructor(form) { this.object = env.readForm?.(form) ?? {}; } }
    }
  }
};

export { base, make, createIn, Collection };
