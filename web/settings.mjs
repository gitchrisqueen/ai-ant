// Every setting of the simulation, in one list of plain data. It has no imports.
// The glossary, the AI setup rules (arena/options.js), docs/settings.md and settings.json all read it.
// What happens when a setting is turned up or down is not written here: settings-guide.js makes those
// sentences from the measured numbers in settings-measured.js.
//
// id     name of the entry in settings.json       term     its glossary entry on the page
// key    engine setting number (ant_set)          gene     gene number
// input  tool number (ant_input)                  brain    brain number
// link   names of the link values it covers       range    [lowest, highest]; null if there is none
// choices  the only values the engine accepts     outside  "cut" to the nearest end, or "refused"
// low, high  the two values that are measured     ai       its line in the rules for an AI assistant
// needs  id of the setting that must be on first  set      how to set it, if the page has no control
// controls  ids of the page's choices and buttons for it

// Five settings to try first. settings-guide.js gives their texts.
export const TRY_FIRST = Object.freeze(["new-food", "outside", "temperature", "speed-gene", "brood-food"]);

const WORLD = "The whole world";
const COLONY = "Each colony, on its own";
const BODY = "Each ant of a colony";
const ANY = "At any time";
const START = "Only before the first step";

const ONLY_PROGRAM = "The page has no control for it. Only a program that runs the simulation can set it.";
const SETUP_TEXT = "The Living Colony page has no slider for it. In the Arena, the setup text of a colony can hold it.";
const AI_TEXT = "The Living Colony page has no slider for it. In the Arena, the setup text or an AI answer can set it.";

