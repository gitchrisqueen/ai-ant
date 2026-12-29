// Gets a built site ready to publish. Usage: node prepare-site.mjs <repository root that was built>
import { copyFileSync, existsSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2] ?? ".");
const site = join(root, "build", "site");

// The site build copies whole folders, notes included. The notes are not part of the site.
for (const name of readdirSync(site, { recursive: true })) {
  if (name.endsWith(".md")) unlinkSync(join(site, name));
}

const licence = readFileSync(join(root, "LICENSE"), "utf8").trim();
copyFileSync(join(root, "LICENSE"), join(site, "LICENSE.txt"));
// The engine module holds Blood library code, so its notice travels with every page that loads or embeds it.
const thirdParty = readFileSync(join(root, "THIRD-PARTY-NOTICES.md"), "utf8").trim();
copyFileSync(join(root, "THIRD-PARTY-NOTICES.md"), join(site, "THIRD-PARTY-NOTICES.txt"));

const note = `<!--
AI_ANT. ${licence}

${thirdParty}
-->`;
if (note.indexOf("-->") !== note.length - 3) throw new Error("a notice would end the HTML comment early");
const simulation = join(site, "simulation", "index.html");
for (const file of [join(site, "index.html"), ...(existsSync(simulation) ? [simulation] : []), join(root, "build", "ai-ant.html")]) {
  const html = readFileSync(file, "utf8");
  const doctype = /^<!doctype html>/i;
  if (!doctype.test(html)) throw new Error(`${file} does not start with a doctype`);
  writeFileSync(file, html.replace(doctype, (found) => `${found}\n${note}`));
}
console.log("added the licence notes and removed developer notes from the site");
