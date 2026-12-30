// The words the simulation page uses, in one place. A label here is exactly as the page shows it.
// Every fact comes from core/*.blood, docs/contract.md, arena/index.js or web/app.js.

const term = (id, label, text) => ({ id, label, text });

export const GLOSSARY = [
  {
    group: "Start here",
    terms: [
      term("colony", "Colony A / Colony B", "Two ant families in one world, each with its own nest and scent trails. They share the food."),
      term("scent", "Scent trails", "Smells ants leave on the ground, like real pheromone. Searching ants lay home scent and carrying ants lay food scent. Ants follow only their own colony’s."),
      term("queen", "Queen", "Each colony has one queen, and she lays every egg. Workers never breed. She is not one of the ants on the field."),
      term("brood", "Brood (E/L/P)", "Young ants as eggs, larvae and pupae. At the starting temperature they last 10, 18 and 12 seconds. A larva needs 1 unit of food, and dies after 60 seconds with none."),
      term("spider", "Spider", "A predator the engine can release; this page has no tool for it yet. An ant that senses one runs, or fights if it is bold enough: ants are bolder with nestmates near and near home. Enough ants kill it. Its numbers are choices of the model."),
      term("seed", "Seed", "A whole number from 1 to 4294967295 that sets all the world’s chance. The same seed, settings and actions give the same run."),
      term("tick", "tick", "One step of the simulation. 30 ticks are one simulated second. The clock beside it shows minutes and seconds."),
    ],
  },
  {
    group: "Colony",
    terms: [
      term("ants", "Ants", "Adult ants alive in the colony now, inside the nest or out. Eggs, larvae and pupae are not counted. A colony with no ants and no eggs, larvae or pupae has died out. When none is left, the simulation stops."),
      term("carrying", "Carrying", "Adult ants that have a load of food with them right now. One load is 1 unit of food. If the ant dies, the load drops where it died, or joins the food heap it is on. If the field has no room for another heap, the load is lost."),
      term("delivered", "Delivered", "Loads of food the colony’s ants have brought into the nest since this world started. It only goes up."),
      term("stored", "Stored", "Units of food in the nest now. Adults and larvae eat from it, and the queen lays faster when there is more."),
      term("nest-food", "Food in the nest", "When the ants dig, every unit of stored food is a seed in a cell of the nest, at most 8 to a cell. Ants walk each load down to a cell with room. When there is none they keep searching, and the colony has to dig."),
      term("gen", "Gen (avg/max)", "Generation: the average of living adults, then the highest ever hatched. With one queen every ant is 0, so the page hides it. In the JavaScript stand-in workers breed, and it is shown once it is above 0."),
      term("tuning", "Colony A tuning (foragers, scent, brood)", "Three settings for colony A only: how many ants go out, how strong their scent is, and how much food the larvae get."),
      term("outside", "Share outside nest", "The share of living adults the colony tries to keep out looking for food, from 0 to 1. Tired ants still go home."),
      term("scent-strength", "Scent strength", "Multiplies how much scent colony A’s ants lay, from 0 (none) to 2 (double)."),
      term("brood-food", "Food fed to brood", "From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve."),
    ],
  },
  {
    group: "Ant",
    terms: [
      term("ant-id", "Ant ID", "A number that tells one ant from another in this world."),
      term("colony-brain", "Colony / Brain", "Which colony the ant belongs to, and whether it decides by rules or by a neural network."),
      term("activity", "Activity", "Searching (out, looking for food), Carrying food (taking a load home) or Inside nest (at home, resting or at work)."),
      term("age-energy", "Age / Energy", "Age is how much of its own life span the ant has used: each lives 90 to 150 seconds. Energy at 100% lasts 60 seconds outside or 120 inside at the starting temperature; at 0% the ant dies."),
      term("genes", "What kind of ants are these?", "Genes are numbers an ant is born with. The first eight are traits from 0 to 1, listed below. Each bar holds about 9 in 10 of a colony’s ants. In the compiled engine the queen lays every egg, and the small mark is what she and her mate pass on before mutation."),
      term("speed-gene", "Speed", "A gene: how fast the ant can walk."),
      term("sense-distance", "Sensing distance", "A gene: how far ahead the ant senses."),
      term("sense-angle", "Sensing angle", "A gene: how widely to each side the ant senses."),
      term("turn-rate", "Turn rate", "A gene: how sharply the ant can turn. The ant also needs time to turn at the edge of the map and at a wall."),
      term("wander", "Wander", "A gene: how much the ant’s heading drifts at random."),
      term("scent-laid", "Scent laid", "A gene: how strong a trail the ant can leave."),
      term("scent-pull", "Pull toward scent", "A gene: how strongly a rules ant steers along a trail. Neural network ants do not use it."),
      term("trail-amount", "Trail amount", "A gene: how much of its trail a rules ant chooses to leave. Neural network ants do not use it."),
      term("foreign-scent", "Reaction to foreign scent", "A gene: whether a searching ant turns away from the other colony’s food scent (below 0), ignores it (0) or turns towards it (above 0). Every ant here is born with 0."),
      term("weights", "Network weights (59 genes)", "The numbers inside a neural network brain, each from -4 to 4. “mean |w|” and “max |w|” are their average and largest size, ignoring the sign."),
    ],
  },
  {
    group: "World",
    terms: [
      term("speed", "1× / 4× / 16×", "Simulation speed: how many times faster than normal time. A slow device may not keep up."),
      term("fading", "Scent fading", "How fast scent disappears, from 0 (never) to 1. At the starting 0.04 it halves in about 29 seconds."),
      term("new-food", "New food appearing", "How often a new heap appears, from 0 (never) to 1. No more appear while there are 16."),
      term("mutation", "Mutation rate", "How much chance changes the genes a daughter gets, from 0 (not at all) to 1."),
      term("temperature", "Temperature", "From 0 to 1, starting at 0.65. Cold slows ants and young. Heat speeds ants a little and slows young. Egg laying does not change."),
      term("parents", "Who breeds", "One queen in each colony lays every egg, and workers never breed. She is not one of the ants on the field. The JavaScript stand-in has no queen: there, workers breed."),
      term("brush", "Brush size / food amount", "The reach of the wall and erasing tools in world units (the field is 1024 by 640). A food click adds four times this number."),
      term("recording", "Recording", "The starting settings and every change you or the strategist made, each with its tick. Replay runs them again; a saved file can be loaded back."),
      term("hash", "Saved hash", "A number worked out from the whole state of the world. If a replay ends on the same one, it matches the recording."),
      term("strategist", "Strategist (Colony A)", "An optional demonstration that changes colony A’s three settings about every 5 seconds. Off does nothing; Scripted follows fixed rules and does not play better than fixed settings."),
    ],
  },
  {
    group: "Brains",
    terms: [
      term("rules", "Rules", "A brain of hand-written instructions, adjusted by the ant’s trait genes."),
      term("network", "Neural network", "A brain of 10 inputs, 4 middle units and 3 outputs. Its numbers are genes, so they are inherited and can mutate."),
    ],
  },
  {
    group: "Arena",
    terms: [
      term("entry", "Entry", "A small JSON file describing a colony: a name, an author, its brain, and optionally its genes and settings. It holds data only, no code."),
      term("match", "Match", "Two entries’ colonies in one world, sharing the food, for a set number of ticks."),
      term("score", "Score", "A colony that is alive beats one that has died out. If both live, the one that delivered more food wins. A win is 1 point, a draw 0.5."),
      term("ticks", "Ticks", "How long a match lasts, from 300 to 36000 ticks. 3600 ticks are two simulated minutes."),
    ],
  },
  {
    group: "Technical",
    terms: [
      term("webgl", "WebGL2", "The browser’s way of drawing with the graphics chip. “software” means the processor is doing that work. “Canvas 2D” is the simpler fallback drawing."),
      term("fps", "fps", "Frames per second: how often the picture is redrawn. It is not the simulation speed."),
      term("webassembly", "WebAssembly", "The compact program format in which the simulation engine runs inside your browser."),
      term("blood", "Blood", "The young programming language the engine and ant brains are written in."),
    ],
  },
];

export const GLOSSARY_IDS = GLOSSARY.flatMap((g) => g.terms.map((t) => t.id));

/** Fill `root` with one <dl> per group: the first one open, the others folded under their names. */
export function renderGlossary(root) {
  const doc = root.ownerDocument;
  const make = (tag, text, props = {}) => Object.assign(doc.createElement(tag), { textContent: text, ...props });
  GLOSSARY.forEach(({ group, terms }, index) => {
    const list = make("dl", "", { className: "glossary" });
    for (const { id, label, text } of terms) {
      const entry = make("div", "", { id: `term-${id}`, tabIndex: -1 });
      entry.append(make("dt", label), make("dd", text));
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
