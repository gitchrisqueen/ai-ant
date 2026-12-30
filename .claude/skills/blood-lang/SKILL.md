---
name: blood-lang
description: Write, test and build Blood code in this repo. Use when editing any .blood file, when blood check or test fails, or when changing the WebAssembly exports.
---

# Blood in this repo

Blood is pre-alpha and pinned to v0.0.25 in `Dockerfile`. Do not rely on memory of other languages:
ask the compiler's own guide.

```bash
B="docker run --rm ai-ant-blood:0.0.25 blood"   # image exists after ./dev check
$B guide                 # overview
$B guide language        # also: std, ownership, ffi, testing, traps
```

## Work loop

```bash
./dev check && ./dev test && ./dev wasm
docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work/core ai-ant-blood:0.0.25 blood lint
```

## Short inner loop

While editing, run only what your change reaches. The store in `build/blood-cache` keeps results between calls.

```bash
mkdir -p build/blood-cache
blood() { docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/work" -w /work/core \
  -v "$PWD/build/blood-cache:/blood-cache" -e HOME=/blood-cache ai-ant-blood:0.0.25 blood "$@"; }
blood check brain.blood      # paths are relative to core/
blood test brain.blood       # the file's *_tests.blood sibling and its direct callers
blood test -k WORD           # tests whose name holds WORD
blood test --failed          # only the last failures again
blood test --last            # the saved report
blood test --slowest 5       # names the slowest tests
```

Before the push, once: `./dev check && ./dev lint && ./dev test`.

## Syntax that surprises

- `let` is mutable. There is no `as`: write `x.to_u32()`.
- Call sites say `mut x` or `move x` for those parameters.
- Loops: `for i in 0u32..n`. Literals often need a suffix (`0u64`).
- Comments are `//` and `///` only. `region` and `recur` are keywords.
- There are no imports. Use full paths such as `std.hot.try_box_new`.
- Tests are `test "name" { assert ... }`. With `(seed: u64)` a test runs seeds 0 to 7.

```text
@overflow(wrap)
priv fn next(r: u32) -> u32 {
    let a = r ^ (r << 13u32)
    a ^ (a >> 17u32)
}
```

## WebAssembly calling rules

- Exports are `@export("ant_...")`. `package.blood` must allow the symbol (`ffi.symbols: ["ant_*"]`).
- `[T]` and `mut [T]` arrive as two arguments: pointer and element count (not bytes).
- A `u64` is a `BigInt` in JavaScript. A `u32` comes back signed: use `>>> 0`.
- A `bool` result is `0` or `1`.
- The host calls `__wasm_call_ctors()` once, gets scratch memory with `blood_alloc(bytes, align)`
  (`0` means it failed), and makes new views after memory grows.
- Only `scenarios/host.mjs` does this. Change it with the exports and `docs/contract.md`.

## Traps

- `+ - *` are checked and trap on overflow. Use `@overflow(wrap)` for hashes and random numbers only.
- Integer conversions wrap without trapping: `to_u64()` of -4 is huge. Clamp first.
- A handle export takes the world out of its box and must put it back:
  `std.hot.try_box_take`, then `defer { std.hot.box_put(...) }`. See `core/main.blood`.
- Heap sizes above 16,777,216 cannot count down by 1 in `f32`, so the engine refuses them.
- `brain.blood` uses its own bounded `tanh` approximation. The fitting script copies it.
- The toolchain image is rebuilt only if its tag is missing.
- Unverified: whether newer Blood versions keep this behaviour. Re-read the guide after a version change.
