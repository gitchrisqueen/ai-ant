// With key 45 on, the page calls the two first nest places by their nest numbers, not "Colony A" and "Colony B".
// It rewrites the words where they stand and puts them back with the key off. The Arena keeps its own names.

const ORDER = "A is the upper bar, B the lower.";
const NAMED = /\b(Colony|colony) ([AB])\b/g;
const UNUSED = /\bnot used by ([AB])\b/g;

/** The names of the two first nest places, or null without the key. An empty place says so. */
export function slotNames(colonies) {
  if (!colonies) return null;
  return [0, 1].map((slot) => {
    const colony = colonies.find((c) => c.slot === slot);
    return colony ? `Nest ${colony.number}` : "Empty nest place";
  });
}

export function renamed(text, names) {
  if (!names) return text;
  return text
    .replaceAll(ORDER, `${names[0]} is the upper bar, ${names[1]} the lower.`)
    .replace(UNUSED, (_, letter) => `not used by ${names[letter === "A" ? 0 : 1].toLowerCase()}`)
    .replace(NAMED, (_, word, letter) => {
      const name = names[letter === "A" ? 0 : 1];
      return word === "colony" ? name.toLowerCase() : name;
    });
}

/** Keeps the words under `root` right, also those that other modules write later. Nothing under `skip` changes. */
export function createNestNames(root, skip) {
  const doc = root.ownerDocument;
  const texts = new WeakMap();
  const labels = new WeakMap();
  let names = null;
  let observer = null;

  // What a place held before this module wrote into it, unless someone else has written since.
  const rewrite = (memory, node, now, write) => {
    const was = memory.get(node);
    const original = was && was.written === now ? was.original : now;
    const next = renamed(original, names);
    if (next === original) memory.delete(node);
    else memory.set(node, { original, written: next });
    if (next !== now) write(next);
  };
  const text = (node) => {
    if (!node.parentElement?.closest(skip)) rewrite(texts, node, node.data, (next) => (node.data = next));
  };
  const label = (element) => {
    const now = element.getAttribute("aria-label");
    if (now === null || element.closest(skip)) return;
    rewrite(labels, element, now, (next) => element.setAttribute("aria-label", next));
  };
  const walk = (node) => {
    if (node.nodeType === 3) return text(node);
    if (node.nodeType !== 1) return;
    label(node);
    for (const child of node.childNodes) walk(child);
  };

  return {
    update(colonies) {
      const next = slotNames(colonies);
      if (String(next) === String(names)) return;
      names = next;
      walk(root);
      if (!names) {
        observer?.disconnect();
        observer = null;
      } else if (!observer) {
        observer = new doc.defaultView.MutationObserver((records) => {
          for (const record of records) {
            if (record.type === "characterData") text(record.target);
            else if (record.type === "attributes") label(record.target);
            else for (const added of record.addedNodes) walk(added);
          }
        });
        const watched = { subtree: true, childList: true, characterData: true, attributeFilter: ["aria-label"] };
        observer.observe(root, watched);
      }
    },
  };
}
