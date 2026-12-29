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

// Five settings to try first. settings-guide.js gives their texts.
export const TRY_FIRST = Object.freeze(["new-food", "outside", "temperature", "speed-gene", "brood-food"]);

const WORLD = "The whole world";
const COLONY = "Each colony, on its own";
const BODY = "Each ant of a colony";
const ANY = "At any time";
const START = "Only before the first step";

export const SETTINGS = Object.freeze([
  {
    id: "scent-fade", term: "fading", name: "Scent fading", kind: "world", key: 1,
    range: [0, 1], start: 0.04, step: 0.01, outside: "cut", scope: WORLD, when: ANY, low: 0, high: 1,
    means: "How fast scent disappears, from 0 (never) to 1. At the starting 0.04 it halves in about 29 seconds.",
    watch: "Look at how long the trails stay on the field.",
    works: ["scent-strength", "new-food"],
    paper: { says: "Real ant trails also fade, over about half an hour.", doi: "10.1371/journal.pone.0044501" },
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
    means: "One queen in each colony lays every egg, and workers never breed. It is always 2, which means one queen.",
    watch: "There is nothing to change.",
    works: ["mutation"],
  },
  {
    id: "digging", term: "digging", name: "Digging", kind: "world", key: 21,
    range: [0, 3], choices: [0, 1, 2, 3], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    means: "Whether ants dig their own nest. 0 is off and 1 is on. The page starts new colonies with it on. "
      + "Matches and the measured runs have it off. 2 and 3 are only for tests.",
    watch: "Look for new tunnels in the nest view. Its button restarts with digging on or off.",
    works: ["crew-hold", "nest-view"],
  },
  {
    id: "crew-hold", term: "crew-hold", name: "Hold the crew", kind: "world", key: 22,
    range: [0, 1], choices: [0, 1], start: 0, step: 1, outside: "refused", scope: WORLD, when: START, low: 0, high: 1,
    means: "Only for tests. At 1, no ant ages or eats, and no egg is laid or hatches.",
    watch: "The number of ants stays the same.",
    works: ["digging"],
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
    means: "How many adult ants each colony has at the start. The most ants allowed also limits it.",
    watch: "Look at the number of ants in the first minute.",
    works: ["ant-limit", "outside"],
  },
  {
    id: "seed", term: "seed", name: "Seed", kind: "start", link: ["seed"],
    range: [1, 4294967295], start: 1155, step: 1, outside: "refused", scope: WORLD, when: START,
    means: "A whole number that sets all the chance in the world. The same seed, settings and actions give the same run.",
    watch: "Change the seed to see if a result happens again.",
    works: [],
  },
  {
    id: "colonies", term: "colonies", name: "Number of colonies", kind: "start",
    range: [1, 2], choices: [1, 2], start: 2, step: 1, outside: "refused", scope: WORLD, when: START,
    means: "One colony or two in the same world. Two colonies share the food.",
    watch: "With two, compare the food each colony brings home.",
    works: ["new-food"],
  },
  {
    id: "speed-gene", term: "speed-gene", name: "Speed", kind: "trait", gene: 0,
    range: [0, 1], start: 0.6, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how fast the ant can walk. Walking faster costs no energy.",
    watch: "Look at how fast ants cross the field.",
    works: ["temperature"],
    ai: { name: "speed", group: "body", text: "Top walking speed, from 0.55 to 2.3 units per tick." },
  },
  {
    id: "sense-distance", term: "sense-distance", name: "Sensing distance", kind: "trait", gene: 1,
    range: [0, 1], start: 0.55, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how far ahead the ant smells scent. It also changes how far it sees food.",
    watch: "Look at how soon ants turn toward a heap.",
    works: ["sense-angle"],
    ai: { name: "sense_distance", group: "body", text: "How far ahead an ant smells scent (8 to 30 units); it also sees food all round, at 24 to 57 units." },
  },
  {
    id: "sense-angle", term: "sense-angle", name: "Sensing angle", kind: "trait", gene: 2,
    range: [0, 1], start: 0.5, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how widely to each side the ant smells scent.",
    watch: "Look at how well ants stay on a bend in a trail.",
    works: ["sense-distance", "turn-rate"],
    ai: { name: "sense_angle", group: "body", text: "Angle between straight ahead and each side feeler, from 20 to 70 degrees." },
  },
  {
    id: "turn-rate", term: "turn-rate", name: "Turn rate", kind: "trait", gene: 3,
    range: [0, 1], start: 0.55, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how sharply the ant can turn.",
    watch: "Look for ants that walk in wide loops or circles.",
    works: ["speed-gene"],
    ai: { name: "turn", group: "body", text: "Sharpest turn in one tick, from 3 to 17 degrees." },
  },
  {
    id: "wander", term: "wander", name: "Wander", kind: "trait", gene: 4,
    range: [0, 1], start: 0.25, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how much the direction of the ant drifts at random.",
    watch: "Look at how straight the ants walk.",
    works: ["scent-pull"],
    ai: { name: "wander", group: "body", text: "Random turning in each tick, from 2 to 14 degrees to either side." },
  },
  {
    id: "scent-laid", term: "scent-laid", name: "Scent laid", kind: "trait", gene: 5,
    range: [0, 1], start: 0.65, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how strong a trail the ant can leave. At 0 it leaves none.",
    watch: "Look at how bright the trails are.",
    works: ["scent-strength", "trail-amount"],
    ai: { name: "scent_laid", group: "body", text: "Strength of the scent an ant lays; 0 lays none." },
  },
  {
    id: "scent-pull", term: "scent-pull", name: "Pull toward scent", kind: "trait", gene: 6,
    range: [0, 1], start: 0.7, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how strongly a rules ant steers along a trail. Neural network ants do not use it.",
    watch: "Look at how closely ants follow a trail.",
    works: ["wander"],
    ai: { name: "scent_pull", group: "body", text: "How hard an ant turns toward the side that smells stronger." },
  },
  {
    id: "trail-amount", term: "trail-amount", name: "Trail amount", kind: "trait", gene: 7,
    range: [0, 1], start: 0.75, step: 0.01, outside: "cut", scope: BODY, when: START, low: 0, high: 1,
    means: "A gene for how much of its trail a rules ant chooses to leave. Neural network ants do not use it.",
    watch: "Look at how bright the trails are.",
    works: ["scent-laid", "scent-strength"],
    ai: { name: "trail", group: "body", text: "How much scent an ant chooses to lay; 0 lays none." },
  },
  {
    id: "weights", term: "weights", name: "Network weights (59 genes)", kind: "trait", genes: [8, 66],
    range: [-4, 4], start: null, step: 0.01, outside: "cut", scope: BODY, when: START,
    means: "The numbers inside a neural network brain, each from -4 to 4. Each has its own starting value.",
    watch: "Click an ant to see the average and largest size.",
    works: ["network"],
  },
  {
    id: "rules", term: "rules", name: "Rules", kind: "brain", brain: 0,
    range: null, start: null, scope: COLONY, when: START,
    means: "A brain of written instructions, adjusted by the trait genes of the ant. Colony A starts with it.",
    watch: "Look at how the ants follow trails.",
    works: ["scent-pull", "trail-amount"],
  },
  {
    id: "network", term: "network", name: "Neural network", kind: "brain", brain: 1,
    range: null, start: null, scope: COLONY, when: START,
    means: "A brain of 10 inputs, 4 middle units and 3 outputs. Its numbers are genes. Colony B starts with it.",
    watch: "Compare its food brought home with a rules colony.",
    works: ["weights"],
  },
  {
    id: "food-tool", term: "food-tool", name: "Add food", kind: "tool", input: 1,
    range: [1, 65536], start: 96, step: 1, outside: "refused-below-cut-above", scope: WORLD, when: ANY,
    means: "Puts a heap of food where you click. The value is the number of food units. "
      + "The field holds at most 256 food heaps.",
    watch: "Look for ants that find the new heap.",
    works: ["brush"],
  },
  {
    id: "wall-tool", term: "wall-tool", name: "Add wall", kind: "tool", input: 2,
    range: [4, 200], start: 24, step: 1, outside: "cut", scope: WORLD, when: ANY,
    means: "Puts a round piece of wall where you click. The value is its reach from the middle. A wall over a nest is refused. The field holds at most 256 walls.",
    watch: "Look for ants that go round it.",
    works: ["brush"],
  },
  {
    id: "erase-tool", term: "erase-tool", name: "Erase", kind: "tool", input: 3,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    means: "Removes walls and food near your click. Nests stay. The value is how far it reaches.",
    watch: "Look at what is gone.",
    works: ["brush"],
  },
  {
    id: "remove-ants-tool", term: "remove-ants-tool", name: "Remove ants", kind: "tool", input: 4,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    means: "Removes the ants near your click. They count as deaths. The value is how far it reaches.",
    watch: "Look at the number of ants.",
    works: ["brush"],
  },
  {
    id: "wipe-scent-tool", term: "wipe-scent-tool", name: "Wipe scent", kind: "tool", input: 5,
    range: null, above: 0, start: 24, scope: WORLD, when: ANY,
    means: "Removes scent near your click, for both colonies. The value is how far it reaches. "
      + "Ants that lay scent put the trail back, often within seconds. "
      + "Ants also know the way home without scent.",
    watch: "Look for the trail as ants walk home.",
    known: "In a separate test, one full wipe cost 4 to 5 in 100 of the food of the next minute. "
      + "Source: https://github.com/gitchrisqueen/ai-ant/issues/74",
    works: ["brush", "scent-fade"],
  },
  {
    id: "brush", term: "brush", name: "Brush size / food amount", kind: "tool",
    range: [8, 80], start: 24, step: 2, outside: "cut", scope: "Your tools", when: ANY,
    means: "How far the wall and erase tools reach on the field. A food click adds four times this number.",
    watch: "Look at the circle under your pointer.",
    works: ["food-tool", "wall-tool", "erase-tool"],
  },
  {
    id: "match-length", term: "ticks", name: "Ticks", kind: "link", link: ["ticks"],
    range: [1, 108000], start: 3600, step: 1, outside: "refused", scope: "One Arena match", when: START,
    means: "How long a match lasts. 3600 ticks are two simulated minutes. The Arena box takes 300 to 36000.",
    watch: "A longer match can end with another winner.",
    works: ["seed"],
  },
  {
    id: "ant-limit", term: "ant-limit", name: "Most ants", kind: "link", link: ["maxAnts"],
    range: [2, 20000], start: 5000, step: 1, outside: "refused", scope: "One Arena match", when: START,
    means: "The most ants a match can hold, adults and young of both colonies together. The colony tab uses 20000.",
    watch: "A colony stops growing when the world is full.",
    works: ["start-ants"],
  },
  {
    id: "world-settings", term: "world-settings", name: "World settings in a link", kind: "link", link: ["worldSettings"],
    range: null, start: null, scope: WORLD, when: START,
    means: "A link can carry scent fading, new food, mutation rate, temperature and who breeds.",
    watch: "Both colonies of a match get the same world settings.",
    works: ["scent-fade", "new-food", "mutation", "temperature", "who-breeds"],
  },
  {
    id: "setup", term: "entry", name: "Entry", kind: "link",
    link: ["a", "b", "format", "name", "author", "brain", "genes", "settings", "notes"],
    range: null, start: null, scope: COLONY, when: START,
    means: "A link carries one setup for each colony. A setup holds a name, a brain, genes and colony settings.",
    watch: "Read the setup text of each colony before a match.",
    works: ["rules", "network"],
  },
  {
    id: "nest-view", term: "nest-view", name: "Nest view", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY,
    means: "Shows the inside of one nest. When the ants dig, plus and minus zoom in. Fit shows the whole nest.",
    watch: "Look for the queen, the food and the young.",
    works: ["digging", "follow-ant"],
  },
  {
    id: "follow-ant", term: "follow-ant", name: "Follow ant", kind: "view",
    range: null, start: null, scope: "Your view", when: ANY,
    means: "Keeps the inspected ant in view once you zoom in. Stop following lets go. Moving the view by hand also lets go.",
    watch: "Look at where the ant goes and what it does there.",
    works: ["nest-view"],
  },
].map(Object.freeze));
