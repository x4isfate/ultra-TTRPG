/**
 * The roll over the map: who shoots at whom, the chance, the d100 strip and a marker that runs along it
 * and stops at the rolled number. One panel for everything, the next roll replaces the previous one.
 */
const el = (tag, css, text) => {
  const node = document.createElement(tag);
  if ( css ) node.className = css;
  if ( text !== undefined ) node.textContent = text;
  return node;
};

export class RollPanel {
  #root = null;
  #hiding = null;

  /**
   * @param {object} roll
   * @param {string} roll.title    "Шериф Коул → Главарь Ривз"
   * @param {string} [roll.note]   fan fire, overwatch and so on
   * @param {number} roll.chance
   * @param {Record<string, number>} roll.zones   widths of crit, body, graze and miss in percent
   * @param {string} roll.waiting  text before the verdict
   */
  show({ title, note, chance, zones, waiting }) {
    clearTimeout(this.#hiding);
    const head = el("div", "u-roll-head");
    const names = el("span", "", title);
    if ( note ) names.append(el("small", "", note));
    head.append(names, el("b", "", `${chance}%`));

    const strip = el("div", "u-roll-strip");
    const bar = el("div", "u-zones");
    for ( const [id, width] of Object.entries(zones) ) {
      if ( width <= 0 ) continue;
      const zone = el("span", `u-zone ${id}`);
      zone.style.width = `${width}%`;
      bar.append(zone);
    }
    const mark = el("span", "u-roll-mark");
    mark.append(el("b", "", "?"));
    strip.append(bar, mark);

    this.#root ??= el("div", "vitruvium");
    this.#root.id = "ultra-roll";
    this.#root.replaceChildren(head, strip, el("p", "u-roll-verdict", waiting));
    if ( !this.#root.isConnected ) document.body.append(this.#root);
    // The browser has to draw the hidden state once, otherwise the panel appears without a transition.
    void this.#root.offsetWidth;
    this.#root.classList.add("on");
  }

  /** Put the marker on a number of the strip. */
  mark(number, { settle = false } = {}) {
    const mark = this.#root?.querySelector(".u-roll-mark");
    if ( !mark ) return;
    mark.classList.toggle("settled", settle);
    mark.style.left = `${number - 0.5}%`;
    mark.firstChild.textContent = String(number);
  }

  verdict(text, outcome) {
    const line = this.#root?.querySelector(".u-roll-verdict");
    if ( !line ) return;
    line.textContent = text;
    line.className = `u-roll-verdict ${outcome}`;
  }

  hide(delay = 0) {
    clearTimeout(this.#hiding);
    this.#hiding = setTimeout(() => this.#root?.classList.remove("on"), delay);
  }
}