export const SETTINGS = Object.freeze([
  {
    id: "scent-fade", term: "fading", name: "Scent fading", kind: "world", key: 1,
    range: [0, 1], start: 0.04, step: 0.01, outside: "cut", scope: WORLD, when: ANY, low: 0, high: 1,
    means: "How fast scent disappears, from 0 (never) to 1. At the starting 0.04 it halves in about 29 seconds.",
    watch: "Look at how long the trails stay on the field.",
    works: ["scent-strength", "new-food"],
    paper: { says: "Real ant trails also fade. In one real ant species they stay for 40 minutes or more.", doi: "10.1371/journal.pone.0044501" },
  },
  {
    id: "new-food", term: "new-food", name: "New food appearing", kind: "world", key: 2,
    range: [0, 1], start: 0.4, step: 0.01, outside: "cut", scope: WORLD, when: ANY, low: 0, high: 1,
    means: "How often a new heap appears, from 0 (never) to 1. No more appear while there are 16.",
    watch: "Look at the heaps on the field and the stored food.",
    works: ["scent-fade"],
  },
  {
    id: "mutation", term: "mutation", name: "Mutation rate", kind: "world", key: 3,
    range: [0, 1], start: 0.1, step: 0.01, outside: "cut", scope: WORLD, when: ANY, low: 0, high: 1,
    means: "How much chance changes the genes a daughter gets, from 0 (not at all) to 1.",
    watch: "Look at the gene chart. It shows the average of the colony.",
    works: ["who-breeds"],
  },
  {
    id: "temperature", term: "temperature", name: "Temperature", kind: "world", key: 4,
    range: [0, 1], start: 0.65, step: 0.01, outside: "cut", scope: WORLD, when: ANY, low: 0, high: 1,
    means: "From 0 to 1, starting at 0.65. Cold slows ants and young. Heat speeds ants a little and slows young. Egg laying does not change.",
    watch: "Look at how fast the ants walk and how many young there are.",
    works: ["speed-gene"],
    paper: { says: "Young of real ants also grow faster when it is warmer.", doi: "10.1673/031.010.9701" },
  },
  {
    id: "who-breeds", term: "parents", name: "Who breeds", kind: "world", key: 9,
    range: [2, 2], choices: [2], start: 2, step: 1, outside: "refused", scope: WORLD, when: START,
    set: "It cannot be changed.",
    means: "One queen in each colony lays every egg, and workers never breed. She is not one of the ants on the field. The JavaScript stand-in has no queen: there, workers breed. It is always 2, which means one queen.",
    watch: "There is nothing to change.",
    works: ["mutation"],
  },
  {
    id: "digging", term: "digging", name: "Digging", kind: "world", key: 21,
    range: [0, 3], choices: [0, 1, 2, 3], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    controls: ["nest-dig"],
    means: "Whether ants dig their own nest. 0 is off and 1 is on. The page starts new colonies with it on. "
      + "Matches and the measured runs have it off. 2 and 3 are only for tests.",
    watch: "Look for new tunnels in the nest view. Its button restarts with digging on or off.",
    works: ["crew-hold", "nest-view"],
  },
  {
    id: "crew-hold", term: "crew-hold", name: "Hold the crew", kind: "world", key: 22,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    set: ONLY_PROGRAM,
    means: "Only for tests. At 1, no ant ages or eats, and no egg is laid or hatches.",
    watch: "The number of ants stays the same.",
    works: ["digging"],
  },
  {
    id: "body-price", term: "body-price", name: "Price on bodies", kind: "world", key: 23,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    set: ONLY_PROGRAM,
    means: "At 1, a faster ant costs more food to raise. So do far senses and strong scent. A colony starts with fewer ants if its ants are costly. It is off at 0.",
    watch: "Look at the number of ants and the food brought home.",
    works: ["speed-gene", "sense-distance", "scent-strength"],
  },
  {
    id: "nurses", term: "nurses", name: "Nurses", kind: "world", key: 24,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    set: ONLY_PROGRAM,
    means: "At 1, young ants need resting ants to care for them. Five resting ants can care for two larvae. Food fed to brood then does nothing. It is off at 0.",
    watch: "Look at the brood numbers and the number of ants.",
    works: ["outside", "brood-food"],
  },
  {
    id: "meal-price", term: "meal-price", name: "Price on energy", kind: "world", key: 25,
    range: [0.25, 1], start: 0.25, step: 0.01, outside: "refused", scope: WORLD, when: START, low: 0.25, high: 1,
    set: ONLY_PROGRAM,
    means: "How much stored food an adult ant eats to go from no energy to 100%. It starts at 0.25. At 1, the same energy costs four times as much food. The page starts new colonies at 1.",
    watch: "Look at the stored food and the number of ants.",
    works: ["outside", "new-food"],
  },
  {
    id: "walking", term: "walking", name: "Walking in and out", kind: "world", key: 31,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    needs: "digging", controls: ["nest-dig"],
    means: "At 1, ants walk into the nest and out of it, and do not jump. A load counts only when it is carried inside. It is off at 0. The page starts new colonies with it on.",
    watch: "Look at the ants at the nest door.",
    works: ["digging", "food-places"],
  },
  {
    id: "food-places", term: "food-places", name: "Places for food", kind: "world", key: 32,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    needs: "walking", controls: ["nest-dig"],
    means: "At 1, stored food lies in places inside the nest. An ant with a load must walk to a place with room. It is off at 0. The page starts new colonies with it on.",
    watch: "Look at the food in the nest view.",
    works: ["walking", "digging"],
  },
  {
    id: "food-falls", term: "food-falls", name: "Food falls", kind: "world", key: 50,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START,
    needs: "food-places", controls: ["check-falls"],
    means: "At 1, food in the nest falls until it lies on something. It is off at 0. "
      + "The page starts new colonies with it on.",
    watch: "Look at the food in the nest view.",
    works: ["food-places", "rain-every"],
  },
  {
    id: "rain-every", term: "rain-every", name: "Rain by itself", kind: "world", key: 51,
    range: [0, 3600], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-rain"],
    means: "The number of seconds from one shower to the next. At 0 no shower comes by itself. "
      + "The page starts new colonies with 240. The numbers of the rain are our choice, not a measurement. "
      + "The brood has no place in the nest yet. So it suffers by how much of the nest is under water.",
    watch: "Look at the shower on the field, and at the water in the nest view.",
    works: ["rain"],
  },
  {
    id: "spider-fight", term: "spider-fight", name: "Ants may fight", kind: "world", key: 13,
    range: [0, 1], choices: [0, 1], start: 1, step: 1, outside: "refused", scope: WORLD, when: START,
    set: "The page has no control for it. A recording can hold it, at its first step.",
    means: "At 1, a bold ant that senses a spider bites it. At 0, every ant that senses a spider runs.",
    watch: "Look at what ants do near a spider.",
    works: ["spider"],
  },
  {
    id: "spider-sense", term: "spider-sense", name: "How far a spider senses", kind: "world", key: 34,
    range: [10, 300], start: 70, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["slider-key-34"],
    means: "How far away a spider senses an ant and goes for it, in field units. The field is 1024 by 640. "
      + "An ant senses a spider from 24 units away. This setting does not change that.",
    watch: "Look at how soon a spider turns towards the ants.",
    works: ["spider", "spider-first"],
  },
  {
    id: "spider-first", term: "spider-first", name: "First spider on its own", kind: "world", key: 35,
    range: [0, 3600], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-visits", "slider-key-35"],
    means: "The number of seconds before a spider comes on its own, at the edge of the field. "
      + "It is a whole number. At 0, none comes. It counts from when it is set."
      + " Living Colony starts with 180.",
    watch: "Read the text on the field when the time is up.",
    works: ["spider", "spider-every"],
  },
  {
    id: "spider-every", term: "spider-every", name: "Time to the next spider", kind: "world", key: 36,
    range: [0, 3600], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["slider-key-36"],
    means: "The number of seconds from one spider that comes on its own to the next. "
      + "It is a whole number. At 0, only the first comes."
      + " Living Colony starts with 240.",
    watch: "Count how often a spider comes.",
    works: ["spider-first", "spider"],
  },
  {
    id: "hunger", term: "hunger", name: "Slow with little energy", kind: "world", key: 37,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START,
    set: ONLY_PROGRAM,
    means: "At 1, when there is little stored food, each ant eats less. An ant with little energy is less fast at walking and digging. It is off at 0. The page starts new colonies with it on.",
    watch: "Look at what the page shows about how fed each colony is. There are four in all.",
    works: ["meal-price", "new-food"],
  },
  {
    id: "harvests", term: "harvests", name: "Two harvests", kind: "world", key: 38,
    range: [0, 3], choices: [0, 1, 2, 3], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-harvest", "btn-harvest-swap"],
    means: "At 0, there is one food. At 1 or 2, there are two kinds of food and one of them makes ants ill. "
      + "A harmful meal fills less and shortens the ant's life. At 3, there are two kinds and neither harms. "
      + "The page chooses 1 or 2 and does not tell you which. "
      + "A change works at once. Half of the stored food then counts as the other food.",
    watch: "The page shows if a colony is ill. See how long its ants live and how large it stays.",
    works: ["meal-price"],
  },
  {
    id: "war", term: "war", name: "Colonies at war", kind: "world", key: 40,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-war"],
    means: "At 1, ants of the two colonies that meet fight or run, by how bold they are. Two bites kill an "
      + "ant. After one, the ant cannot fight or carry: it leaves its load, goes home slowly and gets well there. "
      + "An ant searching inside the other nest can carry food away from it. "
      + "With one colony this does nothing. At 0, they all get well. Nests from the same first nest never fight.",
    watch: "Look at ants of the two colonies when they meet. See Fight deaths for each colony.",
    works: ["outside"],
    known: "Not measured: the measured runs have one colony, and war needs two.",
  },
  {
    id: "founding", term: "founding", name: "A strong nest starts a new nest", kind: "world", key: 45,
    range: [0, 2], choices: [0, 2], start: 0, step: 2, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-founding"],
    means: "At 2, a nest with 300 adults and 150 food can get a new queen. She goes out with one of every five ants "
      + "and starts a new nest. There can be 8 nests. At 0, no new nest starts, and the nests there stay.",
    watch: "Look for ants that follow a queen.",
    works: ["start-ants", "new-food"],
  },
  {
    id: "caterpillar-every", term: "caterpillar-every", name: "Time between caterpillars", kind: "world", key: 49,
    range: [0, 3600], start: 0, step: 1, outside: "refused", scope: WORLD, when: ANY,
    controls: ["check-caterpillars", "slider-key-49"],
    means: "The number of seconds from one caterpillar that comes on its own to the next. "
      + "It is a whole number. At 0, none comes. Living Colony starts with 180.",
    watch: "Count how often a caterpillar comes.",
    works: ["caterpillar", "new-food"],
  },
  {
    id: "outside", term: "outside", name: "Share outside nest", kind: "colony", key: 5,
    range: [0, 1], start: 0.35, step: 0.01, outside: "cut", scope: COLONY, when: ANY, low: 0, high: 1,
    means: "The share of living adults the colony tries to keep out looking for food, from 0 to 1. A tired ant rests only when it happens to reach the nest.",
    watch: "Count the ants on the field and the food brought home.",
    works: ["scent-fade", "start-ants"],
    paper: { says: "In one real ant species, many ants in the nest do nothing.", doi: "10.1371/journal.pone.0184074" },
    ai: { name: "foragers", group: "start", text: "Share of the adults the colony tries to keep outside, looking for food." },
  },
  {
    id: "scent-strength", term: "scent-strength", name: "Scent strength", kind: "colony", key: 6,
    range: [0, 2], start: 1, step: 0.01, outside: "cut", scope: COLONY, when: ANY, low: 0, high: 2,
    means: "Multiplies how much scent the ants of a colony lay, from 0 (none) to 2 (double).",
    watch: "Look at how bright the trails are.",
    works: ["scent-fade", "scent-laid", "trail-amount"],
    ai: { name: "scent", group: "start", text: "Colony-wide multiplier for scent laid." },
  },
  {
    id: "brood-food", term: "brood-food", name: "Food fed to brood", kind: "colony", key: 7,
    range: [0, 1], start: 0.5, step: 0.01, outside: "cut", scope: COLONY, when: ANY, low: 0, high: 1,
    means: "From 0 to 1. At 0.5 or more larvae eat at full speed, below that more slowly, and at 0 they starve.",
    watch: "Look at the brood numbers and the number of ants.",
    works: ["new-food"],
    ai: { name: "brood", group: "start", text: "How fast the young are fed; 0.5 or more is full speed, 0 starves them all." },
  },
  {
    id: "start-ants", term: "start-ants", name: "Ants at the start", kind: "start", key: 8, link: ["startingAdults"],
    range: [1, 10000], start: 100, step: 1, outside: "refused", scope: COLONY, when: START, low: 10, high: 1000,
    set: "The page has no control for it. A recording or a link can carry it.",
    means: "How many adult ants each colony has at the start. The most ants allowed also limits it.",
    watch: "Look at the number of ants in the first minute.",
    works: ["ant-limit", "outside"],
  },
  {
    id: "seed", term: "seed", name: "Seed", kind: "start", link: ["seed"],
    range: [1, 4294967295], start: 1155, step: 1, outside: "refused", scope: WORLD, when: START,
    means: "A whole number from 1 to 4294967295 that sets all the world’s chance. The same seed, settings and actions give the same run.",
    watch: "Change the seed to see if a result happens again.",
    works: [],
  },
  {
    id: "colonies", term: "colonies", name: "Number of colonies", kind: "start",
    range: [1, 2], choices: [1, 2], start: 2, step: 1, outside: "refused", scope: WORLD, when: START,
    controls: ["btn-col-1", "btn-col-2"],
    means: "One colony or two in the same world. Two colonies share the food.",
    watch: "With two, compare the food each colony brings home.",
    works: ["new-food"],
  },
  {
    id: "strategist", term: "strategist", name: "Strategist (Colony A)", kind: "colony",
    range: null, start: null, scope: "Colony A", when: ANY, controls: ["off", "scripted"],
    means: "An optional demonstration that changes colony A’s three settings about every 5 seconds. Off does nothing. Scripted follows fixed rules and does not play better than fixed settings.",
    watch: "Look at the three colony sliders when it is on.",
    works: ["outside", "scent-strength", "brood-food"],
  },
  {
    id: "speed-gene", term: "speed-gene", name: "Speed", kind: "trait", gene: 0,
    range: [0, 1], start: 0.6, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: "The Living Colony page has no slider for it. The Arena has one for each colony.",
    means: "A gene for how fast the ant can walk. Walking faster costs no energy. With a price on bodies, a faster ant costs more food to raise.",
    watch: "Look at how fast ants cross the field.",
    works: ["temperature"],
    ai: { name: "speed", group: "body", text: "Top walking speed, from 0.55 to 2.3 units per tick." },
  },
  {
    id: "sense-distance", term: "sense-distance", name: "Sensing distance", kind: "trait", gene: 1,
    range: [0, 1], start: 0.55, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how far ahead the ant smells scent. It also changes how far it sees food.",
    watch: "Look at how soon ants turn toward a heap.",
    works: ["sense-angle"],
    ai: { name: "sense_distance", group: "body", text: "How far ahead an ant smells scent (8 to 30 units); it also sees food all round, at 24 to 57 units." },
  },
  {
    id: "sense-angle", term: "sense-angle", name: "Sensing angle", kind: "trait", gene: 2,
    range: [0, 1], start: 0.5, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how widely to each side the ant smells scent.",
    watch: "Look at how well ants stay on a bend in a trail.",
    works: ["sense-distance", "turn-rate"],
    ai: { name: "sense_angle", group: "body", text: "Angle between straight ahead and each side feeler, from 20 to 70 degrees." },
  },
  {
    id: "turn-rate", term: "turn-rate", name: "Turn rate", kind: "trait", gene: 3,
    range: [0, 1], start: 0.55, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how sharply the ant can turn. The ant also needs time to turn at the edge of the map and at a wall.",
    watch: "Look for ants that walk in wide loops or circles.",
    works: ["speed-gene"],
    ai: { name: "turn", group: "body", text: "Sharpest turn in one tick, from 3 to 17 degrees." },
  },
  {
    id: "wander", term: "wander", name: "Wander", kind: "trait", gene: 4,
    range: [0, 1], start: 0.25, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how much the direction of the ant drifts at random.",
    watch: "Look at how straight the ants walk.",
    works: ["scent-pull"],
    ai: { name: "wander", group: "body", text: "Random turning in each tick, from 2 to 14 degrees to either side." },
  },
  {
    id: "scent-laid", term: "scent-laid", name: "Scent laid", kind: "trait", gene: 5,
    range: [0, 1], start: 0.65, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how strong a trail the ant can leave. At 0 it leaves none.",
    watch: "Look at how bright the trails are.",
    works: ["scent-strength", "trail-amount"],
    ai: { name: "scent_laid", group: "body", text: "Strength of the scent an ant lays; 0 lays none." },
  },
  {
    id: "scent-pull", term: "scent-pull", name: "Pull toward scent", kind: "trait", gene: 6,
    range: [0, 1], start: 0.7, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how strongly a rules ant steers along a trail. Neural network ants do not use it.",
    watch: "Look at how closely ants follow a trail.",
    works: ["wander"],
    ai: { name: "scent_pull", group: "body", text: "How hard an ant turns toward the side that smells stronger." },
  },
  {
    id: "trail-amount", term: "trail-amount", name: "Trail amount", kind: "trait", gene: 7,
    range: [0, 1], start: 0.75, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    set: AI_TEXT,
    means: "A gene for how much of its trail a rules ant chooses to leave. Neural network ants do not use it.",
    watch: "Look at how bright the trails are.",
    works: ["scent-laid", "scent-strength"],
    ai: { name: "trail", group: "body", text: "How much scent an ant chooses to lay; 0 lays none." },
  },
  {
    id: "weights", term: "weights", name: "Network weights (59 genes)", kind: "trait", genes: [8, 66],
    range: [-4, 4], start: null, step: 0.01, outside: "cut", scope: BODY, when: START,
    set: SETUP_TEXT,
    means: "The numbers inside a neural network brain, each from -4 to 4. Each has its own starting value. “mean |w|” and “max |w|” are their average and largest size, ignoring the sign.",
    watch: "Click an ant to see the average and largest size.",
    works: ["network"],
  },
  {
    id: "foreign-scent", term: "foreign-scent", name: "Reaction to foreign scent", kind: "trait", gene: 67,
    range: [-1, 1], start: 0, exact: true, step: 0.01, outside: "cut", scope: BODY, when: START,
    set: SETUP_TEXT,
    means: "A gene for what a searching ant does at the other colony’s food scent. Below 0 it turns away. Above 0 it turns towards it. At 0 it ignores it. Every ant here is born with 0.",
    watch: "With two colonies, look at where their trails meet.",
    works: ["colonies"],
    known: "In 30 of 40 test matches, the colony that turned away brought home less food than its neighbour. "
      + "Source: https://github.com/gitchrisqueen/ai-ant/blob/main/docs/foreign-scent.md",
  },
  {
    id: "rules", term: "rules", name: "Rules", kind: "brain", brain: 0,
    range: null, start: null, scope: COLONY, when: START,
    controls: ["select-brain-0", "select-brain-1"],
    means: "A brain of written instructions, adjusted by the trait genes of the ant. Colony A starts with it.",
    watch: "Look at how the ants follow trails.",
    works: ["scent-pull", "trail-amount"],
  },
  {
    id: "network", term: "network", name: "Neural network", kind: "brain", brain: 1,
    range: null, start: null, scope: COLONY, when: START,
    controls: ["select-brain-0", "select-brain-1"],
    means: "A brain of 10 inputs, 4 middle units and 3 outputs. Its numbers are genes, so they are inherited, and mutation can change them. Colony B starts with it.",
    watch: "Compare its food brought home with a rules colony.",
    works: ["weights"],
  },
  {
    id: "food-tool", term: "food-tool", name: "Add food", kind: "tool", input: 1,
    range: [1, 65536], start: 96, step: 1, outside: "refused-below-cut-above", scope: WORLD, when: ANY,
    controls: ["food"],
    means: "Puts a heap of food where you click. The value is the number of food units. "
      + "The field holds at most 256 food heaps.",
    watch: "Look for ants that find the new heap.",
    works: ["brush"],
  },
  {
    id: "wall-tool", term: "wall-tool", name: "Add wall", kind: "tool", input: 2,
    range: [4, 200], start: 24, step: 1, outside: "cut", scope: WORLD, when: ANY,
    controls: ["wall"],
    means: "Puts a round piece of wall where you click. The value is its reach from the middle. A wall over a nest is refused. The field holds at most 256 walls.",
    watch: "Look for ants that go round it.",
    works: ["brush"],
  },
  {
    id: "erase-tool", term: "erase-tool", name: "Erase", kind: "tool", input: 3,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    controls: ["erase"],
    means: "Removes walls and food near your click. Nests stay. The value is how far it reaches.",
    watch: "Look at what is gone.",
    works: ["brush"],
  },
  {
    id: "remove-ants-tool", term: "remove-ants-tool", name: "Remove ants", kind: "tool", input: 4,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    controls: ["remove-ants"],
    means: "Removes the ants near your click. They count as deaths. The value is how far it reaches.",
    watch: "Look at the number of ants.",
    works: ["brush"],
  },
  {
    id: "wipe-scent-tool", term: "wipe-scent-tool", name: "Wipe scent", kind: "tool", input: 5,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    controls: ["wipe-scent"],
    means: "Removes scent near your click, for both colonies. The value is how far it reaches. "
      + "Ants that lay scent put the trail back, often within seconds. "
      + "Ants also know the way home without scent.",
    watch: "Look for the trail as ants walk home.",
    known: "In a separate test, one full wipe cost 4 to 5 in 100 of the food of the next minute. "
      + "Source: https://github.com/gitchrisqueen/ai-ant/issues/74",
    works: ["brush", "scent-fade"],
  },
  {
    id: "spider", term: "spider", name: "Spider", kind: "tool", input: 6,
    range: null, above: 0, start: null, scope: WORLD, when: ANY,
    controls: ["spider"],
    means: "A hunter of ants. An ant that senses one runs, or fights if it is bold enough. Ants are bolder with others of their colony near, and near home. Enough ants kill it. Its numbers are choices of the model.",
    watch: "Look at what the ants do near it, and read the text on the field.",
    works: ["spider-fight", "walking"],
  },
  {
    id: "beetle", term: "beetle", name: "Beetle", kind: "tool", input: 10,
    range: null, above: 0, start: null, scope: WORLD, when: ANY,
    controls: ["beetle"],
    means: "It comes to a nest with 100 or more adult ants and eats brood. Bold ants hold it: each one slows it, "
      + "and with 8 of them on it, it cannot eat. It bites the ants that hold it. "
      + "Its numbers are choices of the model.",
    watch: "Look at the nest it goes to, and read the text on the field.",
    works: ["spider-fight", "walking"],
  },
  {
    id: "caterpillar", term: "caterpillar", name: "Caterpillar", kind: "tool", input: 11,
    range: null, above: 0, start: null, scope: WORLD, when: ANY,
    controls: ["caterpillar"],
    means: "It walks over the field, eats food and grows longer. Ants walk around it. After 2 minutes it dies. "
      + "Its body holds the food it ate, and ants can carry that food home. At most 4 are alive. "
      + "Its numbers are choices of the model.",
    watch: "Look at ants walking around it, and taking food from its body after it dies.",
    works: ["caterpillar-every", "new-food"],
  },
  {
    id: "rain", term: "rain", name: "Rain", kind: "tool", input: 12,
    range: null, above: 0, start: null, scope: WORLD, when: ANY,
    controls: ["rain"],
    means: "A shower falls where you click. Drops can kill ants outside. Water can run into a nest. "
      + "It can drown ants, spoil food and take brood. It is refused while another shower falls. "
      + "The numbers of the rain are our choice.",
    watch: "Look at the field, the nest view and the counts of the colony.",
    works: ["rain-every", "walking"],
  },
  {
    id: "brush", term: "brush", name: "Brush size / food amount", kind: "tool",
    range: [8, 80], start: 24, step: 2, outside: "cut", scope: "Your tools", when: ANY,
    means: "The reach of the wall and erasing tools, in field units. The field is 1024 by 640. A food click adds four times this number.",
    watch: "Look at the circle under your pointer.",
    works: ["food-tool", "wall-tool", "erase-tool"],
  },
  {
    id: "arena-world", term: "arena-world", name: "Arena worlds", kind: "arena",
    range: null, start: null, scope: "One Arena match", when: START, controls: ["arena-world"],
    means: "Four fixed places for a match: Meadow, Far side, Two routes, and Feast and famine. Each has its own food. Two routes also has walls.",
    watch: "Play the same two colonies in another world.",
    works: ["rounds", "seed"],
  },
  {
    id: "rounds", term: "rounds", name: "Four rounds", kind: "arena",
    range: null, start: null, scope: "One Arena match", when: START, controls: ["btn-arena-rounds", "btn-arena-all"],
    means: "Plays A against B, then B against A, then each colony alone. Only the first two rounds decide the winner.",
    watch: "Compare what each colony did alone and against the other.",
    works: ["arena-world"],
  },
  {
    id: "match-length", term: "ticks", name: "Ticks", kind: "link", link: ["ticks"],
    range: [1, 108000], start: 7200, step: 1, outside: "refused", scope: "One Arena match", when: START,
    means: "How long a match lasts. 7200 ticks are four simulated minutes. The Arena box takes 300 to 36000.",
    watch: "A longer match can end with another winner.",
    works: ["seed"],
  },
  {
    id: "ant-limit", term: "ant-limit", name: "Most ants", kind: "link", link: ["maxAnts"],
    range: [2, 20000], start: 5000, step: 1, outside: "refused", scope: "One Arena match", when: START,
    set: "The page has no control for it. A link to a match can carry it.",
    means: "The most ants a match can hold, adults and young of both colonies together. The colony tab uses 20000.",
    watch: "A colony stops growing when the world is full.",
    works: ["start-ants"],
  },
  {
    id: "world-settings", term: "world-settings", name: "World settings in a link", kind: "link", link: ["worldSettings"],
    range: null, start: null, scope: WORLD, when: START,
    set: "The page has no control for this group. A link to a match carries it.",
    means: "A link can carry scent fading, new food, mutation rate, temperature and who breeds.",
    watch: "Both colonies of a match get the same world settings.",
    works: ["scent-fade", "new-food", "mutation", "temperature", "who-breeds"],
  },
  {
    id: "setup", term: "entry", name: "Entry", kind: "link",
    link: ["a", "b", "format", "name", "author", "brain", "genes", "settings", "notes"],
    range: null, start: null, scope: COLONY, when: START,
    controls: ["arena-select-a", "arena-select-b"],
    means: "A small JSON file describing a colony: a name, an author, its brain, and optionally its genes and settings. It holds data only, no code. A link to a match carries one setup for each colony.",
    watch: "Read the setup text of each colony before a match.",
    works: ["rules", "network"],
  },
  {
    id: "nest-view", term: "nest-view", name: "Nest view", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY,
    controls: ["btn-nest-view"],
    means: "Shows the inside of one nest. When the ants dig, plus and minus zoom in. Fit shows the whole nest.",
    watch: "Look for the queen, the food and the young.",
    works: ["digging", "follow-ant"],
  },
  {
    id: "follow-ant", term: "follow-ant", name: "Follow ant", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY,
    controls: ["btn-follow"],
    means: "Keeps the inspected ant in view once you zoom in. Stop following lets go. Moving the view by hand also lets go.",
    watch: "Look at where the ant goes and what it does there.",
    works: ["nest-view"],
  },
  {
    id: "colony-link", term: "colony-link", name: "Link to a colony", kind: "link",
    colonyLink: ["format", "start", "commands", "endTick", "hash", "build"],
    range: null, start: null, scope: WORLD, when: ANY, controls: ["btn-copy-link"],
    means: "A web address that holds a colony, with its starting settings and your changes. Opening it runs the colony again. Only a short run fits.",
    watch: "Open the link and compare the two runs.",
    works: ["seed"],
  },
  {
    id: "scent-view", term: "scent-view", name: "Scent on screen", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY, controls: ["select-scent-view"],
    means: "Shows food scent, home scent, both or neither. The ants behave the same.",
    watch: "Look at the trails.",
    works: ["scent-fade"],
  },
  {
    id: "sim-speed", term: "speed", name: "1× / 4× / 16×", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY, controls: ["1", "4", "16"],
    means: "Simulation speed: how many times faster than normal time. A slow device may not keep up.",
    watch: "Look at the clock.",
    works: ["drawing"],
  },
  {
    id: "drawing", term: "drawing", name: "Drawing", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY, controls: ["select-drawing"],
    means: "Full or Light. Light draws less detail. Try it if the page feels slow. The ants behave the same.",
    watch: "Look at how smooth the picture is.",
    works: ["sim-speed"],
  },
  {
    id: "theme", term: "theme", name: "Light or dark", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY, controls: ["btn-theme"],
    means: "Switches the page between light and dark colours.",
    watch: "Look at the page.",
    works: ["drawing"],
  },
].map(Object.freeze));
