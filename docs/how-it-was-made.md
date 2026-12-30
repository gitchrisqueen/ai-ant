# How this was made

Christopher Queen wrote the first AI_ANT in Java in 2009. In December 2026 AI tools wrote this version, at their
direction. This page says who did what, so that you can judge the work and cite it.

## What a person did

- Set the goal: simple rules for single ants, and a colony that comes out of them.
- Chose what to build, what to leave out and the order.
- Decided that breeding should follow real ants. So one queen lays every egg.
- Looked at the page and said what was wrong with it.

Agents merged most pull requests, after the checks below. Do not assume that a person read every line.

## What AI tools did

| Tool | Work |
|---|---|
| Claude (Anthropic) | Most of the engine, the page, the tests and the documents; design notes, literature notes and reviews |
| Gemini (Google) | Parts of the page and its drawings |
| Codex (OpenAI) | Some building and reviews. Its commits carry no mark of their own |

Most commits name the tool in a `Co-Authored-By` line. To count them:

```bash
git log --format='%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)' | grep -ciE 'claude|gemini'
git rev-list --count HEAD
```

At commit `e6b8aeb` that was 301 of 321. The other 20 name no tool, and that does not mean a person wrote them.

## What checks the work

- A behaviour test has its [pass rule](../scenarios/scenarios.mjs) written before the run. A mechanism that fails is
  not added. [`foreign-scent.md`](foreign-scent.md) describes one that failed.
- The same seed and inputs give the same world, so anyone can repeat a result.
- Every pull request runs the checks named in [CONTRIBUTING.md](../CONTRIBUTING.md). Separate AI agents, which did not
  write the change, review it.

## What this does not give you

- AI reviewers can share the blind spots of AI authors. No person outside the project has reviewed the code.
- No biologist has reviewed the [notes on real ants](research/ants.md). Follow their sources before you rely on them.

## Cite it

GitHub shows "Cite this repository" beside the file list, from [`CITATION.cff`](../CITATION.cff). Add the release or
the commit you used, because results depend on the engine.
