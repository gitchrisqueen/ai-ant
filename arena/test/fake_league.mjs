// The stand-in engine of fake_module.mjs, with what a match with rules 2 needs: keys 23 to 25 are taken (they
// change nothing here) and no larva ever waits. For league tests only.
import { loadEngine as loadFake } from "./fake_module.mjs";

export async function loadEngine() {
  const engine = await loadFake();
  return {
    ...engine,
    create(options) {
      const world = engine.create(options);
      return world && {
        ...world,
        set: (colony, key, value) => (key >= 23 && key <= 25 ? true : world.set(colony, key, value)),
        readWaiting: () => 0,
      };
    },
  };
}
