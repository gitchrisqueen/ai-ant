import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GLOSSARY, GLOSSARY_IDS } from "./glossary.js";
import { GENE_LABELS } from "./charts.js";

const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const entries = new Map(GLOSSARY.flatMap((g) => g.terms.map((t) => [t.id, t])));
const plain = (s) => s.replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").trim();
const links = [...html.matchAll(/<button type="button" class="term-link" data-term="([^"]+)"[^>]*>(.*?)<\/button>/gs)];

test("ids are unique and every entry says something", () => {
  assert.equal(new Set(GLOSSARY_IDS).size, GLOSSARY_IDS.length);
  for (const { label, text } of entries.values()) assert.ok(label && text.length > 20, label);
});

test("every link on the page points to an entry that exists", () => {
  assert.ok(links.length > 0);
  assert.equal(links.length, [...html.matchAll(/data-term="/g)].length, "a data-term outside the link pattern");
  for (const [, id] of links) assert.ok(entries.has(id), id);
});

test("every shorthand label on the page is a link to its entry", () => {
  const shorthand = ["Brood (E/L/P)", "Gen (avg/max)", "Age / Energy", "Colony / Brain"];
  // Leaves the page with the old trait chart (issue 65): checked while it is still there.
  const leaving = ["Mean trait genes (0–7)"].filter((label) => html.includes(label));
  for (const label of [...shorthand, ...leaving]) {
    const found = links.filter(([, , inner]) => plain(inner) === label);
    assert.ok(found.length > 0, `${label} has no link`);
    for (const [, id] of found) assert.equal(entries.get(id).label, label);
  }
  // a new label with a slash or brackets has to be added above, with an entry
  for (const [, inner] of html.matchAll(/<(?:span|button type="button") class="(?:stat-label|term-link)"[^>]*>(.*?)<\/(?:span|button)>/g)) {
    const label = plain(inner);
    if (/[/(]/.test(label) && !/tick|fps|Renderer/.test(label)) assert.ok([...shorthand, ...leaving].includes(label), `${label} is not in the list`);
  }
});

test("the stat labels and gene names all have entries", () => {
  const labels = new Set([...entries.values()].map((e) => e.label));
  const stats = [...html.matchAll(/class="(?:stat-label|term-link)"[^>]*>([^<]+)</g)].map((m) => plain(m[1]));
  for (const label of [...stats, ...GENE_LABELS]) {
    if (/tick|fps|Renderer|^0:00/.test(label)) continue;
    assert.ok(labels.has(label), `${label} has no entry`);
  }
});
