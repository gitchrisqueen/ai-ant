// The words the simulation page uses, in one place. A label here is exactly as the page shows it.
// Every fact comes from core/*.blood, docs/contract.md, arena/index.js or web/app.js.
import { SETTINGS } from "./settings.mjs";
import { GUIDE, HOW_MEASURED, pageLines } from "./settings-guide.js";

const term = (id, label, text) => ({ id, label, text });
// The words of a setting come from the one list in settings.mjs.
const setting = (id) => {
  const found = SETTINGS.find((s) => s.id === id);
  return term(found.term, found.name, found.means);
};

export const GLOSSARY = [
  {
    group: "Start here",
    terms: [
      term("colony", "Colony A / Colony B", "Two ant families in one world, each with its own nest and scent trails. They share the food."),
      term("scent", "Scent trails", "Smells ants leave on the ground, like real pheromone. Searching ants lay home scent and carrying ants lay food scent. Ants follow only their own colony’s."),
      term("queen", "Queen", "Each colony has one queen, and she lays every egg. The ants are her daughters. Workers never breed. She is not one of the ants on the field. With New nests on, she grows old and a new queen takes her place."),
      term("brood", "Brood (E/L/P)", "Young ants as eggs, larvae and pupae. At the starting temperature they last 10, 18 and 12 seconds. A larva needs 1 unit of food, and dies after 60 seconds with none."),
      term("fight-deaths", "Fight deaths", "Ants of this colony that rivals have killed since the start. Shown when the colonies are at war."),
      setting("seed"),
      setting("colonies"),
      setting("start-ants"),
      setting("rain"),
      setting("rain-every"),
      setting("food-falls"),
      setting("spider"),
      setting("spider-fight"),
      setting("spider-sense"),
      setting("spider-first"),
      setting("spider-every"),
      setting("harvests"),
      setting("war"),
      setting("beetle"),
      setting("caterpillar"),
      setting("caterpillar-every"),
      setting("founding"),
      term("tick", "tick", "One step of the simulation. 30 ticks are one simulated second. The clock beside it shows minutes and seconds."),
    ],
  },
  {
    group: "Colony",
    terms: [
      term("family-tree", "Family tree of nests", "One bar for each nest there has been, with its number on it. A bar starts where the nest left its mother nest. It is as thick as the number of ants. A ring marks a new queen. A cross marks the end."),
      term("ants", "Ants", "Adult ants alive in the colony now, inside the nest or out. Eggs, larvae and pupae are not counted. A colony with no ants and no eggs, larvae or pupae has died out. When none is left, the simulation stops."),
      term("carrying", "Carrying", "Adult ants that have a load of food with them right now. One load is 1 unit of food. If the ant dies, the load drops where it died, or joins the food heap it is on. If the field has no room for another heap, the load is lost. An ant that dies inside a dug nest drops its load on the field at the nest."),
      term("delivered", "Delivered", "Loads of food the colony’s ants have brought into the nest since this world started. It only goes up."),
      term("stored", "Stored", "Units of food in the nest now. Adults and larvae eat from it, and the queen lays faster when there is more."),
      term("nest-food", "Food in the nest", "When the ants dig, every unit of stored food is a seed in a cell of the nest, at most 8 to a cell. Ants walk each load down to a cell with room. When there is none they keep searching, and the colony has to dig."),
      term(
        "nest-circle",
        "Nest circle",
        "The circle on the field shows how far the nest tunnels reach. Its dark middle is the opening.",
      ),
      term("gen", "Gen (avg/max)", "Generation: the average of living adults, then the highest ever hatched. With one queen every ant is 0, so the page hides it. In the JavaScript stand-in workers breed, and it is shown once it is above 0."),
      term("tuning", "Colony A tuning (foragers, scent, brood)", "Three settings for colony A only: how many ants go out, how strong their scent is, and how much food the larvae get."),
      setting("outside"),
      setting("scent-strength"),
      setting("brood-food"),
    ],
  },
  {
    group: "Ant",
    terms: [
      term("ant-id", "Ant ID", "A number that tells one ant from another in this world."),
      term("colony-brain", "Colony / Brain", "Which colony the ant belongs to, and whether it decides by rules or by a neural network."),
      term("activity", "Activity", "Searching (out, looking for food), Carrying food (taking a load home) or Inside nest (at home, resting or at work)."),
      term("age-energy", "Age / Energy", "Age is how much of its own life span the ant has used: each lives 90 to 150 seconds. Energy at 100% lasts 60 seconds outside or 120 inside at the starting temperature; at 0% the ant dies."),
      term("gene", "Gene", "A number an ant is born with. It shapes what the ant can do."),
      term("genes", "What kind of ants are these?", "Genes are numbers an ant is born with. The first eight are traits from 0 to 1, listed below. Each bar holds about 9 in 10 of a colony’s ants. In the compiled engine the queen lays every egg, and the small mark is what she and her mate pass on before mutation."),
      setting("speed-gene"),
      setting("sense-distance"),
      setting("sense-angle"),
      setting("turn-rate"),
      setting("wander"),
      setting("scent-laid"),
      setting("scent-pull"),
      setting("trail-amount"),
      setting("weights"),
      setting("foreign-scent"),
    ],
  },
  {
    group: "World",
    terms: [
      setting("sim-speed"),
      setting("scent-fade"),
      setting("new-food"),
      setting("mutation"),
      setting("temperature"),
      setting("who-breeds"),
      setting("brush"),
      setting("digging"),
      setting("crew-hold"),
      setting("body-price"),
      setting("nurses"),
      setting("meal-price"),
      setting("hunger"),
      term("fed", "How fed a colony is", "The page goes by the part of a full meal a colony can give. Well fed: 95% or more. Meals are a little smaller: 75% to 95%. Short of food, ants are slowing down: 30% to 75%. Starving: under 30%."),
      setting("walking"),
      setting("food-places"),
      setting("scent-view"),
      setting("drawing"),
      setting("theme"),
      term("recording", "Recording", "The starting settings and every change you or the strategist made, each with its tick. Replay runs them again; a saved file can be loaded back, and a short run can be copied as a link."),
      term("hash", "Saved hash", "A number worked out from the whole state of the world. If a replay ends on the same one, it matches the recording."),
      setting("strategist"),
    ],
  },
  {
    group: "Brains",
    terms: [
      setting("rules"),
      setting("network"),
    ],
  },
  {
    group: "Tools",
    terms: [
      setting("food-tool"),
      setting("wall-tool"),
      setting("erase-tool"),
      setting("remove-ants-tool"),
      setting("wipe-scent-tool"),
      setting("nest-view"),
      setting("follow-ant"),
    ],
  },
  {
    group: "Arena",
    terms: [
      setting("setup"),
      setting("arena-world"),
      setting("rounds"),
      term("match", "Match", "Two entries’ colonies in one world, sharing the food, for a set number of ticks."),
      term("score", "Score", "A colony that is alive beats one that has died out. If both live, the one that delivered more food wins. A win is 1 point, a draw 0.5."),
      setting("match-length"),
      setting("ant-limit"),
      setting("world-settings"),
      setting("colony-link"),
      term("link", "Link to a match", "A web address that opens one match with its seed, length and setups."),
    ],
  },
  {
    group: "Technical",
    terms: [
      term("webgl", "WebGL2", "The browser’s way of drawing with the graphics chip. “software” means the processor is doing that work. “Canvas 2D” is the simpler fallback drawing."),
      term("fps", "fps", "Frames per second: how often the picture is redrawn. It is not the simulation speed. An iPhone in Low Power Mode stops at 30 frames a second."),
      term("webassembly", "WebAssembly", "The compact program format in which the simulation engine runs inside your browser."),
      term("blood", "Blood", "The young programming language the engine and ant brains are written in."),
    ],
  },
];

