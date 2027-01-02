// Shared WebAssembly loader for AI_ANT (runs in Node and browsers; no Node-only APIs).
// Implements the "One JavaScript loader" section of docs/contract.md.

export const GENES = 72;
export const ANT_STRIDE = 8;
export const THING_STRIDE = 5;
// Each kind has its own limit (issue 75), and the list is as long as all of them together, with a nest a colony.
export const MAX_WALLS = 256;
export const MAX_HEAPS = 256;
export const MAX_DROPS = 64;
// Parts of dead caterpillars: food things of colony -3.
export const MAX_BODY_PARTS = 256;
export const MAX_THINGS = MAX_WALLS + MAX_HEAPS + MAX_DROPS + MAX_BODY_PARTS + 2;
// The nest of one colony: rows of bytes from the top, and 5 floats per ant in it.
export const NEST_COLS = 192;
export const NEST_ROWS = 128;
export const NEST_ANT_STRIDE = 5;
// One predator: kind, x, y, heading, health 0 to 1, state, holders, eaten.
export const CREATURE_STRIDE = 8;
export const SPAWN_SPIDER = 6;
// 7, 8 and 9 are kept for the food kinds of the two harvests (key 38).
export const SPAWN_BEETLE = 10;
export const SPAWN_CATERPILLAR = 11;
export const RAIN_SHOWER = 12;
// One part of a caterpillar: number, part, x, y, radius, state, food, share of its life.
export const CATERPILLAR_STRIDE = 8;
// Rain: the shower, then its splashes, 4 floats each; and 4 whole numbers for each colony.
export const RAIN_STRIDE = 4;
export const RAIN_COUNTS = 4;
export const STATS_LEN = 20;
// Key 45, founding: floats per used slot and per colony ever, and the slots.
export const NEST_RECORD_LEN = 16;
export const FAMILY_RECORD_LEN = 8;
export const COLONY_SLOTS = 8;

// docs/contract.md, "Extra stats": 20 floats, or 23 when there is room.
const STATS_LEN_EXTRA = 23;
export const FIELD_CELL = 4;
export const DEFAULT_WIDTH = 1024;
export const DEFAULT_HEIGHT = 640;
export const TICKS_PER_SECOND = 30;

export const BRAIN = Object.freeze({
  RULES: 0,
  NET: 1,
});

export const ANT_STATE = Object.freeze({
  SEARCHING: 0,
  CARRYING: 1,
  NEST: 2,
  MOVING: 3,
});

export const THING_KIND = Object.freeze({
  FOOD: 1,
  WALL: 2,
  NEST: 3,
});

export const FIELD_CHANNEL = Object.freeze({
  FOOD: 0,
  HOME: 1,
});

export const INPUT = Object.freeze({
  ADD_FOOD: 1,
  ADD_WALL: 2,
  ERASE: 3,
  REMOVE_ANTS: 4,
  WIPE_SCENT: 5,
});

export const SETTING = Object.freeze({
  SCENT_FADE: 1,
  FOOD_SPAWN: 2,
  MUTATION_RATE: 3,
  TEMPERATURE: 4,
  FORAGER_SHARE: 5,
  SCENT_STRENGTH: 6,
  BROOD_FEED: 7,
  START_ADULTS: 8,
  RANDOM_PARENTS: 9,
});

export const STAT = Object.freeze({
  TICK: 0,
  ANTS_ALIVE: 1,
  EGGS: 2,
  LARVAE: 3,
  PUPAE: 4,
  FOOD_STORED: 5,
  TOTAL_BIRTHS: 6,
  TOTAL_DEATHS: 7,
  MEAN_GENERATION: 8,
  HIGHEST_GENERATION: 9,
  TOTAL_FOOD_DELIVERED: 10,
  GENE_0: 11,
  GENE_1: 12,
  GENE_2: 13,
  GENE_3: 14,
  GENE_4: 15,
  GENE_5: 16,
  GENE_6: 17,
  GENE_7: 18,
  ANTS_CARRYING: 19,
});

export const GENE = Object.freeze({
  SPEED: 0,
  SENSE_DIST: 1,
  SENSE_ANGLE: 2,
  TURN_RATE: 3,
  WANDER: 4,
  SCENT_LAID: 5,
  SCENT_PULL: 6,
  TRAIL_LEAVE: 7,
});

export const REQUIRED_FUNCTION_EXPORTS = Object.freeze([
  "blood_alloc",
  "ant_new",
  "ant_free",
  "ant_step",
  "ant_read_ants",
  "ant_read_things",
  "ant_read_field",
  "ant_read_stats",
  "ant_read_genes",
  "ant_read_queen",
  "ant_read_nest",
  "ant_read_nest_ants",
  "ant_input",
  "ant_set",
  "ant_set_founder",
  "ant_hash",
]);

