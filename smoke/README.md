# smoke

A smoke test of the built engine. It loads the module through `scenarios/host.mjs`, runs two colonies,
one with rules and one with the network, for 600 ticks, and checks that two runs give the same hash.

You need Docker and Node.js 22. The first run builds the pinned Blood image, and `blood` is an x86-64 build, so other
machines run it by emulation.

From the repository root:

```bash
./dev smoke   # builds build/ant.wasm from core/, then tests it
```
