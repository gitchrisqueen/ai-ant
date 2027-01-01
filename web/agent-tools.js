// Optional tools for an AI agent in the visitor's browser (WebMCP, docs/webmcp.md). app.js loads this file
// only where the browser has the interface. A tool changes the world through the same function as a button,
// so the change is recorded and replayed like a visitor's.

import { WORLD_W, WORLD_H, STATS_LEN } from "./engine.js";

// The limits of the page's own controls: the brush is 8 to 80, and food is four times the brush.
const RADIUS = [8, 80];
const AMOUNT = [32, 320];
const SPEEDS = [1, 4, 16];
// Where each count is in the engine's stats (docs/contract.md).
const COUNTS = { ants: 1, eggs: 2, larvae: 3, pupae: 4, foodStored: 5, births: 6, deaths: 7, foodDelivered: 10 };

const num = ([minimum, maximum], description) => ({ type: "number", minimum, maximum, description });
const schema = (properties, required = Object.keys(properties)) => ({
  type: "object", properties, required, additionalProperties: false,
});
const place = {
  x: num([0, WORLD_W], `Distance from the left edge of the field, 0 to ${WORLD_W}.`),
  y: num([0, WORLD_H], `Distance from the top edge of the field, 0 to ${WORLD_H}.`),
};

/** Why `input` does not fit the schema, or "". The browser is not relied on to check it. */
function problem(input, { properties, required }) {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return "The input must be an object.";
  const unknown = Object.keys(input).find((key) => !Object.hasOwn(properties, key));
  if (unknown !== undefined) return `There is no input called "${unknown.slice(0, 40)}".`;
  for (const [key, { type, minimum, maximum, enum: choices }] of Object.entries(properties)) {
    const value = input[key];
    if (value === undefined) {
      if (required.includes(key)) return `"${key}" is missing.`;
    } else if (choices) {
      if (!choices.includes(value)) return `"${key}" must be one of ${choices.join(", ")}.`;
    } else if (type === "boolean") {
      if (typeof value !== "boolean") return `"${key}" must be true or false.`;
    } else if (!(typeof value === "number" && value >= minimum && value <= maximum)) {
      return `"${key}" must be a number from ${minimum} to ${maximum}.`;
    }
  }
  return "";
}

/**
 * The five tools. `page` is app.js's own: { state, command, setPaused, setSpeed, endFastStart, ended }.
 */
export function agentTools(page) {
  const { state } = page;
  const stats = new Float32Array(STATS_LEN);
  const counts = (slot) => {
    state.world.readStats(slot, stats);
    return Object.fromEntries(Object.entries(COUNTS).map(([name, i]) => [name, Math.round(stats[i])]));
  };
  // With new nests, every nest that exists, by its number. Else the colonies the world started with.
  const colonies = () => (state.colonyRows
    ? state.colonyRows.map(({ slot, number }) => ({ nest: number, ...counts(slot) }))
    : Array.from({ length: state.colonies }, (_, colony) => counts(colony)));
  const ants = () => colonies().reduce((sum, colony) => sum + colony.ants, 0);

  // Why the field cannot be changed now, or "".
  const closed = () => {
    if (state.watch) return "An Arena match is on the field, and a match is not changed. Nothing changed.";
    if (page.ended()) return "The colony has died out. Nothing changed.";
    return "";
  };
  const edit = (kind, { x, y }, value, done, refused) =>
    closed() || (page.command({ type: "input", kind, x, y, value }) ? done() : `${refused} Nothing changed.`);

  const tool = (name, description, inputSchema, run, readOnlyHint = false) => ({
    name,
    description,
    inputSchema,
    annotations: { readOnlyHint },
    async execute(input = {}) {
      const why = problem(input, inputSchema);
      return why ? `${why} Nothing changed.` : run(input);
    },
  });

  return [
    tool(
      "get_colony_counts",
      "Read the counts of each ant colony on screen now: ants, eggs, larvae, pupae, food stored and delivered, "
        + "births and deaths. Also the time in ticks (30 ticks are one simulated second), pause and speed.",
      schema({}),
      () => ({
        tick: state.worldTick, paused: state.paused, speed: state.speed,
        field: { width: WORLD_W, height: WORLD_H }, colonies: colonies(),
      }),
      true,
    ),
    tool(
      "add_food",
      `Put one heap of food on the field. amount is ${AMOUNT[0]} to ${AMOUNT[1]}. The field holds at most 256 heaps.`,
      schema({ ...place, amount: num(AMOUNT, `Food in the heap, ${AMOUNT[0]} to ${AMOUNT[1]}.`) }),
      (at) => edit(1, at, at.amount, () => "Food added.", "The field already has as many food heaps as it can hold."),
    ),
    tool(
      "draw_wall",
      `Draw one round piece of wall with a radius of ${RADIUS[0]} to ${RADIUS[1]}. For a line, call again one `
        + "radius further on. A wall may not cover a nest. The field holds at most 256 pieces.",
      schema({ ...place, radius: num(RADIUS, `Radius of the piece, ${RADIUS[0]} to ${RADIUS[1]}.`) }),
      (at) => edit(2, at, at.radius, () => "Wall drawn.",
        "The wall was refused: it would cover a nest or trap an ant, or the field has 256 pieces."),
    ),
    tool(
      "remove_ants",
      `Remove the ants of every colony inside a circle with a radius of ${RADIUS[0]} to ${RADIUS[1]}. `
        + "They cannot be brought back.",
      schema({ ...place, radius: num(RADIUS, `Radius of the circle, ${RADIUS[0]} to ${RADIUS[1]}.`) }),
      (at) => {
        const before = closed() ? 0 : ants();
        return edit(4, at, at.radius, () => `Ants removed: ${before - ants()}.`, "The removal was refused.");
      },
    ),
    tool(
      "set_time",
      `Pause or resume the simulation, or set its speed to ${SPEEDS.join(", ")} times. Give paused, speed or both.`,
      schema({
        paused: { type: "boolean", description: "true pauses, false resumes." },
        speed: { type: "number", enum: SPEEDS, description: "Times the normal speed." },
      }, []),
      ({ paused, speed }) => {
        if (paused === undefined && speed === undefined) return "Give paused, speed or both. Nothing changed.";
        if (page.ended()) return "The colony has died out. Nothing changed.";
        page.endFastStart(); // as a visitor's click does
        if (speed !== undefined) page.setSpeed(speed);
        if (paused !== undefined) page.setPaused(paused);
        return `The simulation is ${state.paused ? "paused" : "running"} at ${state.speed} times speed.`;
      },
    ),
  ];
}

/** Register the tools. One the browser refuses is left out, with a warning. */
export async function mountAgentTools(modelContext, page) {
  for (const tool of agentTools(page)) {
    try {
      await modelContext.registerTool(tool);
    } catch (err) {
      console.warn(`Agent tool ${tool.name} was not registered:`, err);
    }
  }
}