export const REQUIRED_MEMORY_EXPORTS = Object.freeze(["memory"]);

function toByteSource(bytes) {
  if (bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) {
    return bytes;
  }
  throw new TypeError(
    "loadEngine expects WebAssembly module bytes (Uint8Array, ArrayBufferView, or ArrayBuffer) or a WebAssembly.Module",
  );
}

/**
 * Validates that a WebAssembly.Module declares zero imports and exports
 * memory, blood_alloc, and every required ant_* function from docs/contract.md.
 */
export function validateModule(mod) {
  if (!(mod instanceof WebAssembly.Module)) {
    throw new TypeError("validateModule expects a WebAssembly.Module");
  }

  const imports = WebAssembly.Module.imports(mod);
  if (imports.length > 0) {
    const names = imports.map((imp) => `${imp.module}.${imp.name}`).join(", ");
    throw new Error(
      `Refusing WebAssembly module with ${imports.length} import(s): ${names}`,
    );
  }

  const exportKinds = new Map();
  for (const exp of WebAssembly.Module.exports(mod)) {
    exportKinds.set(exp.name, exp.kind);
  }

  const missing = [];
  for (const name of REQUIRED_MEMORY_EXPORTS) {
    const kind = exportKinds.get(name);
    if (kind !== "memory") {
      missing.push(kind ? `${name} (expected memory, got ${kind})` : name);
    }
  }
  for (const name of REQUIRED_FUNCTION_EXPORTS) {
    const kind = exportKinds.get(name);
    if (kind !== "function") {
      missing.push(kind ? `${name} (expected function, got ${kind})` : name);
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Refusing WebAssembly module missing required export(s): ${missing.join(", ")}`,
    );
  }

  return mod;
}

/**
 * Computes field grid dimensions for a world size (width and height divide by 4).
 */
export function fieldSize(width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT) {
  const cols = Math.floor(width / FIELD_CELL);
  const rows = Math.floor(height / FIELD_CELL);
  return { cols, rows, cells: cols * rows };
}

/**
 * Maps a 20-float stats array from world.readStats into named fields.
 */
export function parseStats(f32) {
  if (!f32 || f32.length < STATS_LEN) {
    return null;
  }
  return {
    tick: f32[STAT.TICK],
    antsAlive: f32[STAT.ANTS_ALIVE],
    eggs: f32[STAT.EGGS],
    larvae: f32[STAT.LARVAE],
    pupae: f32[STAT.PUPAE],
    foodStored: f32[STAT.FOOD_STORED],
    totalBirths: f32[STAT.TOTAL_BIRTHS],
    totalDeaths: f32[STAT.TOTAL_DEATHS],
    meanGeneration: f32[STAT.MEAN_GENERATION],
    highestGeneration: f32[STAT.HIGHEST_GENERATION],
    totalFoodDelivered: f32[STAT.TOTAL_FOOD_DELIVERED],
    meanGenes: [
      f32[STAT.GENE_0],
      f32[STAT.GENE_1],
      f32[STAT.GENE_2],
      f32[STAT.GENE_3],
      f32[STAT.GENE_4],
      f32[STAT.GENE_5],
      f32[STAT.GENE_6],
      f32[STAT.GENE_7],
    ],
    antsCarrying: f32[STAT.ANTS_CARRYING],
  };
}

function isNonNegInt(n) {
  return Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
}

/**
 * Loads, validates, and instantiates the AI_ANT WebAssembly engine from bytes.
 * Throws if the module has any imports or lacks any required export.
 */
export async function loadEngine(bytes) {
  const mod =
    bytes instanceof WebAssembly.Module
      ? bytes
      : await WebAssembly.compile(toByteSource(bytes));
  validateModule(mod);
  return { module: mod, create: openInstance(mod).create };
}

// One instance of the module with its worlds. loadEngine opens one, and world.copy() another.
function openInstance(mod) {
  const instance = new WebAssembly.Instance(mod, {});
  const e = instance.exports;

  if (typeof e.__wasm_call_ctors === "function") {
    e.__wasm_call_ctors();
  }

  let scratchPtr = 0;
  let scratchCap = 0;

  function ensureScratch(byteLength) {
    const needed = Math.max(16, byteLength | 0);
    if (needed <= scratchCap && scratchPtr !== 0) {
      return scratchPtr;
    }
    const allocBytes = Math.max(needed, scratchCap * 2, 4096);
    const ptr = e.blood_alloc(allocBytes, 16) >>> 0;
    if (ptr === 0) {
      throw new Error(`blood_alloc(${allocBytes}, 16) failed`);
    }
    scratchPtr = ptr;
    scratchCap = allocBytes;
    return scratchPtr;
  }

  function create(options = {}) {
    const {
      seed = 1,
      width = DEFAULT_WIDTH,
      height = DEFAULT_HEIGHT,
      maxAnts = 5000,
      colonies = 1,
      brain0 = BRAIN.RULES,
      brain1 = BRAIN.RULES,
    } = options;

    if (
      !Number.isFinite(seed) ||
      !isNonNegInt(width) ||
      !isNonNegInt(height) ||
      !isNonNegInt(maxAnts) ||
      !isNonNegInt(colonies) ||
      !isNonNegInt(brain0) ||
      !isNonNegInt(brain1)
    ) {
      return null;
    }

    const rawHandle = e.ant_new(
      seed >>> 0,
      width >>> 0,
      height >>> 0,
      maxAnts >>> 0,
      colonies >>> 0,
      brain0 >>> 0,
      brain1 >>> 0,
    );
    const handle = BigInt.asUintN(64, rawHandle);
    if (handle === 0n) {
      return null;
    }

    return worldFor(handle, { width, height, maxAnts, colonies, seed: seed >>> 0 });
  }

  function worldFor(handle, shape) {
    let freed = false;

    function readRecords(name, f32, stride) {
      if (!(f32 instanceof Float32Array)) {
        throw new TypeError(`${name} expects a Float32Array`);
      }
      if (freed || typeof e[name] !== "function") return 0;
      const ptr = ensureScratch(f32.byteLength);
      const count = e[name](handle, ptr, f32.length) >>> 0;
      const floats = Math.min(count * stride, f32.length);
      if (floats > 0) f32.set(new Float32Array(e.memory.buffer, ptr, floats));
      return count;
    }

    return {
      ...shape,

      /**
       * The same world in a second instance of the module: the linear memory is copied byte for byte.
       * The only state outside it is the stack pointer, which between two calls is where it began
       * (host-copy.test.mjs counts the module's mutable globals). Throws a RangeError without room for it.
       */
      copy() {
        if (freed) return null;
        const other = openInstance(mod);
        const pages = (e.memory.buffer.byteLength - other.memory.buffer.byteLength) / 65536;
        if (pages > 0) other.memory.grow(pages);
        new Uint8Array(other.memory.buffer).set(new Uint8Array(e.memory.buffer));
        other.adoptScratch(scratchPtr, scratchCap);
        return other.worldFor(handle, shape);
      },

      step(n = 1) {
        if (freed) return 0;
        return e.ant_step(handle, n >>> 0) >>> 0;
      },

      readAnts(f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readAnts expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_ants(handle, ptr, f32.length) >>> 0;
        const floats = Math.min(count * ANT_STRIDE, f32.length);
        if (floats > 0) {
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      readThings(f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readThings expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_things(handle, ptr, f32.length) >>> 0;
        const floats = Math.min(count * THING_STRIDE, f32.length);
        if (floats > 0) {
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      readField(colony, channel, u8) {
        if (!(u8 instanceof Uint8Array)) {
          throw new TypeError("readField expects a Uint8Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(u8.byteLength);
        const count =
          e.ant_read_field(
            handle,
            colony >>> 0,
            channel >>> 0,
            ptr,
            u8.length,
          ) >>> 0;
        const bytesRead = Math.min(count, u8.length);
        if (bytesRead > 0) {
          u8.set(new Uint8Array(e.memory.buffer, ptr, bytesRead));
        }
        return count;
      },

      readStats(colony, f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readStats expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count =
          e.ant_read_stats(handle, colony >>> 0, ptr, f32.length) >>> 0;
        if (count > 0) {
          // The engine writes the three extra stats only if all of them fit.
          const floats =
            f32.length >= STATS_LEN_EXTRA
              ? STATS_LEN_EXTRA
              : Math.min(STATS_LEN, f32.length);
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      // Stat 24 alone, so that readStats keeps giving a long buffer 23 floats.
      readWaiting(colony) {
        if (freed) return 0;
        const ptr = ensureScratch(25 * 4);
        const count = e.ant_read_stats(handle, colony >>> 0, ptr, 25) >>> 0;
        return count > 0 ? new Float32Array(e.memory.buffer, ptr, 25)[24] : 0;
      },

      // Stat 25, key 37: the part of a full meal the colony could give. 1 from an engine without it.
      readShare(colony) {
        if (freed) return 1;
        const ptr = ensureScratch(26 * 4);
        new Float32Array(e.memory.buffer, ptr, 26)[25] = 1;
        const count = e.ant_read_stats(handle, colony >>> 0, ptr, 26) >>> 0;
        return count > 0 ? new Float32Array(e.memory.buffer, ptr, 26)[25] : 1;
      },

      // Key 38: the kinds of the heaps (what 0) or of the carried loads (what 1), in the order of readThings
      // or readAnts. 1 or 2 is kind 0 or 1; 0 is none. 0 records from an engine without it.
      readKinds(what, u8) {
        if (freed || typeof e.ant_read_kinds !== "function") return 0;
        const ptr = ensureScratch(u8.byteLength);
        const count = e.ant_read_kinds(handle, what >>> 0, ptr, u8.length) >>> 0;
        u8.set(new Uint8Array(e.memory.buffer, ptr, Math.min(count, u8.length)));
        return count;
      },

      // Key 38: one colony's harvest, 9 floats. 0 from an engine without it.
      readHarvest(colony, f32) {
        if (freed || typeof e.ant_read_harvest !== "function") return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_harvest(handle, colony >>> 0, ptr, f32.length) >>> 0;
        if (count > 0) f32.set(new Float32Array(e.memory.buffer, ptr, 9));
        return count;
      },

      readNest(colony, u8) {
        if (!(u8 instanceof Uint8Array)) {
          throw new TypeError("readNest expects a Uint8Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(u8.byteLength);
        const count = e.ant_read_nest(handle, colony >>> 0, ptr, u8.length) >>> 0;
        const bytesRead = Math.min(count, u8.length);
        if (bytesRead > 0) {
          u8.set(new Uint8Array(e.memory.buffer, ptr, bytesRead));
        }
        return count;
      },

      readNestAnts(colony, f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readNestAnts expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_nest_ants(handle, colony >>> 0, ptr, f32.length) >>> 0;
        const floats = Math.min(count * NEST_ANT_STRIDE, f32.length);
        if (floats > 0) {
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      // Key 32: the loads in each cell of the nest, in the order of readNest. 0 from an engine without it.
      readNestFood(colony, u8) {
        if (!(u8 instanceof Uint8Array)) {
          throw new TypeError("readNestFood expects a Uint8Array");
        }
        if (freed || typeof e.ant_read_nest_food !== "function") return 0;
        const ptr = ensureScratch(u8.byteLength);
        const count = e.ant_read_nest_food(handle, colony >>> 0, ptr, u8.length) >>> 0;
        const bytesRead = Math.min(count, u8.length);
        if (bytesRead > 0) {
          u8.set(new Uint8Array(e.memory.buffer, ptr, bytesRead));
        }
        return count;
      },

      // Both predator reads are optional: an engine without them returns 0.
      readCreatures(f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readCreatures expects a Float32Array");
        }
        if (freed || typeof e.ant_read_creatures !== "function") return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_creatures(handle, ptr, f32.length) >>> 0;
        const floats = Math.min(count * CREATURE_STRIDE, f32.length);
        if (floats > 0) {
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      // The reads of caterpillars and of rain are there only when the engine has them, so that a page can
      // ask for the function. Each gives 0 in a freed world.
      ...(typeof e.ant_read_caterpillars === "function" && {
        readCaterpillars(f32) {
          return readRecords("ant_read_caterpillars", f32, CATERPILLAR_STRIDE);
        },
      }),
      ...(typeof e.ant_read_rain === "function" && {
        readRain(f32) {
          return readRecords("ant_read_rain", f32, RAIN_STRIDE);
        },
      }),
      ...(typeof e.ant_read_rain_counts === "function" && {
        // One record for each colony: how many are in the world.
        readRainCounts(u32) {
          if (!(u32 instanceof Uint32Array)) throw new TypeError("readRainCounts expects a Uint32Array");
          if (freed) return 0;
          const ptr = ensureScratch(u32.byteLength);
          const count = e.ant_read_rain_counts(handle, ptr, u32.length) >>> 0;
          const words = Math.min(count * RAIN_COUNTS, u32.length);
          if (words > 0) u32.set(new Uint32Array(e.memory.buffer, ptr, words));
          return count;
        },
      }),
      ...(typeof e.ant_read_nest_water === "function" && {
        // The water in each cell of the nest, in the order of readNest. Gives the number of wet cells.
        readNestWater(colony, u8) {
          if (!(u8 instanceof Uint8Array)) throw new TypeError("readNestWater expects a Uint8Array");
          if (freed) return 0;
          const ptr = ensureScratch(u8.byteLength);
          new Uint8Array(e.memory.buffer, ptr, u8.length).fill(0);
          const wet = e.ant_read_nest_water(handle, colony >>> 0, ptr, u8.length) >>> 0;
          u8.set(new Uint8Array(e.memory.buffer, ptr, u8.length));
          return wet;
        },
      }),
      ...(typeof e.ant_nest_reach === "function" && {
        // How far the tunnels of a nest reach from its middle, in units of the field.
        nestReach(colony) {
          return freed ? 0 : e.ant_nest_reach(handle, colony >>> 0);
        },
      }),

      // Spiders the ants have killed in this world: stats slot 23. 0 from an engine without it.
      readSpiderKills() {
        if (freed) return 0;
        const ptr = ensureScratch(24 * 4);
        new Float32Array(e.memory.buffer, ptr, 24).fill(0);
        if (!e.ant_read_stats(handle, 0, ptr, 24)) return 0;
        return new Float32Array(e.memory.buffer, ptr, 24)[23];
      },

      // Stat 26, key 40: ants of the colony that rivals have killed. 0 at peace.
      readFightDeaths(colony) {
        if (freed) return 0;
        const ptr = ensureScratch(27 * 4);
        new Float32Array(e.memory.buffer, ptr, 27)[26] = 0;
        const count = e.ant_read_stats(handle, colony >>> 0, ptr, 27) >>> 0;
        return count > 0 ? new Float32Array(e.memory.buffer, ptr, 27)[26] : 0;
      },

      // One byte per ant, in the order of readAnts.
      readMoods(u8) {
        if (!(u8 instanceof Uint8Array)) {
          throw new TypeError("readMoods expects a Uint8Array");
        }
        if (freed || typeof e.ant_read_moods !== "function") return 0;
        const ptr = ensureScratch(u8.byteLength);
        const count = e.ant_read_moods(handle, ptr, u8.length) >>> 0;
        const bytesRead = Math.min(count, u8.length);
        if (bytesRead > 0) {
          u8.set(new Uint8Array(e.memory.buffer, ptr, bytesRead));
        }
        return count;
      },

      readGenes(id, f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readGenes expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_genes(handle, id >>> 0, ptr, f32.length) >>> 0;
        if (count > 0) {
          const floats = Math.min(GENES, f32.length);
          f32.set(new Float32Array(e.memory.buffer, ptr, floats));
        }
        return count;
      },

      // Key 45: the used slots. 0 with the key off, and from an engine without it.
      readNests(f32) {
        return readRecords("ant_read_nests", f32, NEST_RECORD_LEN);
      },

      // Key 45: every colony ever, oldest first.
      readFamily(f32) {
        return readRecords("ant_read_family", f32, FAMILY_RECORD_LEN);
      },

      readQueen(colony, f32) {
        if (!(f32 instanceof Float32Array)) {
          throw new TypeError("readQueen expects a Float32Array");
        }
        if (freed) return 0;
        const ptr = ensureScratch(f32.byteLength);
        const count = e.ant_read_queen(handle, colony >>> 0, ptr, f32.length) >>> 0;
        if (count > 0) {
          f32.set(new Float32Array(e.memory.buffer, ptr, 3 * GENES));
        }
        return count;
      },

      input(kind, x, y, value) {
        if (freed) return false;
        return (
          e.ant_input(
            handle,
            kind >>> 0,
            Math.fround(x),
            Math.fround(y),
            Math.fround(value),
          ) !== 0
        );
      },

      set(colony, key, value) {
        if (freed) return false;
        return (
          e.ant_set(
            handle,
            colony >>> 0,
            key >>> 0,
            Math.fround(value),
          ) !== 0
        );
      },

      setFounder(colony, f32) {
        if (freed) return false;
        if (f32 == null || typeof f32.length !== "number") {
          throw new TypeError("setFounder expects a Float32Array or number array");
        }
        const len = f32.length >>> 0;
        const ptr = ensureScratch(len * 4);
        if (len > 0) {
          const dst = new Float32Array(e.memory.buffer, ptr, len);
          for (let i = 0; i < len; i++) {
            dst[i] = f32[i];
          }
        }
        return e.ant_set_founder(handle, colony >>> 0, ptr, len) !== 0;
      },

      hash() {
        if (freed) return 0n;
        return BigInt.asUintN(64, e.ant_hash(handle));
      },

      free() {
        if (freed) return false;
        freed = true;
        return e.ant_free(handle) !== 0;
      },
    };
  }

  return {
    create,
    worldFor,
    memory: e.memory,
    // The copied memory already holds the source's scratch block
    adoptScratch(ptr, cap) {
      scratchPtr = ptr;
      scratchCap = cap;
    },
  };
}
