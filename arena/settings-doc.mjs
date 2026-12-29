// Writes docs/settings.md and web/settings.json from the guide. web/settings.test.mjs fails if they are old.
//   node arena/settings-doc.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { GLOSSARY } from "../web/glossary.js";
import { MEASURED } from "../web/settings-measured.js";
import { GUIDE, HOW_MEASURED, TRY_THIS_FIRST, effectLines } from "../web/settings-guide.js";

const GROUPS = [
  ["world", "World settings"],
  ["colony", "Colony settings"],
  ["start", "Starting values"],
  ["trait", "Traits"],
  ["brain", "Brains"],
  ["tool", "Tools"],
  ["view", "Looking around"],
  ["link", "Values a link can carry"],
];

const ABOUT =
  "Every setting of AI_ANT, an ant simulator. Each entry says what a setting means, its range and what a run showed.";

// Rules have no row of their own: they are what the neural network is compared with.
const NOT_MEASURED = [
  "Pairs of settings.",
  "Values between the tested ones.",
  "Two colonies, other field sizes and longer runs.",
  `These entries: ${GUIDE.filter((e) => !e.measured && e.id !== "rules").map((e) => e.name).join(", ")}.`,
];

// The pass test of issue 76, point 5. The questions and the answer key are in docs/settings-pass-test.md.
const PASS_TEST = `## Pass test with AI assistants

Run on 2026-12-29 with the \`settings.json\` of commit \`bdac966\`. Each assistant got that file and ten questions.

| Assistant | Correct |
|---|---|
| Claude Sonnet | 10 of 10 |
| Codex | 10 of 10 |
| Gemini | 10 of 10 |

The [ten questions and the answer key](settings-pass-test.md) are kept with this guide.
The file has changed since then. The test was not run again.
`;

export function guideJson() {
  return `${JSON.stringify(
    {
      about: ABOUT,
      simulation: "https://gitchrisqueen.github.io/ai-ant/simulation/",
      engineSha256: MEASURED.engine,
      howMeasured: HOW_MEASURED,
      notMeasured: NOT_MEASURED,
      tryThisFirst: TRY_THIS_FIRST.map((e) => e.name),
      words: Object.fromEntries(GLOSSARY.flatMap((g) => g.terms.map((t) => [t.label, t.text]))),
      settings: GUIDE,
    },
    null,
    1,
  )}\n`;
}

const number = (m) => `${m.average} ± ${m.spread}`;

function section(e) {
  const facts = [["Id", `\`${e.id}\`${e.engine ? `, ${e.engine}` : ""}`]];
  if (e.linkValues.length) facts.push(["In a link", e.linkValues.map((v) => `\`${v}\``).join(", ")]);
  if (e.rangeText) facts.push(["Range", e.rangeText]);
  if (e.outside) facts.push(["Outside the range", e.outside]);
  facts.push(["Applies to", `${e.appliesTo}. ${e.when}.`]);
  facts.push(...effectLines(e));
  if (e.worksWith.length) facts.push(["Works together with", e.worksWith.join(", ")]);
  facts.push(["How we know", e.howWeKnow]);
  let text = `### ${e.name}\n\n${e.means}\n\n${facts.map(([k, v]) => `- **${k}:** ${v}`).join("\n")}\n`;
  if (e.measured) {
    const rows = Object.entries(e.measured).map(([level, m]) =>
      `| ${level}${m.value === undefined || e.kind === "brain" ? "" : ` (${m.value})`} | ${number(m.ants)} | ${number(m.food)} | ${number(m.deaths)} |`);
    text += `\n| Run | Ants alive | Food brought home | Deaths |\n|---|---|---|---|\n${rows.join("\n")}\n`;
  }
  return text;
}

export function guideMarkdown() {
  const first = TRY_THIS_FIRST.map((e, i) => `${i + 1}. **${e.name}.** ${e.means}\n   - Turn it up: ${e.up}\n   - Turn it down: ${e.down}`).join("\n");
  const groups = GROUPS.map(([kind, title]) =>
    `## ${title}\n\n${GUIDE.filter((e) => e.kind === kind).map(section).join("\n")}`).join("\n");
  return `# Settings

<!-- Made by arena/settings-doc.mjs from web/settings.mjs. Do not edit. -->

${ABOUT}
The same text is in the [Glossary of the simulation](https://gitchrisqueen.github.io/ai-ant/simulation/)
and, for AI assistants, in [settings.json](../web/settings.json).
Each word has its meaning in that Glossary.

## Try this first

${first}

## How it was measured

${HOW_MEASURED}
Each table gives the average and the spread between seeds.
Engine file (SHA-256): \`${MEASURED.engine}\`.

## Not measured

${NOT_MEASURED.map((line) => `- ${line}`).join("\n")}

${groups}
${PASS_TEST}`;
}

export const FILES = [
  [new URL("../docs/settings.md", import.meta.url), guideMarkdown],
  [new URL("../web/settings.json", import.meta.url), guideJson],
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const [file, make] of FILES) writeFileSync(file, make());
}
