// The "Family tree of nests" panel. web/family.js keeps the facts; this draws them, at most twice a second and
// only while the panel is open. Colour is never the only sign: every bar carries its nest's number.

import { ANT_STRIDE, GENES_LEN, FAMILY_RECORD_LEN, FAMILY_MAX } from "./engine.js";
import { GENE_LABELS, traitUsed } from "./charts.js";
import { COLONY_COLORS } from "./founding.js";
import { createFamily, familySentence, familyLayout, brainOf, worldTime } from "./family.js";

const SAMPLE = 100;
const GENES_EVERY = 600;
const SVG = "http://www.w3.org/2000/svg";

export function createFamilyPanel(doc, maxAnts) {
  const panel = doc.getElementById("section-family");
  const tree = doc.getElementById("family-tree");
  const list = doc.getElementById("family-list");
  const detail = doc.getElementById("family-detail");
  const status = doc.getElementById("family-status");
  const record = new Float32Array(FAMILY_MAX * FAMILY_RECORD_LEN);
  const ants = new Float32Array(maxAnts * ANT_STRIDE);
  const genes = new Float32Array(GENES_LEN);
  let family = createFamily();
  let world = null;
  let genesAt = -Infinity;
  let drawn = -Infinity;
  let chosen = 0;
  let brains = [0, 0];
  let theme = "light";
  const bars = new Map();
  let rows = null; // the open list of genes: built once for a nest, then only its text and widths change

  const el = (parent, tag, attributes = {}, text = "") => {
    const drawn = tag === "svg" || parent.namespaceURI === SVG;
    const node = drawn ? doc.createElementNS(SVG, tag) : doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  const svg = el(tree, "svg", { width: "100%", role: "group", "aria-label": "Family tree of nests, time from left to right" });

  // The average genes of each living colony, from up to 100 of its ants spread evenly
  function readGenes(nests) {
    const count = world.readAnts(ants);
    for (const { number, slot } of nests) {
      const ids = [];
      for (let o = 0; o < count * ANT_STRIDE; o += ANT_STRIDE) if (ants[o + 4] === slot) ids.push(ants[o + 7]);
      const sum = new Array(GENE_LABELS.length).fill(0);
      const wanted = Math.min(SAMPLE, ids.length);
      let got = 0;
      for (let j = 0; j < wanted; j++) {
        if (!world.readGenes(ids[Math.floor((j * ids.length) / wanted)], genes)) continue;
        for (let k = 0; k < sum.length; k++) sum[k] += genes[k];
        got++;
      }
      if (got) family.keepGenes(number, sum.map((total) => total / got));
    }
  }

  function choose(number) {
    chosen = number;
    drawn = -Infinity;
    draw(family.model());
    // Said once for each choice. The list itself changes too often to be read out.
    const genes = family.model().colonies.find((c) => c.number === number)?.genes;
    status.textContent = genes ? `Showing average genes for nest ${number}.` : `No genes were read from nest ${number}.`;
  }

  function makeBar(number) {
    const group = el(svg, "g", { class: "family-bar", role: "button", tabindex: "0" });
    group.addEventListener("click", () => choose(number));
    group.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      event.stopPropagation();
      choose(number);
    });
    const parts = {
      group,
      hit: el(group, "rect", { class: "family-hit", x: "0", width: "100%", height: "44" }),
      branch: el(group, "path", { class: "family-branch" }),
      shape: el(group, "polygon"),
      rings: el(group, "g", { class: "family-rings" }),
      cross: el(group, "path", { class: "family-cross" }),
      tag: el(group, "rect", { class: "family-tag", width: "24", height: "18", rx: "3" }),
      name: el(group, "text", { class: "family-number", "text-anchor": "middle" }, String(number)),
    };
    bars.set(number, parts);
    return parts;
  }

  function draw(model) {
    const layout = familyLayout(model, tree.clientWidth || 320);
    svg.setAttribute("height", String(layout.height));
    const colors = COLONY_COLORS[theme === "dark" ? "dark" : "light"];
    layout.bars.forEach((bar, i) => {
      const parts = bars.get(bar.number) ?? makeBar(bar.number);
      const color = colors[model.colonies[i].slot ?? 0];
      const { y } = bar;
      parts.group.setAttribute("aria-label", familySentence(model.colonies[i]));
      parts.group.setAttribute("aria-pressed", String(bar.number === chosen));
      parts.group.style.color = color;
      parts.hit.setAttribute("y", String(y - 22));
      parts.shape.setAttribute("points", bar.shape);
      parts.branch.setAttribute("d", bar.branch ? `M${bar.branch.x} ${bar.branch.from}V${y}` : "");
      parts.rings.replaceChildren();
      for (const x of bar.rings) el(parts.rings, "circle", { cx: x, cy: y, r: "7" });
      const c = bar.cross;
      parts.cross.setAttribute("d", c === null ? "" : `M${c - 6} ${y - 6}l12 12M${c - 6} ${y + 6}l12 -12`);
      const left = Math.max(0, bar.start - 26);
      parts.tag.setAttribute("x", String(left));
      parts.tag.setAttribute("y", String(y - 9));
      parts.name.setAttribute("x", String(left + 12));
      parts.name.setAttribute("y", String(y + 4.5));
    });

    model.colonies.forEach((colony, i) => {
      const item = list.children[i] ?? el(list, "li");
      const sentence = familySentence(colony);
      if (item.textContent !== sentence) item.textContent = sentence;
    });
    drawDetail(model, colors);
  }

  function drawDetail(model, colors) {
    const colony = model.colonies.find((c) => c.number === chosen);
    const brain = colony ? brainOf(colony.number, model.colonies, brains) : 0;
    const kind = `${colony?.number} ${Boolean(colony?.genes)} ${brain}`;
    if (rows?.kind !== kind) rows = makeRows(kind, colony, brain);
    if (!colony) return;
    write(rows.sentence, familySentence(colony));
    if (!colony.genes) return;
    write(rows.when, colony.ended === null ? "Average genes now:" : "Average genes when last read:");
    for (const { k, bar, value } of rows.genes) {
      bar.style.width = `${colony.genes[k] * 100}%`;
      bar.style.background = colors[colony.slot ?? 0];
      write(value, colony.genes[k].toFixed(2));
    }
  }

  function write(node, text) {
    if (node.firstChild) node.firstChild.data = text;
    else node.textContent = text;
  }

  function makeRows(kind, colony, brain) {
    detail.replaceChildren();
    const say = (text) => el(detail, "p", { class: "status-line" }, text);
    const made = { kind, sentence: say(colony ? "" : "Choose a bar to see that nest’s average genes."), genes: [] };
    if (!colony) return made;
    made.when = say(colony.genes ? "" : "No genes were read from this nest.");
    if (!colony.genes) return made;
    const listed = el(detail, "ul", { class: "kind-rows" });
    GENE_LABELS.forEach((label, k) => {
      const row = el(listed, "li", { class: "kind-row" });
      el(row, "span", { class: "kind-name" }, label);
      const track = el(row, "span", { class: "kind-track family-track" });
      if (!traitUsed(k, brain)) return void el(track, "span", { class: "kind-off family-off" }, "not used by this nest");
      const bar = el(track, "span", { class: "kind-bar family-gene", "aria-hidden": "true" });
      made.genes.push({ k, bar, value: el(track, "span", { class: "family-value" }) });
    });
    return made;
  }

  panel.addEventListener("toggle", () => panel.open && draw(family.model()));

  return {
    /** Called with every read of the world; `nests` is null for a world without the key. */
    sample(next, tick, nests) {
      if (!nests || !next.readFamily) return;
      if (next !== world) {
        world = next;
        family = createFamily();
        genesAt = drawn = -Infinity;
        chosen = 0;
        status.textContent = "";
        bars.clear();
        delete svg.dataset.key; // the drawing is gone, so the same look must draw again
        svg.replaceChildren();
        list.replaceChildren();
      }
      family.sample(tick, record, next.readFamily(record), nests);
      if (tick - genesAt >= GENES_EVERY) {
        genesAt = tick;
        readGenes(nests);
      }
    },
    update(nests, brainKinds, look, now = performance.now()) {
      panel.hidden = !nests;
      if (!nests || !panel.open || (look === theme && now - drawn < 500)) return;
      drawn = now;
      theme = look;
      brains = brainKinds;
      const model = family.model();
      // Redrawn only when something moved, so that a choice with the keyboard is not disturbed
      const key = `${chosen} ${look} ${worldTime(model.now)} ${tree.clientWidth}`;
      if (key === svg.dataset.key) return;
      svg.dataset.key = key;
      draw(model);
    },
  };
}
