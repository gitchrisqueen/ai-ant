// The record of one run: its start settings and every accepted command with the tick it was set at.
// docs/contract.md: that is enough to replay the run to the same ant_hash.

/** Apply one command to a world. Returns whether the engine accepted it. */
export function runCommand(world, command) {
  return command.type === "input"
    ? world.input(command.kind, command.x, command.y, command.value)
    : world.set(command.colony, command.key, command.value);
}

export function createRunLog(start) {
  const commands = [];
  return {
    start,
    commands,
    /** Apply a command at `tick` and keep it if the engine accepted it. */
    apply(world, tick, command) {
      const ok = runCommand(world, command);
      if (ok) commands.push({ ...command, tick });
      return ok;
    },
  };
}

/** Walks a saved list of commands alongside a fresh world. */
export function createReplay(commands, endTick) {
  let next = 0;
  return {
    endTick,
    /** The commands to set before the world steps past `tick`, in their first order. */
    due(tick) {
      const out = [];
      while (next < commands.length && commands[next].tick <= tick) out.push(commands[next++]);
      return out;
    },
    /** How many ticks may run from `tick` before the next command or the end. */
    room(tick) {
      const stop = next < commands.length ? Math.min(commands[next].tick, endTick) : endTick;
      return Math.max(0, stop - tick);
    },
  };
}
