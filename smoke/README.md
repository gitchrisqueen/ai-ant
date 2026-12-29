# smoke

A smoke test of the built engine. It loads the module through `scenarios/host.mjs`, runs two colonies,
one with rules and one with the network, for 600 ticks, and checks that two runs give the same hash.

From the repository root:

```bash
./dev smoke   # builds build/ant.wasm from core/, then tests it
```
