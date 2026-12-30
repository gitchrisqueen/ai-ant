# How this was made

Christopher Queen wrote the first AI_ANT in Java in 2009. AI tools wrote this version, at their direction. Its first
commit is from 28 December 2026. This page says who did what, so that you can judge the work and cite it.

## What a person did

- Set the goal: simple rules for single ants, and a colony that comes out of them.
- Chose what to build, what to leave out and the order.
- Decided that breeding should follow real ants. So one queen lays every egg.
- Looked at the page and said what was wrong with it.

AI agents also merge pull requests, by the rules in [AGENTS.md](../AGENTS.md). They use the owner's account, so GitHub
shows the owner's name. Do not assume that a person read every line.

## What AI tools did

| Tool | Work |
|---|---|
| Claude (Anthropic) | Most of the engine, the page, the tests and the documents; design notes, literature notes and reviews |
| Gemini (Google) | Parts of the page and its drawings |
| Codex (OpenAI) | Some building and reviews. Two commits name it. The rest of its work has no mark, so its share cannot be counted |

Most commits name the tool in a `Co-Authored-By` line. To count them:

```bash
git log --format='%(trailers:key=Co-Authored-By,valueonly,separator=%x2C)' | grep -ciE 'claude|gemini'
git rev-list --count HEAD
```

At commit `e6b8aeb` that was 301 of 321. Of the other 20, one names Codex and 19 are merge commits that name no tool.
On a later commit you get other numbers.

## What checks the work

- A behaviour test has its [pass rule](../scenarios/scenarios.mjs) written before the run. A mechanism that fails is
  not added. [`foreign-scent.md`](foreign-scent.md) describes one that failed.
- The same seed and inputs give the same world, so anyone can repeat a result.
- Every pull request runs the checks `blood` and `behaviour`. A change to the checks, the build or publishing is also
  read by an independent reviewer, a person or an agent ([CONTRIBUTING.md](../CONTRIBUTING.md)).

## What this does not give you

- AI reviewers can share the blind spots of AI authors. No person outside the project has reviewed the code.
- No biologist has reviewed the [notes on real ants](research/ants.md). Follow their sources before you rely on them.

## Cite it

GitHub shows "Cite this repository" beside the file list, from [`CITATION.cff`](../CITATION.cff). Add the release or
the commit you used, because results depend on the engine.
