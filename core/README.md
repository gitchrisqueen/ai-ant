# core

The engine and the ant brains, written in Blood and built to `build/ant.wasm` with no imports.

| File | What it holds |
|---|---|
| `main.blood` | The WebAssembly exports listed in the [contract](../docs/contract.md) |
| `world.blood` | World state, seeded random numbers, start settings |
| `step.blood` | One tick: sense, move, pick up, scent, life cycle |
| `walls.blood` | Placing a wall: where it is refused, and where ants under it go |
| `spider.blood` | The spider: what it does, and what each ant does about it |
| `beetle.blood` | The beetle that eats brood |
| `caterpillar.blood` | Caterpillars: they eat the heaps, block the way and become food |
| `war.blood` | Fights between colonies, and injuries (key 40, off by default) |
| `price.blood` | The price of a body: a faster ant costs more food to raise (key 23, off by default) |
| `nurses.blood` | Larvae need resting ants to care for them (key 24, off by default) |
| `hunger.blood` | Hungry ants slow down, and a short store shrinks every meal (key 37, off by default) |
| `harvest.blood` | Two kinds of food, one of them harmful (key 38, off by default) |
| `found.blood` | New colonies: a nest splits and a queen leaves with workers (key 45, off by default) |
| `brain.blood` | Decisions, starting genes and inheritance |
| `dig.blood` | The nest layer: ants dig tunnels (key 21, off by default) |
| `*_tests.blood` (25 files) | Unit tests, run by `./dev test` |
| `package.blood` | Package name and the exported symbol pattern |

From the repository root:

```bash
./dev check   # type and ownership check
./dev test    # unit tests
./dev wasm    # writes build/ant.wasm
```

The page, the Arena and the behaviour tests all depend on these exports, through [`scenarios/host.mjs`](../scenarios/host.mjs).