export const GLOSSARY_IDS = GLOSSARY.flatMap((g) => g.terms.map((t) => t.id));

/** A setting's "turn it up, turn it down" lines, folded so that the list stays short to scan. */
function effects(make, guide) {
  const lines = pageLines(guide);
  const fold = make("details", "", { className: "gloss-effects" });
  const changed = guide.up || guide.compared;
  fold.append(make("summary", changed ? `What changing ${guide.name} does` : `What to watch with ${guide.name}`));
  for (const [name, text] of lines) {
    const short = ["Range", "Applies to", "Outside the range", "How to set it", "First"].includes(name);
    const line = make("p", "", short ? { className: "gloss-fact" } : {});
    line.append(make("strong", name), make("span", text));
    fold.append(line);
  }
  const holder = make("dd", "");
  holder.append(fold);
  return holder;
}

/** Fill `root` with one <dl> per group: the first one open, the others folded under their names. */
export function renderGlossary(root) {
  const doc = root.ownerDocument;
  const make = (tag, text, props = {}) => Object.assign(doc.createElement(tag), { textContent: text, ...props });
  const how = make("details", "", { className: "gloss-effects gloss-how" });
  how.append(make("summary", "How the effects were measured"), make("p", HOW_MEASURED));
  root.append(how);
  GLOSSARY.forEach(({ group, terms }, index) => {
    const list = make("dl", "", { className: "glossary" });
    for (const { id, label, text } of terms) {
      const entry = make("div", "", { id: `term-${id}`, tabIndex: -1 });
      entry.append(make("dt", label), make("dd", text));
      for (const effect of GUIDE.filter((e) => e.term === id)) entry.append(effects(make, effect));
      list.append(entry);
    }
    if (index === 0) {
      root.append(make("h3", group), list);
      return;
    }
    const fold = make("details", "", { className: "gloss-group" });
    const summary = make("summary", "");
    summary.append(make("h3", group));
    fold.append(summary, list);
    root.append(fold);
  });
}
